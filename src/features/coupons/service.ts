import "server-only";

import type { Prisma } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import { UserFacingError } from "@/lib/errors";

import { couponDiscountCents, couponProblem, normalizeCouponCode } from "./rules";

export type AppliedCoupon = { id: string; code: string; discountCents: number };

const NOT_FOUND = "Cupom não encontrado. Confira o código.";
const SOLD_OUT = "Este cupom atingiu o limite de usos.";

/**
 * Um uso = um pedido que não foi cancelado. Contamos direto nos pedidos (e não em um contador),
 * então o pedido que vence sem pagamento devolve o uso do cupom sozinho.
 */
export const COUNTS_AS_USE = { status: { not: "CANCELADO" } } satisfies Prisma.OrderWhereInput;

/** Confere o cupom para mostrar no checkout. Limites por cliente só são conferidos ao criar o pedido (precisam do CPF). */
export async function previewCoupon(rawCode: string, subtotalCents: number): Promise<AppliedCoupon> {
  const coupon = await db.coupon.findUnique({ where: { code: normalizeCouponCode(rawCode) } });
  if (!coupon) throw new UserFacingError(NOT_FOUND);
  const problem = couponProblem(coupon, subtotalCents);
  if (problem) throw new UserFacingError(problem);
  if (coupon.maxUses !== null && (await db.order.count({ where: { couponId: coupon.id, ...COUNTS_AS_USE } })) >= coupon.maxUses) {
    throw new UserFacingError(SOLD_OUT);
  }
  return { id: coupon.id, code: coupon.code, discountCents: couponDiscountCents(coupon, subtotalCents) };
}

/**
 * Confere todas as regras dentro da transação que cria o pedido. A linha do cupom fica travada até o
 * fim, então duas compras ao mesmo tempo não passam juntas pelo último uso.
 */
export async function claimCoupon(
  tx: Prisma.TransactionClient,
  args: { code: string; subtotalCents: number; email: string; cpf: string },
): Promise<AppliedCoupon> {
  const code = normalizeCouponCode(args.code);
  await tx.$queryRaw`SELECT "id" FROM "Coupon" WHERE "code" = ${code} FOR UPDATE`;
  const coupon = await tx.coupon.findUnique({ where: { code } });
  if (!coupon) throw new UserFacingError(NOT_FOUND);
  const problem = couponProblem(coupon, args.subtotalCents);
  if (problem) throw new UserFacingError(problem);

  const uses: Prisma.OrderWhereInput = { couponId: coupon.id, ...COUNTS_AS_USE };
  if (coupon.maxUses !== null && (await tx.order.count({ where: uses })) >= coupon.maxUses) throw new UserFacingError(SOLD_OUT);

  const sameCustomer: Prisma.OrderWhereInput = {
    OR: [{ customerCpf: args.cpf }, { customerEmail: { equals: args.email, mode: "insensitive" } }],
  };
  if (coupon.firstPurchaseOnly && (await tx.order.count({ where: { ...sameCustomer, paidAt: { not: null } } })) > 0) {
    throw new UserFacingError("Este cupom vale só para a primeira compra. Para continuar sem ele, toque em “Remover” no resumo.");
  }
  // "Primeira compra" também vale uma vez só, mesmo que o outro pedido ainda não tenha sido pago
  const perCustomer = coupon.firstPurchaseOnly ? 1 : coupon.perCustomerLimit;
  if (perCustomer !== null && (await tx.order.count({ where: { ...uses, ...sameCustomer } })) >= perCustomer) {
    throw new UserFacingError("Você já usou este cupom em outro pedido. Para continuar sem ele, toque em “Remover” no resumo.");
  }
  return { id: coupon.id, code: coupon.code, discountCents: couponDiscountCents(coupon, args.subtotalCents) };
}
