"use server";

import { headers } from "next/headers";
import { z } from "zod";

import { DELIVERY_METHODS, parseSchedule, scheduleProblem } from "./delivery";
import { normalizeCouponCode } from "@/features/coupons/rules";
import { previewCoupon } from "@/features/coupons/service";
import { isMercadoPagoConfigured } from "@/features/payments/mercadopago";
import { getPublicStoreSettings } from "@/features/store/settings";
import { db } from "@/lib/db";
import { isValidCpf, normalizeBrPhone, onlyDigits } from "@/lib/br";
import { publicErrorMessage, UserFacingError } from "@/lib/errors";

import {
  createOrder,
  payOrder,
  quoteLines,
  recentOrdersFromIp,
  refreshOrderPayments,
  releaseExpiredOrders,
  switchPaymentMethod,
  type BrickPayment,
  type PaymentResult,
  type QuotedLine,
} from "./service";

const itemsSchema = z
  .array(z.object({ variantId: z.string().min(1).max(64), quantity: z.number().int().min(1).max(20) }))
  .min(1, "Sua sacola está vazia.")
  .max(30, "Muitos itens na sacola.");

const couponCodeSchema = z
  .string()
  .transform(normalizeCouponCode)
  .pipe(z.string().min(1, "Digite o código do cupom.").max(30, "Cupom não encontrado. Confira o código."));

const tokenSchema = z.string().regex(/^[A-Za-z0-9_-]{20,64}$/);

async function clientIp() {
  const h = await headers();
  return (h.get("x-real-ip") ?? h.get("x-forwarded-for")?.split(",")[0])?.trim().slice(0, 64) || "local";
}

/** Recalcula a sacola com preços e estoque do banco (para mostrar no checkout). */
export async function quoteCartAction(input: unknown): Promise<{ ok: true; lines: QuotedLine[]; subtotalCents: number } | { ok: false; error: string }> {
  try {
    const items = itemsSchema.parse(input);
    return { ok: true, ...(await quoteLines(items)) };
  } catch (error) {
    if (error instanceof z.ZodError) return { ok: false, error: error.issues[0]?.message ?? "Sacola inválida." };
    return { ok: false, error: publicErrorMessage(error) };
  }
}

export type CouponQuoteResult = { ok: true; code: string; discountCents: number } | { ok: false; error: string };

/** Confere o cupom digitado no checkout. O desconto é calculado de novo ao criar o pedido. */
export async function applyCouponAction(input: unknown): Promise<CouponQuoteResult> {
  try {
    const { items, code } = z.object({ items: itemsSchema, code: couponCodeSchema }).parse(input);
    const { subtotalCents } = await quoteLines(items);
    const coupon = await previewCoupon(code, subtotalCents);
    return { ok: true, code: coupon.code, discountCents: coupon.discountCents };
  } catch (error) {
    if (error instanceof z.ZodError) return { ok: false, error: error.issues[0]?.message ?? "Cupom inválido." };
    return { ok: false, error: publicErrorMessage(error, "Não conseguimos conferir o cupom. Tente de novo.") };
  }
}

const checkoutSchema = z.object({
  items: itemsSchema,
  couponCode: couponCodeSchema.optional(),
  name: z.string().trim().min(3, "Informe seu nome completo.").max(120),
  email: z.email("Informe um e-mail válido.").trim().toLowerCase().max(160),
  whatsapp: z
    .string()
    .trim()
    .transform((v, ctx) => {
      const phone = normalizeBrPhone(v);
      if (!phone) ctx.addIssue({ code: "custom", message: "Informe um WhatsApp com DDD, ex.: (35) 99999-9999." });
      return phone ?? "";
    }),
  cpf: z
    .string()
    .trim()
    .refine(isValidCpf, "CPF inválido. Confira os números.")
    .transform(onlyDigits),
  deliveryMethod: z.enum(DELIVERY_METHODS, { message: "Escolha como quer receber: retirada ou motoboy." }),
  scheduleDate: z.string().trim().regex(/^\d{4}-\d{2}-\d{2}$/, "Escolha a data."),
  scheduleTime: z.string().trim().regex(/^\d{2}:\d{2}$/, "Escolha o horário."),
  localArea: z.string().trim().max(200).optional(),
  notes: z.string().trim().max(500).optional(),
  website: z.string().max(0).optional(), // campo-isca: robôs preenchem, pessoas não veem
}).superRefine((data, ctx) => {
  const when = parseSchedule(data.scheduleDate, data.scheduleTime);
  if (!when) ctx.addIssue({ code: "custom", path: ["scheduleTime"], message: "Escolha um horário da lista." });
  else {
    const problem = scheduleProblem(when);
    if (problem) ctx.addIssue({ code: "custom", path: ["scheduleDate"], message: problem });
  }
  if (data.deliveryMethod === "MOTOBOY" && (data.localArea ?? "").length < 8) {
    ctx.addIssue({ code: "custom", path: ["localArea"], message: "Informe o endereço para o motoboy: rua, número, bairro e cidade." });
  }
});

export type CreateOrderResult = { ok: true; token: string; number: number } | { ok: false; error: string; field?: string };

/** Cria o pedido. O valor é calculado no servidor; do navegador só vêm variantes e quantidades. */
export async function createOrderAction(input: unknown): Promise<CreateOrderResult> {
  try {
    const parsed = checkoutSchema.safeParse(input);
    if (!parsed.success) {
      const issue = parsed.error.issues[0];
      return { ok: false, error: issue?.message ?? "Confira os dados.", field: issue?.path[0]?.toString() };
    }
    if (!isMercadoPagoConfigured()) throw new UserFacingError("O pagamento online está em manutenção. Fale com a gente pelo WhatsApp para comprar.");

    const ip = await clientIp();
    if ((await recentOrdersFromIp(ip)) >= 10) throw new UserFacingError("Muitos pedidos em pouco tempo. Espere alguns minutos ou fale com a gente pelo WhatsApp.");

    const { website, scheduleDate, scheduleTime, ...data } = parsed.data;
    if (website) throw new UserFacingError("Não conseguimos criar o pedido. Tente de novo.");
    const order = await createOrder({ ...data, scheduledAt: parseSchedule(scheduleDate, scheduleTime)!, ip });
    return { ok: true, ...order };
  } catch (error) {
    return { ok: false, error: publicErrorMessage(error, "Não conseguimos criar o pedido. Tente de novo.") };
  }
}

// ── Pagamento (dados que o Payment Brick do Mercado Pago devolve no onSubmit) ──

const identification = z.object({ type: z.string().trim().min(2).max(10), number: z.string().trim().min(5).max(20) });

const brickSchema = z.discriminatedUnion("selectedPaymentMethod", [
  z.object({
    selectedPaymentMethod: z.literal("credit_card"),
    formData: z.object({
      token: z.string().min(8).max(200),
      installments: z.coerce.number().int().min(1).max(24),
      payment_method_id: z.string().min(2).max(40),
      issuer_id: z.union([z.string(), z.number()]).optional().nullable(),
      payer: z.object({ email: z.email(), identification }),
    }),
  }),
  z.object({
    selectedPaymentMethod: z.literal("bank_transfer"),
    formData: z.object({
      payment_method_id: z.literal("pix"),
      payer: z.object({
        email: z.email(),
        first_name: z.string().max(80).optional(),
        last_name: z.string().max(80).optional(),
        identification: identification.optional(),
      }),
    }),
  }),
  z.object({
    selectedPaymentMethod: z.literal("ticket"),
    formData: z.object({
      payment_method_id: z.string().min(2).max(40),
      payer: z.object({
        email: z.email(),
        first_name: z.string().trim().min(1).max(80),
        last_name: z.string().trim().min(1).max(80),
        identification,
        address: z.object({
          zip_code: z.string().trim().min(8).max(9),
          street_name: z.string().trim().min(1).max(120),
          street_number: z.union([z.string(), z.number()]).transform(String),
          neighborhood: z.string().trim().min(1).max(80),
          city: z.string().trim().min(1).max(80),
          federal_unit: z.string().trim().length(2),
        }),
      }),
    }),
  }),
]);

function toBrickPayment(data: z.infer<typeof brickSchema>): BrickPayment {
  if (data.selectedPaymentMethod === "credit_card") {
    const f = data.formData;
    return {
      kind: "card",
      token: f.token,
      installments: f.installments,
      paymentMethodId: f.payment_method_id,
      issuerId: f.issuer_id ? String(f.issuer_id) : undefined,
      email: f.payer.email,
      docType: f.payer.identification.type,
      docNumber: onlyDigits(f.payer.identification.number),
    };
  }
  if (data.selectedPaymentMethod === "bank_transfer") {
    const p = data.formData.payer;
    return {
      kind: "pix",
      email: p.email,
      firstName: p.first_name,
      lastName: p.last_name,
      docType: p.identification?.type,
      docNumber: p.identification ? onlyDigits(p.identification.number) : undefined,
    };
  }
  const p = data.formData.payer;
  return {
    kind: "boleto",
    paymentMethodId: data.formData.payment_method_id,
    email: p.email,
    firstName: p.first_name,
    lastName: p.last_name,
    docType: p.identification.type,
    docNumber: onlyDigits(p.identification.number),
    address: {
      zipCode: onlyDigits(p.address.zip_code),
      streetName: p.address.street_name,
      streetNumber: p.address.street_number,
      neighborhood: p.address.neighborhood,
      city: p.address.city,
      federalUnit: p.address.federal_unit.toUpperCase(),
    },
  };
}

export type PayOrderResult = ({ ok: true } & PaymentResult) | { ok: false; error: string };

/** Recebe o que o Payment Brick devolveu e cria o pagamento no Mercado Pago. */
export async function payOrderAction(token: unknown, brickData: unknown, deviceId?: unknown): Promise<PayOrderResult> {
  try {
    const orderToken = tokenSchema.parse(token);
    // Device ID gerado pelo script security.js do Mercado Pago no navegador (opcional)
    const device = typeof deviceId === "string" && /^[A-Za-z0-9._:-]{1,200}$/.test(deviceId) ? deviceId : undefined;
    const parsed = brickSchema.safeParse(normalizeBrickData(brickData));
    if (!parsed.success) return { ok: false, error: "Meio de pagamento não aceito ou dados incompletos. Confira e tente de novo." };
    const settings = await getPublicStoreSettings();
    const result = await payOrder(orderToken, toBrickPayment(parsed.data), Math.max(1, settings.maxInstallmentsNoInterest), device);
    return { ok: true, ...result };
  } catch (error) {
    if (error instanceof z.ZodError) return { ok: false, error: "Pedido inválido." };
    return { ok: false, error: publicErrorMessage(error, "Não conseguimos processar o pagamento. Tente de novo.") };
  }
}

/** O Brick chama o cartão de "creditCard" no onSubmit; normalizamos para o nome da API. */
function normalizeBrickData(input: unknown) {
  if (!input || typeof input !== "object") return input;
  const data = input as { selectedPaymentMethod?: string; paymentType?: string; formData?: unknown };
  const method = data.paymentType ?? data.selectedPaymentMethod;
  const map: Record<string, string> = { creditCard: "credit_card", credit_card: "credit_card", bank_transfer: "bank_transfer", ticket: "ticket" };
  return { selectedPaymentMethod: map[method ?? ""] ?? method, formData: data.formData };
}

/** Usado pela página do pedido para saber se o Pix/boleto já foi pago (reserva caso o aviso atrase). */
export async function checkOrderAction(token: unknown): Promise<{ ok: true; status: string } | { ok: false }> {
  try {
    const orderToken = tokenSchema.parse(token);
    const order = await db.order.findUnique({ where: { publicToken: orderToken }, select: { id: true, status: true } });
    if (!order) return { ok: false };
    if (order.status === "AGUARDANDO_PAGAMENTO") {
      await refreshOrderPayments(order.id);
      await releaseExpiredOrders(order.id);
    }
    const fresh = await db.order.findUniqueOrThrow({ where: { id: order.id }, select: { status: true } });
    return { ok: true, status: fresh.status };
  } catch {
    return { ok: false };
  }
}

/** A cliente gerou Pix/boleto mas quer pagar com cartão: cancela o pendente e volta para a escolha. */
export async function switchPaymentMethodAction(token: unknown): Promise<{ ok: true; status: string } | { ok: false; error: string }> {
  try {
    const orderToken = tokenSchema.parse(token);
    const r = await switchPaymentMethod(orderToken);
    return { ok: true, status: r.orderStatus };
  } catch (error) {
    if (error instanceof z.ZodError) return { ok: false, error: "Pedido inválido." };
    return { ok: false, error: publicErrorMessage(error, "Não conseguimos trocar a forma de pagamento. Tente de novo.") };
  }
}
