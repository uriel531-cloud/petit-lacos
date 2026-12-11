import "server-only";

import { randomBytes, randomUUID } from "node:crypto";

import { revalidateTag } from "next/cache";

import type { Prisma } from "@/generated/prisma/client";
import type { OrderStatus } from "@/generated/prisma/enums";
import { CATALOG_TAG } from "@/features/catalog/queries";
import {
  createMpPayment,
  getMpPayment,
  mapPaymentMethod,
  mapPaymentStatus,
  notificationUrl,
  type MpCreateBody,
  type MpPayment,
} from "@/features/payments/mercadopago";
import { db } from "@/lib/db";
import { UserFacingError } from "@/lib/errors";

import { deliveryFeeCents, type DeliveryMethod } from "./delivery";

/** Quanto tempo o estoque fica reservado esperando o pagamento. */
export const RESERVATION_MINUTES = 60;
/** O Pix vale 30 minutos; o boleto vence em 3 dias. */
export const PIX_MINUTES = 30;
export const BOLETO_DAYS = 3;

export type CartLineInput = { variantId: string; quantity: number };

export type QuotedLine = {
  variantId: string;
  productId: string;
  slug: string;
  name: string;
  variantName: string | null;
  sku: string;
  imageUrl: string | null;
  unitPriceCents: number;
  quantity: number;
  available: number;
  ok: boolean;
  problem?: string;
};

/**
 * Recalcula o carrinho com os dados do banco. Nunca usa preço vindo do navegador:
 * o navegador manda só variante + quantidade.
 */
export async function quoteLines(input: CartLineInput[]): Promise<{ lines: QuotedLine[]; subtotalCents: number }> {
  const merged = new Map<string, number>();
  for (const item of input) merged.set(item.variantId, (merged.get(item.variantId) ?? 0) + item.quantity);

  const variants = await db.productVariant.findMany({
    where: { id: { in: [...merged.keys()] } },
    include: { product: { include: { images: { orderBy: { position: "asc" }, take: 1, select: { url: true } } } } },
  });
  const byId = new Map(variants.map((v) => [v.id, v]));

  const lines: QuotedLine[] = [];
  for (const [variantId, quantity] of merged) {
    const v = byId.get(variantId);
    if (!v) {
      lines.push({ variantId, productId: "", slug: "", name: "Produto indisponível", variantName: null, sku: "", imageUrl: null, unitPriceCents: 0, quantity, available: 0, ok: false, problem: "Este produto não está mais à venda." });
      continue;
    }
    const sellable = v.active && v.product.status === "PUBLICADO";
    const unitPriceCents = v.priceCents ?? v.product.priceCents;
    const line: QuotedLine = {
      variantId,
      productId: v.productId,
      slug: v.product.slug,
      name: v.product.name,
      variantName: v.name && v.name !== "Padrão" ? v.name : null,
      sku: v.sku,
      imageUrl: v.product.images[0]?.url ?? null,
      unitPriceCents,
      quantity,
      available: Math.max(0, v.stock),
      ok: true,
    };
    if (!sellable) Object.assign(line, { ok: false, problem: "Este produto não está mais à venda." });
    else if (v.stock <= 0) Object.assign(line, { ok: false, problem: "Esgotado." });
    else if (v.stock < quantity) Object.assign(line, { ok: false, problem: `Só temos ${v.stock} em estoque.` });
    lines.push(line);
  }
  const subtotalCents = lines.filter((l) => l.ok).reduce((sum, l) => sum + l.unitPriceCents * l.quantity, 0);
  return { lines, subtotalCents };
}

export type NewOrderInput = {
  items: CartLineInput[];
  name: string;
  email: string;
  whatsapp: string;
  cpf: string;
  deliveryMethod: DeliveryMethod;
  /** Data e hora que a cliente quer retirar/receber (a confirmar pelo WhatsApp) */
  scheduledAt: Date;
  /** Endereço (motoboy) ou bairro/cidade */
  localArea?: string;
  notes?: string;
  ip: string;
};

/** Cria o pedido, baixa o estoque (reservado por RESERVATION_MINUTES) e devolve o código secreto. */
export async function createOrder(input: NewOrderInput): Promise<{ token: string; number: number }> {
  await releaseExpiredOrders();

  const { lines, subtotalCents } = await quoteLines(input.items);
  const problem = lines.find((l) => !l.ok);
  if (problem) throw new UserFacingError(`${problem.name}: ${problem.problem} Atualize a sacola e tente de novo.`);
  if (lines.length === 0 || subtotalCents <= 0) throw new UserFacingError("Sua sacola está vazia.");
  if (!Number.isFinite(subtotalCents) || subtotalCents > 1_000_000_00) throw new UserFacingError("Valor do pedido inválido.");

  // Venda local: retirada grátis ou motoboy com a taxa das configurações da loja (nunca vinda do navegador)
  const store = await db.storeSettings.findUnique({ where: { id: "default" }, select: { motoboyFeeCents: true } });
  const shippingCents = deliveryFeeCents(input.deliveryMethod, store?.motoboyFeeCents ?? 1500);
  const totalCents = subtotalCents + shippingCents; // sem desconto no Pix
  const token = randomBytes(24).toString("base64url");
  const expiresAt = new Date(Date.now() + RESERVATION_MINUTES * 60_000);

  const order = await db.$transaction(async (tx) => {
    // Baixa o estoque só se ainda houver quantidade suficiente (evita vender o mesmo laço duas vezes)
    for (const l of lines) {
      const r = await tx.productVariant.updateMany({ where: { id: l.variantId, stock: { gte: l.quantity } }, data: { stock: { decrement: l.quantity } } });
      if (r.count === 0) throw new UserFacingError(`${l.name} acabou de esgotar. Atualize a sacola e tente de novo.`);
    }
    return tx.order.create({
      data: {
        publicToken: token,
        status: "AGUARDANDO_PAGAMENTO",
        deliveryType: "LOCAL",
        customerName: input.name,
        customerEmail: input.email,
        customerWhatsapp: input.whatsapp,
        customerCpf: input.cpf,
        localArea: input.localArea || null,
        notes: input.notes || null,
        subtotalCents,
        shippingCents,
        totalCents,
        localDelivery: {
          create: {
            method: input.deliveryMethod,
            scheduledAt: input.scheduledAt,
            location: input.deliveryMethod === "MOTOBOY" ? input.localArea || null : null,
            notes: "Data e hora pedidas pela cliente no site (a confirmar pelo WhatsApp)",
          },
        },
        items: {
          create: lines.map((l) => ({
            productId: l.productId,
            variantId: l.variantId,
            productName: l.name,
            variantName: l.variantName,
            sku: l.sku,
            imageUrl: l.imageUrl,
            unitPriceCents: l.unitPriceCents,
            quantity: l.quantity,
            totalCents: l.unitPriceCents * l.quantity,
          })),
        },
        reservations: { create: lines.map((l) => ({ variantId: l.variantId, quantity: l.quantity, expiresAt })) },
        statusHistory: { create: { toStatus: "AGUARDANDO_PAGAMENTO", note: "Pedido criado no site" } },
      },
      select: { id: true, number: true },
    });
  });

  await db.activityLog.create({ data: { action: "pedido.criado", entityType: "pedido", entityId: order.id, ip: input.ip } });
  refreshCatalog();
  return { token, number: order.number };
}

/** Pedidos criados recentemente pelo mesmo IP (para barrar quem tenta travar o estoque). */
export async function recentOrdersFromIp(ip: string) {
  return db.activityLog.count({ where: { action: "pedido.criado", ip, createdAt: { gt: new Date(Date.now() - 60 * 60_000) } } });
}

// ── Pagamento ──────────────────────────────────────────────────────────────

export type BrickPayment =
  | { kind: "card"; token: string; installments: number; paymentMethodId: string; issuerId?: string; email: string; docType: string; docNumber: string }
  | { kind: "pix"; email: string; firstName?: string; lastName?: string; docType?: string; docNumber?: string }
  | {
      kind: "boleto";
      paymentMethodId: string;
      email: string;
      firstName: string;
      lastName: string;
      docType: string;
      docNumber: string;
      address: { zipCode: string; streetName: string; streetNumber: string; neighborhood: string; city: string; federalUnit: string };
    };

export type PaymentResult = {
  paymentId: string;
  status: string;
  statusDetail: string | null;
  orderStatus: OrderStatus;
};

/** Cria o pagamento do pedido no Mercado Pago. O valor cobrado vem SEMPRE do pedido salvo no banco. */
export async function payOrder(token: string, payment: BrickPayment, maxInstallments: number): Promise<PaymentResult> {
  const order = await getPayableOrder(token);
  const amount = order.totalCents / 100;
  if (!Number.isFinite(amount) || amount <= 0) throw new UserFacingError("Valor do pedido inválido.");

  const base: MpCreateBody = {
    transaction_amount: amount,
    description: `Pedido #${order.number} - Petit Laços`,
    external_reference: order.id,
    statement_descriptor: "PETITLACOS",
    notification_url: notificationUrl(),
    metadata: { pedido: order.number },
    additional_info: {
      items: [
        ...order.items.map((i) => ({
          id: i.sku ?? i.id,
          title: i.productName + (i.variantName ? ` (${i.variantName})` : ""),
          quantity: i.quantity,
          unit_price: i.unitPriceCents / 100,
          category_id: "fashion",
        })),
        // Taxa do motoboy como item: a soma dos itens fica igual ao valor cobrado
        ...(order.shippingCents > 0
          ? [{ id: "entrega-motoboy", title: "Entrega com motoboy", quantity: 1, unit_price: order.shippingCents / 100, category_id: "services" }]
          : []),
      ],
      payer: { first_name: order.customerName.split(" ")[0], phone: { area_code: order.customerWhatsapp.slice(2, 4), number: order.customerWhatsapp.slice(4) } },
    },
  };

  let body: MpCreateBody;
  if (payment.kind === "card") {
    body = {
      ...base,
      token: payment.token,
      installments: Math.min(Math.max(1, Math.trunc(payment.installments)), maxInstallments),
      payment_method_id: payment.paymentMethodId,
      ...(payment.issuerId ? { issuer_id: Number(payment.issuerId) } : {}),
      payer: { email: payment.email, identification: { type: payment.docType, number: payment.docNumber } },
    };
  } else if (payment.kind === "pix") {
    body = {
      ...base,
      payment_method_id: "pix",
      date_of_expiration: new Date(Date.now() + PIX_MINUTES * 60_000).toISOString(),
      payer: {
        email: payment.email,
        first_name: payment.firstName || order.customerName.split(" ")[0],
        last_name: payment.lastName || order.customerName.split(" ").slice(1).join(" ") || undefined,
        identification: { type: payment.docType || "CPF", number: payment.docNumber || order.customerCpf || "" },
      },
    };
  } else {
    body = {
      ...base,
      payment_method_id: payment.paymentMethodId,
      date_of_expiration: new Date(Date.now() + BOLETO_DAYS * 24 * 60 * 60_000).toISOString(),
      payer: {
        email: payment.email,
        first_name: payment.firstName,
        last_name: payment.lastName,
        identification: { type: payment.docType, number: payment.docNumber },
        address: {
          zip_code: payment.address.zipCode,
          street_name: payment.address.streetName,
          street_number: payment.address.streetNumber,
          neighborhood: payment.address.neighborhood,
          city: payment.address.city,
          federal_unit: payment.address.federalUnit,
        },
      },
    };
  }

  let mp: MpPayment;
  try {
    mp = await createMpPayment(body, randomUUID());
  } catch (error) {
    console.error("[mercadopago] falha ao criar pagamento", describeMpError(error));
    throw new UserFacingError("Não conseguimos falar com o Mercado Pago agora. Confira os dados e tente de novo em instantes.");
  }
  const result = await applyMpPayment(mp);
  return { paymentId: String(mp.id), status: mp.status ?? "pending", statusDetail: mp.status_detail ?? null, orderStatus: result?.orderStatus ?? order.status };
}

async function getPayableOrder(token: string) {
  const order = await db.order.findUnique({
    where: { publicToken: token },
    include: { items: true, reservations: true },
  });
  if (!order) throw new UserFacingError("Pedido não encontrado.");
  if (order.status !== "AGUARDANDO_PAGAMENTO") throw new UserFacingError("Este pedido não está mais aguardando pagamento.");
  const active = order.reservations.filter((r) => !r.releasedAt);
  if (active.length === 0 || active.every((r) => r.expiresAt < new Date())) {
    await releaseExpiredOrders(order.id);
    throw new UserFacingError("O prazo para pagar este pedido acabou e os produtos voltaram para o estoque. Faça um novo pedido.");
  }
  return order;
}

function describeMpError(error: unknown) {
  if (error && typeof error === "object") {
    const e = error as { message?: string; status?: number; cause?: unknown };
    return { message: e.message, status: e.status, cause: e.cause };
  }
  return error;
}

/**
 * Aplica um pagamento do Mercado Pago ao pedido (usado ao pagar, no aviso/webhook e na conferência).
 * Idempotente: pode ser chamado várias vezes com o mesmo pagamento.
 * Só confirma se o pagamento é deste pedido, em reais e no valor certo.
 */
export async function applyMpPayment(mp: MpPayment): Promise<{ orderId: string; orderStatus: OrderStatus } | null> {
  if (!mp.id || !mp.external_reference) return null;
  const order = await db.order.findUnique({ where: { id: mp.external_reference }, include: { reservations: true } });
  if (!order) return null;

  const status = mapPaymentStatus(mp.status, mp.status_detail);
  const amountCents = Math.round(Number(mp.transaction_amount ?? 0) * 100);
  const amountOk = mp.currency_id === "BRL" && amountCents === order.totalCents;
  const tx = mp.point_of_interaction?.transaction_data;

  const data = {
    orderId: order.id,
    gateway: "mercadopago",
    method: mapPaymentMethod(mp.payment_type_id, mp.payment_method_id),
    status,
    amountCents,
    installments: mp.installments ?? null,
    pixQrCode: tx?.qr_code ?? null,
    pixQrCodeBase64: tx?.qr_code_base64 ?? null,
    pixExpiresAt: mp.payment_method_id === "pix" && mp.date_of_expiration ? new Date(mp.date_of_expiration) : null,
    boletoUrl: mp.payment_type_id === "ticket" ? (mp.transaction_details?.external_resource_url ?? null) : null,
    statusDetail: mp.status_detail ?? null,
    rawResponse: safeRaw(mp),
    approvedAt: mp.date_approved ? new Date(mp.date_approved) : null,
  };
  await db.payment.upsert({ where: { externalId: String(mp.id) }, create: { externalId: String(mp.id), ...data }, update: data });

  if (status === "APROVADO") {
    if (!amountOk) {
      console.error(`[pedido] pagamento ${mp.id} com valor/moeda diferente do pedido #${order.number} — NÃO confirmado`);
      await db.orderStatusHistory.create({
        data: { orderId: order.id, fromStatus: order.status, toStatus: order.status, note: `Atenção: pagamento ${mp.id} aprovado com valor diferente do pedido. Confira no Mercado Pago.` },
      });
      return { orderId: order.id, orderStatus: order.status };
    }
    return { orderId: order.id, orderStatus: await markPaid(order.id, String(mp.id)) };
  }

  if (status === "REEMBOLSADO" && order.paidAt && order.status !== "REEMBOLSADO") {
    await db.$transaction([
      db.order.update({ where: { id: order.id }, data: { status: "REEMBOLSADO" } }),
      db.orderStatusHistory.create({ data: { orderId: order.id, fromStatus: order.status, toStatus: "REEMBOLSADO", note: "Pagamento estornado no Mercado Pago" } }),
    ]);
    return { orderId: order.id, orderStatus: "REEMBOLSADO" };
  }

  // Pix/boleto gerado ou cartão em análise: segura o estoque até o vencimento
  if ((status === "PENDENTE" || status === "EM_ANALISE") && order.status === "AGUARDANDO_PAGAMENTO") {
    const until =
      mp.date_of_expiration ? new Date(new Date(mp.date_of_expiration).getTime() + 60 * 60_000) : new Date(Date.now() + 2 * 24 * 60 * 60_000);
    await db.stockReservation.updateMany({ where: { orderId: order.id, releasedAt: null, expiresAt: { lt: until } }, data: { expiresAt: until } });
  }
  return { orderId: order.id, orderStatus: order.status };
}

/** Marca como pago uma única vez (mesmo que o aviso chegue repetido). */
async function markPaid(orderId: string, mpPaymentId: string): Promise<OrderStatus> {
  return db.$transaction(async (tx) => {
    const order = await tx.order.findUniqueOrThrow({ where: { id: orderId }, include: { reservations: true } });
    if (order.paidAt) return order.status;

    const changed = await tx.order.updateMany({
      where: { id: orderId, paidAt: null },
      data: { status: "PAGO", paidAt: new Date(), cancelledAt: null },
    });
    if (changed.count === 0) return (await tx.order.findUniqueOrThrow({ where: { id: orderId } })).status;

    // Reservas ainda ativas viram venda; se o prazo já tinha vencido e o estoque voltou, baixa de novo
    for (const r of order.reservations) {
      if (r.releasedAt) await tx.productVariant.update({ where: { id: r.variantId }, data: { stock: { decrement: r.quantity } } });
    }
    await tx.stockReservation.deleteMany({ where: { orderId } });
    await tx.orderStatusHistory.create({
      data: { orderId, fromStatus: order.status, toStatus: "PAGO", note: `Pagamento aprovado no Mercado Pago (${mpPaymentId})` },
    });
    return "PAGO" as const;
  });
}

function safeRaw(mp: MpPayment): Prisma.InputJsonValue {
  // Guarda só o necessário para conferência (nada de dados completos do cartão)
  return JSON.parse(
    JSON.stringify({
      id: mp.id,
      status: mp.status,
      status_detail: mp.status_detail,
      payment_method_id: mp.payment_method_id,
      payment_type_id: mp.payment_type_id,
      transaction_amount: mp.transaction_amount,
      installments: mp.installments,
      date_created: mp.date_created,
      date_approved: mp.date_approved,
      date_of_expiration: mp.date_of_expiration,
      card_last_four: mp.card?.last_four_digits,
      live_mode: mp.live_mode,
    }),
  ) as Prisma.InputJsonValue;
}

/** Consulta no Mercado Pago os pagamentos pendentes do pedido (reserva para quando o aviso atrasa). */
export async function refreshOrderPayments(orderId: string): Promise<void> {
  const pending = await db.payment.findMany({
    where: { orderId, status: { in: ["PENDENTE", "EM_ANALISE"] }, externalId: { not: null } },
    select: { externalId: true },
  });
  for (const p of pending) {
    try {
      await applyMpPayment(await getMpPayment(p.externalId!));
    } catch (error) {
      console.error("[mercadopago] falha ao consultar pagamento", describeMpError(error));
    }
  }
}

/**
 * Cancela pedidos que não foram pagos no prazo e devolve o estoque.
 * Roda "de carona" (ao criar pedido, ao abrir o pedido, no aviso do Mercado Pago e no painel),
 * então não depende de tarefa agendada.
 */
export async function releaseExpiredOrders(onlyOrderId?: string, { refreshCache = true }: { refreshCache?: boolean } = {}): Promise<number> {
  const expired = await db.order.findMany({
    where: {
      ...(onlyOrderId ? { id: onlyOrderId } : {}),
      status: "AGUARDANDO_PAGAMENTO",
      reservations: { some: { releasedAt: null, expiresAt: { lt: new Date() } } },
    },
    select: { id: true },
    take: 20,
  });
  let released = 0;
  for (const { id } of expired) {
    await refreshOrderPayments(id); // pode ter sido pago no último minuto
    const done = await db.$transaction(async (tx) => {
      const order = await tx.order.findUniqueOrThrow({ where: { id }, include: { reservations: { where: { releasedAt: null } } } });
      if (order.status !== "AGUARDANDO_PAGAMENTO" || order.reservations.length === 0) return false;
      if (order.reservations.some((r) => r.expiresAt >= new Date())) return false;
      const changed = await tx.order.updateMany({ where: { id, status: "AGUARDANDO_PAGAMENTO" }, data: { status: "CANCELADO", cancelledAt: new Date() } });
      if (changed.count === 0) return false;
      for (const r of order.reservations) {
        await tx.productVariant.update({ where: { id: r.variantId }, data: { stock: { increment: r.quantity } } });
      }
      await tx.stockReservation.updateMany({ where: { orderId: id, releasedAt: null }, data: { releasedAt: new Date() } });
      await tx.orderStatusHistory.create({
        data: { orderId: id, fromStatus: "AGUARDANDO_PAGAMENTO", toStatus: "CANCELADO", note: "Pagamento não concluído no prazo — produtos voltaram ao estoque" },
      });
      return true;
    });
    if (done) released++;
  }
  // Durante a montagem de uma página o Next não deixa mexer no cache; ações e o webhook atualizam
  if (released && refreshCache) refreshCatalog();
  return released;
}

/** Devolve ao estoque as reservas ainda ativas (cancelamento manual de pedido não pago). */
export async function cancelUnpaidOrder(orderId: string, userId: string, note?: string) {
  await db.$transaction(async (tx) => {
    const order = await tx.order.findUniqueOrThrow({ where: { id: orderId }, include: { reservations: { where: { releasedAt: null } } } });
    if (order.status !== "AGUARDANDO_PAGAMENTO") throw new UserFacingError("Só dá para cancelar aqui pedidos que ainda não foram pagos.");
    const changed = await tx.order.updateMany({ where: { id: orderId, status: "AGUARDANDO_PAGAMENTO" }, data: { status: "CANCELADO", cancelledAt: new Date() } });
    if (changed.count === 0) throw new UserFacingError("O pedido mudou enquanto você olhava. Recarregue a página.");
    for (const r of order.reservations) {
      await tx.productVariant.update({ where: { id: r.variantId }, data: { stock: { increment: r.quantity } } });
    }
    await tx.stockReservation.updateMany({ where: { orderId, releasedAt: null }, data: { releasedAt: new Date() } });
    await tx.orderStatusHistory.create({
      data: { orderId, fromStatus: "AGUARDANDO_PAGAMENTO", toStatus: "CANCELADO", note: note || "Cancelado no painel", changedById: userId },
    });
  });
  refreshCatalog();
}

/** Estoque mudou: a vitrine busca os dados de novo (funciona em ações e no aviso do Mercado Pago). */
function refreshCatalog() {
  try {
    revalidateTag(CATALOG_TAG, { expire: 0 });
  } catch (error) {
    // Nunca deixa a atualização da vitrine derrubar um pedido ou pagamento
    console.warn("[pedido] não foi possível atualizar o cache do catálogo agora", error instanceof Error ? error.message : error);
  }
}
