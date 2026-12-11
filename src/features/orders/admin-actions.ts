"use server";

import { z } from "zod";

import type { OrderStatus } from "@/generated/prisma/enums";
import { requirePermission, type AdminUser } from "@/features/auth/session";
import { logActivity } from "@/lib/activity";
import { db } from "@/lib/db";
import { publicErrorMessage, UserFacingError } from "@/lib/errors";

import { cancelUnpaidOrder } from "./service";

export type AdminOrderResult = { ok: true; message: string } | { ok: false; error: string };

/** Para onde cada status pode ir pelo painel (venda local). */
const NEXT_STATUS: Partial<Record<OrderStatus, OrderStatus[]>> = {
  PAGO: ["ENTREGA_COMBINADA", "ENTREGUE", "REEMBOLSADO"],
  AGUARDANDO_COMBINAR_ENTREGA: ["ENTREGA_COMBINADA", "ENTREGUE", "REEMBOLSADO"],
  ENTREGA_COMBINADA: ["ENTREGUE", "PAGO", "REEMBOLSADO"],
  ENTREGUE: ["REEMBOLSADO"],
};

const MESSAGES: Partial<Record<OrderStatus, string>> = {
  ENTREGA_COMBINADA: "Pedido marcado como entrega combinada.",
  ENTREGUE: "Pedido marcado como entregue.",
  PAGO: "Pedido voltou para “combinar entrega”.",
  REEMBOLSADO: "Pedido marcado como reembolsado. Lembre de estornar o valor no Mercado Pago.",
};

/** Garante que a pessoa pode mexer neste pedido (vendedora sem "ver todos" só mexe nos dela). */
async function loadOrderFor(user: AdminUser, orderId: string) {
  const order = await db.order.findUnique({ where: { id: orderId } });
  if (!order) throw new UserFacingError("Pedido não encontrado.");
  if (!user.can("VER_TODOS_PEDIDOS") && order.sellerId !== user.id) throw new UserFacingError("Você não tem acesso a este pedido.");
  return order;
}

const statusSchema = z.object({
  orderId: z.string().min(1).max(64),
  status: z.enum(["ENTREGA_COMBINADA", "ENTREGUE", "PAGO", "REEMBOLSADO"]),
  note: z.string().trim().max(300).optional(),
});

export async function setOrderStatusAction(input: unknown): Promise<AdminOrderResult> {
  try {
    const user = await requirePermission("GERENCIAR_PEDIDOS");
    const { orderId, status, note } = statusSchema.parse(input);
    const order = await loadOrderFor(user, orderId);
    if (!NEXT_STATUS[order.status]?.includes(status)) throw new UserFacingError("Essa mudança de status não é permitida para este pedido.");

    const changed = await db.$transaction(async (tx) => {
      const r = await tx.order.updateMany({
        where: { id: orderId, status: order.status },
        data: { status, ...(status === "ENTREGUE" ? { deliveredAt: new Date() } : {}) },
      });
      if (r.count === 0) return false;
      await tx.orderStatusHistory.create({ data: { orderId, fromStatus: order.status, toStatus: status, note: note || null, changedById: user.id } });
      if (status === "ENTREGA_COMBINADA" || status === "ENTREGUE") {
        await tx.localDelivery.updateMany({
          where: { orderId },
          data: status === "ENTREGA_COMBINADA" ? { arrangedAt: new Date(), arrangedById: user.id } : { deliveredAt: new Date() },
        });
      }
      return true;
    });
    if (!changed) throw new UserFacingError("O pedido mudou enquanto você olhava. Recarregue a página.");
    await logActivity(user.id, "pedido.status", { entityType: "pedido", entityId: orderId, data: { de: order.status, para: status } });
    return { ok: true, message: MESSAGES[status] ?? "Status atualizado." };
  } catch (error) {
    return { ok: false, error: publicErrorMessage(error) };
  }
}

const cancelSchema = z.object({ orderId: z.string().min(1).max(64), note: z.string().trim().max(300).optional() });

/** Cancela um pedido que ainda não foi pago e devolve os produtos ao estoque. */
export async function cancelOrderAction(input: unknown): Promise<AdminOrderResult> {
  try {
    const user = await requirePermission("GERENCIAR_PEDIDOS");
    const { orderId, note } = cancelSchema.parse(input);
    await loadOrderFor(user, orderId);
    await cancelUnpaidOrder(orderId, user.id, note);
    await logActivity(user.id, "pedido.cancelado", { entityType: "pedido", entityId: orderId });
    return { ok: true, message: "Pedido cancelado. Os produtos voltaram para o estoque." };
  } catch (error) {
    return { ok: false, error: publicErrorMessage(error) };
  }
}
