import "server-only";

import { createHmac, timingSafeEqual } from "node:crypto";

import MercadoPagoConfig, { Payment } from "mercadopago";

import type { PaymentMethod, PaymentStatus } from "@/generated/prisma/enums";
import { env } from "@/lib/env";

export { rejectionMessage } from "./messages";

/**
 * Integração com o Mercado Pago (Payments API) — só no servidor.
 * O Access Token nunca vai para o navegador; o navegador só recebe a Public Key.
 */

export function isMercadoPagoConfigured() {
  return Boolean(env.MERCADOPAGO_ACCESS_TOKEN && mercadoPagoPublicKey());
}

export function mercadoPagoPublicKey(): string | null {
  // Aceita também o nome padrão do Mercado Pago (NEXT_PUBLIC_MP_PUBLIC_KEY)
  return env.NEXT_PUBLIC_MERCADOPAGO_PUBLIC_KEY || process.env.NEXT_PUBLIC_MP_PUBLIC_KEY?.trim() || null;
}

function paymentClient() {
  if (!env.MERCADOPAGO_ACCESS_TOKEN) throw new Error("MERCADOPAGO_ACCESS_TOKEN não configurado");
  return new Payment(new MercadoPagoConfig({ accessToken: env.MERCADOPAGO_ACCESS_TOKEN, options: { timeout: 15000 } }));
}

export type MpPayment = Awaited<ReturnType<Payment["get"]>>;
export type MpCreateBody = Parameters<Payment["create"]>[0]["body"];

/** Cria o pagamento. O X-Idempotency-Key evita cobrança em dobro se a mesma tentativa for reenviada. */
export async function createMpPayment(body: MpCreateBody, idempotencyKey: string): Promise<MpPayment> {
  return paymentClient().create({ body, requestOptions: { idempotencyKey: idempotencyKey } });
}

export async function getMpPayment(id: string | number): Promise<MpPayment> {
  return paymentClient().get({ id: String(id) });
}

/** URL para o Mercado Pago avisar o site. Só existe com endereço público em https. */
export function notificationUrl(): string | undefined {
  const site = env.NEXT_PUBLIC_SITE_URL.replace(/\/$/, "");
  if (!site.startsWith("https://") || /localhost|127\.0\.0\.1/.test(site)) return undefined;
  return `${site}/api/mercadopago/webhook`;
}

/** Status do Mercado Pago → status do pagamento no nosso banco. */
export function mapPaymentStatus(status?: string | null, detail?: string | null): PaymentStatus {
  switch (status) {
    case "approved":
      return "APROVADO";
    case "authorized":
    case "in_process":
    case "in_mediation":
      return "EM_ANALISE";
    case "rejected":
      return "RECUSADO";
    case "cancelled":
      return detail === "expired" ? "EXPIRADO" : "CANCELADO";
    case "refunded":
    case "charged_back":
      return "REEMBOLSADO";
    default:
      return "PENDENTE";
  }
}

export function mapPaymentMethod(paymentTypeId?: string | null, paymentMethodId?: string | null): PaymentMethod {
  if (paymentMethodId === "pix" || paymentTypeId === "bank_transfer") return "PIX";
  if (paymentTypeId === "ticket") return "BOLETO";
  return "CARTAO_CREDITO";
}

/**
 * Confere a assinatura x-signature do aviso (webhook) do Mercado Pago.
 * Modelo assinado: "id:<data.id>;request-id:<x-request-id>;ts:<ts>;" com HMAC-SHA256 da chave secreta.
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
  // O Mercado Pago assina o id em minúsculas quando ele é alfanumérico
  const id = /^[a-z0-9]+$/i.test(args.dataId) ? args.dataId.toLowerCase() : args.dataId;
  let manifest = `id:${id};`;
  if (args.requestId) manifest += `request-id:${args.requestId};`;
  manifest += `ts:${ts};`;
  const expected = createHmac("sha256", args.secret).update(manifest).digest("hex");
  return expected.length === v1.length && timingSafeEqual(Buffer.from(expected), Buffer.from(v1));
}
