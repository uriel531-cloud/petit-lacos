import "server-only";

import type { CouponFormData } from "@/components/admin/coupons/coupon-form";
import { todayInBrazil } from "@/features/orders/delivery";
import { db } from "@/lib/db";

export const EMPTY_COUPON: CouponFormData = {
  code: "",
  description: "",
  type: "PERCENTUAL",
  value: "",
  minSubtotal: "",
  maxUses: "",
  perCustomerLimit: "1",
  firstPurchaseOnly: false,
  startsOn: "",
  endsOn: "",
  active: true,
};

const centsToInput = (cents: number) => (cents / 100).toFixed(2).replace(".", ",");

/** Cupom no formato dos campos do formulário. */
export async function getCouponForEdit(id: string): Promise<CouponFormData | null> {
  const c = await db.coupon.findUnique({ where: { id } });
  if (!c) return null;
  return {
    id: c.id,
    code: c.code,
    description: c.description ?? "",
    type: c.type,
    value: c.type === "PERCENTUAL" ? String(c.value) : centsToInput(c.value),
    minSubtotal: c.minSubtotalCents ? centsToInput(c.minSubtotalCents) : "",
    maxUses: c.maxUses?.toString() ?? "",
    perCustomerLimit: c.perCustomerLimit?.toString() ?? "",
    firstPurchaseOnly: c.firstPurchaseOnly,
    startsOn: c.startsAt ? todayInBrazil(c.startsAt) : "",
    endsOn: c.endsAt ? todayInBrazil(c.endsAt) : "",
    active: c.active,
  };
}
