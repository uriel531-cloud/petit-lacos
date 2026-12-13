"use server";

import { z } from "zod";

import { publicErrorMessage, requirePermission } from "@/features/auth/session";
import { logActivity } from "@/lib/activity";
import { db } from "@/lib/db";

import { endOfDayInBrazil, MAX_PERCENT, normalizeCouponCode, startOfDayInBrazil } from "./rules";

export type SaveCouponResult = { ok: true; id: string } | { ok: false; error: string };

const optionalDate = z.iso.date("Data inválida.").nullable();
const LIMIT_MESSAGE = "Os limites de uso precisam ser números inteiros, a partir de 1.";
const optionalLimit = z.number(LIMIT_MESSAGE).int(LIMIT_MESSAGE).min(1, LIMIT_MESSAGE).max(1_000_000, "Limite de usos alto demais.").nullable();

const couponSchema = z
  .object({
    id: z.string().max(64).optional(),
    code: z
      .string()
      .transform(normalizeCouponCode)
      .pipe(z.string().regex(/^[A-Z0-9_-]{3,30}$/, "O código precisa ter de 3 a 30 letras ou números, sem acentos. Ex.: NATAL10")),
    description: z.string().trim().max(200),
    type: z.enum(["PERCENTUAL", "VALOR_FIXO"]),
    value: z.number("Informe o desconto.").int("Use uma porcentagem inteira, ex.: 10").min(1, "Informe o desconto.").max(10_000_000, "Desconto alto demais."),
    minSubtotalCents: z.number().int().min(1).max(10_000_000, "Compra mínima alta demais.").nullable(),
    maxUses: optionalLimit,
    perCustomerLimit: optionalLimit,
    firstPurchaseOnly: z.boolean(),
    startsOn: optionalDate,
    endsOn: optionalDate,
    active: z.boolean(),
  })
  .refine((c) => c.type !== "PERCENTUAL" || c.value <= MAX_PERCENT, `O desconto pode ser de no máximo ${MAX_PERCENT}%.`)
  .refine((c) => !c.startsOn || !c.endsOn || c.startsOn <= c.endsOn, "O último dia não pode ser antes do primeiro.");

export type CouponInput = z.input<typeof couponSchema>;

/** Cria ou atualiza um cupom. Pedidos já feitos guardam o desconto que receberam. */
export async function saveCoupon(input: CouponInput): Promise<SaveCouponResult> {
  try {
    const user = await requirePermission("GERENCIAR_CUPONS");
    const parsed = couponSchema.safeParse(input);
    if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Dados inválidos." };
    const { id, startsOn, endsOn, description, ...fields } = parsed.data;

    const clash = await db.coupon.findUnique({ where: { code: fields.code }, select: { id: true } });
    if (clash && clash.id !== id) return { ok: false, error: `Já existe um cupom com o código ${fields.code}.` };
    if (id && !(await db.coupon.findUnique({ where: { id }, select: { id: true } }))) {
      return { ok: false, error: "Cupom não encontrado. Ele pode ter sido excluído." };
    }

    const data = {
      ...fields,
      description: description || null,
      startsAt: startsOn ? startOfDayInBrazil(startsOn) : null,
      endsAt: endsOn ? endOfDayInBrazil(endsOn) : null,
    };
    const coupon = id ? await db.coupon.update({ where: { id }, data }) : await db.coupon.create({ data });
    await logActivity(user.id, id ? "cupom.editado" : "cupom.criado", { entityType: "cupom", entityId: coupon.id, data: { codigo: coupon.code } });
    return { ok: true, id: coupon.id };
  } catch (error) {
    return { ok: false, error: publicErrorMessage(error) };
  }
}

/** Exclui um cupom (os pedidos que usaram continuam com o código e o desconto registrados). */
export async function deleteCoupon(id: string): Promise<{ ok: true } | { ok: false; error: string }> {
  try {
    const user = await requirePermission("GERENCIAR_CUPONS");
    const couponId = z.string().min(1).max(64).parse(id);
    const coupon = await db.coupon.findUnique({ where: { id: couponId }, select: { code: true } });
    if (!coupon) return { ok: false, error: "Cupom não encontrado." };
    await db.coupon.delete({ where: { id: couponId } });
    await logActivity(user.id, "cupom.excluido", { entityType: "cupom", entityId: couponId, data: { codigo: coupon.code } });
    return { ok: true };
  } catch (error) {
    return { ok: false, error: publicErrorMessage(error) };
  }
}
