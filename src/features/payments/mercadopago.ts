import "server-only";

import { createHmac, timingSafeEqual } from "node:crypto";

import type { PaymentMethod, PaymentStatus } from "@/generated/prisma/enums";
import { env } from "@/lib/env";

export { rejectionMessage } from "./messages";

/**
 * Integração com o Mercado Pago pela API de Orders (/v1/orders) — só no servidor.
 * O Access Token nunca vai para o navegador; o navegador só recebe a Public Key.
 *
 * Por que Orders e não a antiga /v1/payments: com as credenciais desta conta a /v1/payments
 * recusa qualquer cobrança com 401 "Unauthorized use of live credentials" (code 7),
 * enquanto a /v1/orders aceita. A Orders é a API atual do Checkout Transparente.
 */

const API = "https://api.mercadopago.com";

export function isMercadoPagoConfigured() {
  return Boolean(env.MERCADOPAGO_ACCESS_TOKEN && mercadoPagoPublicKey());
}

export function mercadoPagoPublicKey(): string | null {
  // Aceita também o nome padrão do Mercado Pago (NEXT_PUBLIC_MP_PUBLIC_KEY)
  return env.NEXT_PUBLIC_MERCADOPAGO_PUBLIC_KEY || process.env.NEXT_PUBLIC_MP_PUBLIC_KEY?.trim() || null;
}

// ── Tipos (só os campos que o site usa) ───────────────────────────────────

export type MpOrderPayment = {
  id?: string;
  status?: string;
  status_detail?: string;
  amount?: string;
  paid_amount?: string;
  date_of_expiration?: string;
  card?: { last_four_digits?: string };
  payment_method?: {
    id?: string;
    type?: string;
    installments?: number;
    ticket_url?: string;
    qr_code?: string;
    qr_code_base64?: string;
  };
};

export type MpOrder = {
  id?: string;
  status?: string;
  status_detail?: string;
  external_reference?: string;
  total_amount?: string;
  total_paid_amount?: string;
  currency?: string;
  created_date?: string;
  last_updated_date?: string;
  transactions?: { payments?: MpOrderPayment[] };
};

export type MpOrderItem = {
  title: string;
  unit_price: string;
  quantity: number;
  external_code?: string;
  category_id?: string;
  description?: string;
  picture_url?: string;
};

export type MpPayer = {
  email: string;
  entity_type?: "individual" | "association";
  first_name?: string;
  last_name?: string;
  identification?: { type: string; number: string };
  phone?: { area_code: string; number: string };
  address?: { zip_code: string; street_name: string; street_number: string; neighborhood: string; city: string; state: string };
};

export type MpCreateOrderBody = {
  type: "online";
  processing_mode: "automatic";
  total_amount: string;
  external_reference: string;
  description?: string;
  payer: MpPayer;
  items?: MpOrderItem[];
  /**
   * Dados extras que ajudam o antifraude a aprovar (chaves "achatadas" com ponto, como pede a API de Orders):
   * developers/pt/docs/checkout-api-orders/payment-management/improve-payment-approval/industry-data
   */
  additional_info?: {
    "payer.authentication_type"?: "MOBILE" | "WEB";
    "payer.registration_date"?: string;
    "payer.is_prime_user"?: boolean;
    "payer.is_first_purchase_online"?: boolean;
    "payer.last_purchase"?: string;
    "shipment.express"?: boolean;
    "shipment.local_pickup"?: boolean;
  };
  config?: { statement_descriptor?: string };
  transactions: {
    payments: Array<{
      amount: string;
      expiration_time?: string;
      payment_method: { id: string; type: string; token?: string; installments?: number; statement_descriptor?: string };
    }>;
  };
};

/** Erro da API do Mercado Pago, com o status HTTP. */
export class MpApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly body: unknown,
  ) {
    super(message);
    this.name = "MpApiError";
  }
}

async function mpRequest(
  path: string,
  init: { method: "GET" | "POST"; body?: unknown; idempotencyKey?: string; deviceId?: string },
): Promise<{ status: number; body: unknown }> {
  if (!env.MERCADOPAGO_ACCESS_TOKEN) throw new Error("MERCADOPAGO_ACCESS_TOKEN não configurado");
  const res = await fetch(`${API}${path}`, {
    method: init.method,
    headers: {
      Authorization: `Bearer ${env.MERCADOPAGO_ACCESS_TOKEN}`,
      "Content-Type": "application/json",
      ...(init.idempotencyKey ? { "X-Idempotency-Key": init.idempotencyKey } : {}),
      // Device ID do aparelho da cliente (script security.js do Mercado Pago): melhora a aprovação
      ...(init.deviceId ? { "X-meli-session-id": init.deviceId } : {}),
    },
    body: init.body === undefined ? undefined : JSON.stringify(init.body),
    cache: "no-store",
    signal: AbortSignal.timeout(15_000),
  });
  const text = await res.text();
  let body: unknown = null;
  try {
    body = text ? JSON.parse(text) : null;
  } catch {
    body = text;
  }
  return { status: res.status, body };
}

function apiErrorMessage(body: unknown, status: number): string {
  if (body && typeof body === "object") {
    const b = body as { message?: string; errors?: Array<{ code?: string; message?: string; details?: string[] }> };
    if (b.errors?.length) return b.errors.map((e) => [e.code, e.message, ...(e.details ?? [])].filter(Boolean).join(": ")).join(" | ");
    if (b.message) return b.message;
  }
  return `HTTP ${status}`;
}

/**
 * Cria a order com um pagamento. O X-Idempotency-Key evita cobrança em dobro se a mesma tentativa for reenviada.
 * Cartão recusado: o Mercado Pago responde 402 junto com a order recusada; nesse caso a order é devolvida
 * normalmente (status "failed") para o pedido registrar a recusa e mostrar o motivo à cliente.
 */
export async function createMpOrder(body: MpCreateOrderBody, idempotencyKey: string, deviceId?: string): Promise<MpOrder> {
  const { status, body: res } = await mpRequest("/v1/orders", { method: "POST", body, idempotencyKey, deviceId });
  if (status >= 200 && status < 300) return res as MpOrder;
  const failedOrder = (res as { data?: MpOrder } | null)?.data;
  if (status === 402 && failedOrder?.id) return failedOrder;
  throw new MpApiError(apiErrorMessage(res, status), status, res);
}

export async function getMpOrder(id: string): Promise<MpOrder> {
  if (!/^[A-Za-z0-9_-]{1,64}$/.test(id)) throw new MpApiError("id de order inválido", 400, null);
  const { status, body } = await mpRequest(`/v1/orders/${id}`, { method: "GET" });
  if (status >= 200 && status < 300) return body as MpOrder;
  throw new MpApiError(apiErrorMessage(body, status), status, body);
}

/**
 * Cancela uma order que ainda espera a cliente (Pix ou boleto gerado e não pago).
 * Se ela não puder mais ser cancelada (já paga, já cancelada), devolve o estado atual dela.
 */
export async function cancelMpOrder(id: string, idempotencyKey: string): Promise<MpOrder> {
  if (!/^[A-Za-z0-9_-]{1,64}$/.test(id)) throw new MpApiError("id de order inválido", 400, null);
  const { status, body } = await mpRequest(`/v1/orders/${id}/cancel`, { method: "POST", idempotencyKey });
  if (status >= 200 && status < 300) return body as MpOrder;
  if (status === 409) return getMpOrder(id);
  throw new MpApiError(apiErrorMessage(body, status), status, body);
}

// ── Order do Mercado Pago → pagamento do nosso banco ───────────────────────

/** O pagamento já traduzido para o formato do site. */
export type MpCharge = {
  /** Id da order no Mercado Pago (ORD…): é o "Order ID" que o painel do Mercado Pago pede. */
  id: string;
  externalReference: string | null;
  status: PaymentStatus;
  /** Motivo detalhado: o do pagamento quando há (ex.: rejected_by_issuer), senão o da order. */
  statusDetail: string | null;
  amountCents: number;
  currency: string | null;
  method: PaymentMethod;
  installments: number | null;
  pixQrCode: string | null;
  pixQrCodeBase64: string | null;
  expiresAt: Date | null;
  boletoUrl: string | null;
  approvedAt: Date | null;
  raw: Record<string, unknown>;
};

export function chargeFromOrder(order: MpOrder): MpCharge | null {
  if (!order.id) return null;
  const payment = order.transactions?.payments?.[0];
  const pm = payment?.payment_method;
  const status = mapOrderStatus(order.status, order.status_detail);
  const method = mapPaymentMethod(pm?.type, pm?.id);
  const statusDetail = (status === "RECUSADO" ? payment?.status_detail : null) ?? order.status_detail ?? payment?.status_detail ?? null;
  const expiresAt = payment?.date_of_expiration ? new Date(payment.date_of_expiration) : null;

  return {
    id: order.id,
    externalReference: order.external_reference ?? null,
    status,
    statusDetail,
    amountCents: Math.round(Number(order.total_amount ?? payment?.amount ?? 0) * 100),
    currency: order.currency ?? null,
    method,
    installments: pm?.installments ?? null,
    pixQrCode: method === "PIX" ? (pm?.qr_code ?? null) : null,
    pixQrCodeBase64: method === "PIX" ? (pm?.qr_code_base64 ?? null) : null,
    expiresAt,
    boletoUrl: method === "BOLETO" ? (pm?.ticket_url ?? null) : null,
    approvedAt: status === "APROVADO" && order.last_updated_date ? new Date(order.last_updated_date) : null,
    // Guarda só o necessário para conferência (nada de dados completos do cartão)
    raw: {
      order_id: order.id,
      status: order.status,
      status_detail: order.status_detail,
      payment_id: payment?.id,
      payment_status: payment?.status,
      payment_status_detail: payment?.status_detail,
      payment_method_id: pm?.id,
      payment_type: pm?.type,
      total_amount: order.total_amount,
      total_paid_amount: order.total_paid_amount,
      installments: pm?.installments,
      created_date: order.created_date,
      last_updated_date: order.last_updated_date,
      date_of_expiration: payment?.date_of_expiration,
      card_last_four: payment?.card?.last_four_digits,
    },
  };
}

/**
 * Status da order (API de Orders) → status do pagamento no nosso banco.
 * Referência: developers/pt/docs/checkout-api-orders/payment-management/status/order-status
 */
export function mapOrderStatus(status?: string | null, detail?: string | null): PaymentStatus {
  switch (status) {
    case "processed": // accredited ou partially_refunded: o pedido segue pago
      return "APROVADO";
    case "processing":
      return "EM_ANALISE";
    case "action_required": // waiting_transfer (Pix), waiting_payment (boleto), waiting_capture, pending_challenge…
      return detail === "waiting_capture" ? "EM_ANALISE" : "PENDENTE";
    case "failed":
      return detail === "expired" ? "EXPIRADO" : "RECUSADO";
    case "canceled":
    case "cancelled":
      return detail === "expired" ? "EXPIRADO" : "CANCELADO";
    case "expired":
      return "EXPIRADO";
    case "refunded":
    case "charged_back":
      return "REEMBOLSADO";
    default: // created
      return "PENDENTE";
  }
}

export function mapPaymentMethod(type?: string | null, id?: string | null): PaymentMethod {
  if (id === "pix" || type === "bank_transfer") return "PIX";
  if (type === "ticket" || id === "boleto") return "BOLETO";
  return "CARTAO_CREDITO";
}

/**
 * Confere a assinatura x-signature do aviso (webhook) do Mercado Pago.
 * Modelo assinado: "id:<data.id>;request-id:<x-request-id>;ts:<ts>;" com HMAC-SHA256 da chave secreta.
 * O id é testado como chegou e em minúsculas: a documentação antiga pede minúsculas para ids
 * alfanuméricos, e o SDK oficial atual usa o id como chegou (as orders têm id em maiúsculas).
 */
export function verifyWebhookSignature(args: { signature: string | null; requestId: string | null; dataId: string; secret: string }): boolean {
  const parts = Object.fromEntries(
    (args.signature ?? "")
      .split(",")
      .map((p) => p.split("=").map((s) => s.trim()))
      .filter((p): p is [string, string] => p.length === 2 && Boolean(p[0]) && Boolean(p[1])),
  );
  const ts = parts.ts;
  const v1 = parts.v1;
  if (!ts || !v1) return false;
  const ids = new Set([args.dataId, args.dataId.toLowerCase()]);
  for (const id of ids) {
    let manifest = `id:${id};`;
    if (args.requestId) manifest += `request-id:${args.requestId};`;
    manifest += `ts:${ts};`;
    const expected = createHmac("sha256", args.secret).update(manifest).digest("hex");
    if (expected.length === v1.length && timingSafeEqual(Buffer.from(expected), Buffer.from(v1))) return true;
  }
  return false;
}
