import type { CouponType } from "@/generated/prisma/enums";
import { formatBRL } from "@/lib/money";

/** Regras dos cupons (contas puras: usadas no checkout, no pedido e no painel). */

/** Os produtos nunca saem por menos que isto: o Mercado Pago não cobra pedido zerado. */
export const MIN_PRODUCTS_CENTS = 100;
export const MAX_PERCENT = 90;

/** "  natal 10 " → "NATAL10" */
export function normalizeCouponCode(input: string): string {
  return input.replace(/\s+/g, "").toUpperCase();
}

export type CouponRules = {
  type: CouponType;
  value: number;
  minSubtotalCents: number | null;
  startsAt: Date | null;
  endsAt: Date | null;
  active: boolean;
};

/** Desconto em centavos, só sobre os produtos (a taxa do motoboy não entra). */
export function couponDiscountCents(coupon: Pick<CouponRules, "type" | "value">, subtotalCents: number): number {
  const raw = coupon.type === "PERCENTUAL" ? Math.round((subtotalCents * coupon.value) / 100) : coupon.value;
  return Math.max(0, Math.min(raw, subtotalCents - MIN_PRODUCTS_CENTS));
}

/** Motivo de o cupom não valer agora para esta sacola, ou null se estiver tudo certo. */
export function couponProblem(coupon: CouponRules, subtotalCents: number, now = new Date()): string | null {
  if (!coupon.active) return "Este cupom não está mais valendo.";
  if (coupon.startsAt && now < coupon.startsAt) return "Este cupom ainda não começou a valer.";
  if (coupon.endsAt && now > coupon.endsAt) return "Este cupom já venceu.";
  if (coupon.minSubtotalCents && subtotalCents < coupon.minSubtotalCents) {
    return `Este cupom vale para compras a partir de ${formatBRL(coupon.minSubtotalCents)} em produtos.`;
  }
  if (couponDiscountCents(coupon, subtotalCents) <= 0) return "Este cupom não se aplica ao valor da sua sacola.";
  return null;
}

/** Ex.: "10% de desconto" | "R$ 5,00 de desconto" */
export function couponLabel(coupon: Pick<CouponRules, "type" | "value">): string {
  return `${coupon.type === "PERCENTUAL" ? `${coupon.value}%` : formatBRL(coupon.value)} de desconto`;
}

/**
 * Reparte o desconto entre os itens, para a soma enviada ao Mercado Pago ser igual ao valor cobrado.
 * Um item cujo total não divide certinho pela quantidade vira duas linhas (ex.: 3 por R$ 10,00 = 2 × 3,33 + 1 × 3,34).
 */
export function spreadDiscount<T extends { unitPriceCents: number; quantity: number }>(items: T[], discountCents: number): T[] {
  if (discountCents <= 0) return items;
  let subtotalLeft = items.reduce((sum, i) => sum + i.unitPriceCents * i.quantity, 0);
  let discountLeft = Math.min(discountCents, subtotalLeft);
  return items.flatMap((item) => {
    const total = item.unitPriceCents * item.quantity;
    // Proporcional ao que ainda falta: a última linha leva exatamente o resto
    const share = subtotalLeft > 0 ? Math.round((discountLeft * total) / subtotalLeft) : 0;
    subtotalLeft -= total;
    discountLeft -= share;
    const net = total - share;
    const unit = Math.floor(net / item.quantity);
    const extra = net - unit * item.quantity;
    return [
      { ...item, unitPriceCents: unit, quantity: item.quantity - extra },
      { ...item, unitPriceCents: unit + 1, quantity: extra },
    ].filter((line) => line.quantity > 0 && line.unitPriceCents > 0);
  });
}

// ── Validade (dias inteiros no horário de Brasília) ────────────────────────

export function startOfDayInBrazil(isoDate: string): Date {
  return new Date(`${isoDate}T00:00:00.000-03:00`);
}

export function endOfDayInBrazil(isoDate: string): Date {
  return new Date(`${isoDate}T23:59:59.999-03:00`);
}
