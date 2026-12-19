import "server-only";

import { randomBytes, randomUUID } from "node:crypto";

import { revalidateTag } from "next/cache";

import type { Prisma } from "@/generated/prisma/client";
import type { OrderStatus, PaymentStatus } from "@/generated/prisma/enums";
import { CATALOG_TAG } from "@/features/catalog/queries";
import { spreadDiscount } from "@/features/coupons/rules";
import { claimCoupon } from "@/features/coupons/service";
import { mpItemCode } from "@/features/payments/item-code";
import {
  cancelMpOrder,
  chargeFromOrder,
  createMpOrder,
  getMpOrder,
  type MpCharge,
  type MpCreateOrderBody,
  type MpOrder,
  type MpOrderItem,
  type MpPayer,
} from "@/features/payments/mercadopago";
import { db } from "@/lib/db";
import { env } from "@/lib/env";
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
  couponCode?: string;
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
  const token = randomBytes(24).toString("base64url");
  const expiresAt = new Date(Date.now() + RESERVATION_MINUTES * 60_000);

  const order = await db.$transaction(async (tx) => {
    const coupon = input.couponCode
      ? await claimCoupon(tx, { code: input.couponCode, subtotalCents, email: input.email, cpf: input.cpf })
      : null;
    const discountCents = coupon?.discountCents ?? 0;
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
        discountCents,
        shippingCents,
        totalCents: subtotalCents - discountCents + shippingCents, // sem desconto no Pix
        couponId: coupon?.id,
        couponCode: coupon?.code,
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

/** Cria o pagamento do pedido no Mercado Pago (uma order da API de Orders). O valor cobrado vem SEMPRE do pedido salvo no banco. */
export async function payOrder(token: string, payment: BrickPayment, maxInstallments: number, deviceId?: string): Promise<PaymentResult> {
  const order = await getPayableOrder(token);
  const amount = order.totalCents / 100;
  if (!Number.isFinite(amount) || amount <= 0) throw new UserFacingError("Valor do pedido inválido.");
  const money = (cents: number) => (cents / 100).toFixed(2);
  const total = money(order.totalCents);

  const [firstName, ...rest] = order.customerName.trim().split(/\s+/);
  const phone = { area_code: order.customerWhatsapp.slice(2, 4), number: order.customerWhatsapp.slice(4) };

  const items: MpOrderItem[] = [
    // Com o desconto do cupom já repartido: a soma dos itens fica igual ao valor cobrado
    ...spreadDiscount(order.items, order.discountCents).map((i) => ({
      external_code: mpItemCode(i.sku ?? i.id),
      title: (i.productName + (i.variantName ? ` (${i.variantName})` : "")).slice(0, 150),
      description: "Laço artesanal Petit Laços",
      quantity: i.quantity,
      unit_price: money(i.unitPriceCents),
      category_id: "fashion",
      ...(absoluteImageUrl(i.imageUrl) ? { picture_url: absoluteImageUrl(i.imageUrl)! } : {}),
    })),
    // Taxa do motoboy também entra como item
    ...(order.shippingCents > 0
      ? [{ external_code: "entrega-motoboy", title: "Entrega com motoboy", description: "Entrega local", quantity: 1, unit_price: money(order.shippingCents), category_id: "services" }]
      : []),
  ];

  const history = await customerHistory(order);

  let payer: MpPayer;
  let paymentMethod: MpCreateOrderBody["transactions"]["payments"][number]["payment_method"];
  let expirationTime: string | undefined;
  if (payment.kind === "card") {
    payer = {
      email: payment.email,
      first_name: firstName,
      last_name: rest.join(" ") || undefined,
      identification: { type: payment.docType, number: payment.docNumber },
      phone,
    };
    paymentMethod = {
      id: payment.paymentMethodId,
      type: "credit_card",
      token: payment.token,
      installments: Math.min(Math.max(1, Math.trunc(payment.installments)), maxInstallments),
      statement_descriptor: "PETITLACOS",
    };
  } else if (payment.kind === "pix") {
    const docNumber = payment.docNumber || order.customerCpf || "";
    payer = {
      email: payment.email,
      first_name: payment.firstName || firstName,
      last_name: payment.lastName || rest.join(" ") || undefined,
      ...(docNumber ? { identification: { type: payment.docType || "CPF", number: docNumber } } : {}),
      phone,
    };
    paymentMethod = { id: "pix", type: "bank_transfer" };
    expirationTime = `PT${PIX_MINUTES}M`;
  } else {
    payer = {
      email: payment.email,
      first_name: payment.firstName,
      last_name: payment.lastName,
      identification: { type: payment.docType, number: payment.docNumber },
      phone,
      address: {
        zip_code: payment.address.zipCode,
        street_name: payment.address.streetName,
        street_number: payment.address.streetNumber || "S/N",
        neighborhood: payment.address.neighborhood,
        city: payment.address.city,
        state: payment.address.federalUnit,
      },
    };
    paymentMethod = { id: "boleto", type: "ticket" };
    expirationTime = `P${BOLETO_DAYS}D`;
  }

  const body: MpCreateOrderBody = {
    type: "online",
    processing_mode: "automatic",
    total_amount: total,
    external_reference: order.id,
    description: `Pedido #${order.number} - Petit Laços`,
    payer: { ...payer, entity_type: "individual" },
    items,
    additional_info: {
      "payer.authentication_type": "WEB",
      "payer.registration_date": history.registrationDate.toISOString(),
      "payer.is_prime_user": false,
      "payer.is_first_purchase_online": !history.lastPurchase,
      ...(history.lastPurchase ? { "payer.last_purchase": history.lastPurchase.toISOString() } : {}),
      "shipment.express": false,
      "shipment.local_pickup": order.localDelivery?.method === "RETIRADA",
    },
    transactions: { payments: [{ amount: total, payment_method: paymentMethod, ...(expirationTime ? { expiration_time: expirationTime } : {}) }] },
  };

  let mpOrder: MpOrder;
  try {
    mpOrder = await createMpOrder(body, randomUUID(), deviceId);
  } catch (error) {
    console.error("[mercadopago] falha ao criar pagamento", describeMpError(error));
    throw new UserFacingError("Não conseguimos falar com o Mercado Pago agora. Confira os dados e tente de novo em instantes.");
  }
  const charge = chargeFromOrder(mpOrder);
  if (!charge) throw new UserFacingError("O Mercado Pago não confirmou o pagamento. Tente de novo em instantes.");
  const result = await applyMpCharge(charge);
  return { paymentId: charge.id, status: clientStatus(charge.status), statusDetail: charge.statusDetail, orderStatus: result?.orderStatus ?? order.status };
}

/**
 * Histórico da cliente na loja (pelo e-mail ou CPF), para o antifraude do Mercado Pago.
 * Não há conta com login: a "data de cadastro" é a do primeiro pedido feito com esses dados.
 */
async function customerHistory(order: { id: string; createdAt: Date; customerEmail: string; customerCpf: string | null }) {
  const same = {
    id: { not: order.id },
    OR: [{ customerEmail: { equals: order.customerEmail, mode: "insensitive" as const } }, ...(order.customerCpf ? [{ customerCpf: order.customerCpf }] : [])],
  };
  const [first, lastPaid] = await Promise.all([
    db.order.findFirst({ where: same, orderBy: { createdAt: "asc" }, select: { createdAt: true } }),
    db.order.findFirst({ where: { ...same, paidAt: { not: null } }, orderBy: { paidAt: "desc" }, select: { paidAt: true } }),
  ]);
  const registrationDate = first && first.createdAt < order.createdAt ? first.createdAt : order.createdAt;
  return { registrationDate, lastPurchase: lastPaid?.paidAt ?? null };
}

/** Foto do produto com endereço completo em https (o Mercado Pago não aceita caminho relativo). */
function absoluteImageUrl(url: string | null): string | null {
  if (!url) return null;
  try {
    const full = new URL(url, env.NEXT_PUBLIC_SITE_URL);
    return full.protocol === "https:" ? full.toString() : null;
  } catch {
    return null;
  }
}

/** Status simples que o formulário de pagamento entende. */
function clientStatus(status: PaymentStatus): "approved" | "rejected" | "pending" {
  if (status === "APROVADO") return "approved";
  if (status === "RECUSADO" || status === "CANCELADO" || status === "EXPIRADO") return "rejected";
  return "pending";
}

/**
 * A cliente gerou Pix ou boleto e quer pagar de outro jeito (ex.: cartão).
 * Cancela no Mercado Pago o Pix/boleto pendente, para não haver pagamento em dobro,
 * e devolve o pedido à tela de escolha do meio de pagamento.
 * Se o Pix já tinha sido pago, o pedido simplesmente fica como pago.
 */
export async function switchPaymentMethod(token: string): Promise<{ orderStatus: OrderStatus }> {
  const order = await getPayableOrder(token);
  const pending = await db.payment.findMany({
    where: { orderId: order.id, status: "PENDENTE", method: { in: ["PIX", "BOLETO"] }, externalId: { startsWith: "ORD" } },
    select: { externalId: true },
  });
  let orderStatus: OrderStatus = order.status;
  for (const p of pending) {
    try {
      const charge = chargeFromOrder(await cancelMpOrder(p.externalId!, `cancelar-${p.externalId}`));
      if (charge) orderStatus = (await applyMpCharge(charge))?.orderStatus ?? orderStatus;
    } catch (error) {
      console.error("[mercadopago] falha ao cancelar Pix/boleto pendente", describeMpError(error));
      throw new UserFacingError("Não conseguimos trocar a forma de pagamento agora. Tente de novo em instantes.");
    }
  }
  return { orderStatus };
}

async function getPayableOrder(token: string) {
  const order = await db.order.findUnique({
    where: { publicToken: token },
    include: { items: true, reservations: true, localDelivery: { select: { method: true } } },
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
    const e = error as { message?: string; status?: number; cause?: unknown; body?: unknown };
    return { message: e.message, status: e.status, cause: e.cause, body: e.body };
  }
  return error;
}

/**
 * Aplica um pagamento do Mercado Pago ao pedido (usado ao pagar, no aviso/webhook e na conferência).
 * Idempotente: pode ser chamado várias vezes com a mesma order.
 * Só confirma se o pagamento é deste pedido, em reais e no valor certo.
 */
export async function applyMpCharge(mp: MpCharge): Promise<{ orderId: string; orderStatus: OrderStatus } | null> {
  if (!mp.externalReference) return null;
  const order = await db.order.findUnique({ where: { id: mp.externalReference }, include: { reservations: true } });
  if (!order) return null;

  const status = mp.status;
  const amountOk = mp.currency === "BRL" && mp.amountCents === order.totalCents;

  const data = {
    orderId: order.id,
    gateway: "mercadopago",
    method: mp.method,
    status,
    amountCents: mp.amountCents,
    installments: mp.installments,
    pixQrCode: mp.pixQrCode,
    pixQrCodeBase64: mp.pixQrCodeBase64,
    pixExpiresAt: mp.method === "PIX" ? mp.expiresAt : null,
    boletoUrl: mp.boletoUrl,
    statusDetail: mp.statusDetail,
    rawResponse: JSON.parse(JSON.stringify(mp.raw)) as Prisma.InputJsonValue,
    approvedAt: mp.approvedAt,
  };
  await db.payment.upsert({ where: { externalId: mp.id }, create: { externalId: mp.id, ...data }, update: data });

  if (status === "APROVADO") {
    if (!amountOk) {
      console.error(`[pedido] pagamento ${mp.id} com valor/moeda diferente do pedido #${order.number} — NÃO confirmado`);
      await db.orderStatusHistory.create({
        data: { orderId: order.id, fromStatus: order.status, toStatus: order.status, note: `Atenção: pagamento ${mp.id} aprovado com valor diferente do pedido. Confira no Mercado Pago.` },
      });
      return { orderId: order.id, orderStatus: order.status };
    }
    return { orderId: order.id, orderStatus: await markPaid(order.id, mp.id) };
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
    const until = mp.expiresAt ? new Date(mp.expiresAt.getTime() + 60 * 60_000) : new Date(Date.now() + 2 * 24 * 60 * 60_000);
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

/** Consulta no Mercado Pago os pagamentos pendentes do pedido (reserva para quando o aviso atrasa). */
export async function refreshOrderPayments(orderId: string): Promise<void> {
  const pending = await db.payment.findMany({
    where: { orderId, status: { in: ["PENDENTE", "EM_ANALISE"] }, externalId: { not: null } },
    select: { externalId: true },
  });
  for (const p of pending) {
    try {
      if (!p.externalId!.startsWith("ORD")) continue; // pagamento antigo da API Payments: não há o que consultar
      const charge = chargeFromOrder(await getMpOrder(p.externalId!));
      if (charge) await applyMpCharge(charge);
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
