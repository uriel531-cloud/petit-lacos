import { ArrowLeft } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";

import { CouponForm } from "@/components/admin/coupons/coupon-form";
import { NoCouponPermission } from "@/components/admin/coupons/no-permission";
import { requireAdminPage } from "@/features/auth/session";
import { EMPTY_COUPON } from "@/features/coupons/admin-queries";

export const metadata: Metadata = { title: "Novo cupom", robots: { index: false } };

async function NewCoupon() {
  const user = await requireAdminPage("/admin/cupons/novo");
  if (!user.can("GERENCIAR_CUPONS")) return <NoCouponPermission />;

  return (
    <div className="mx-auto max-w-3xl space-y-6 p-6 lg:p-10">
      <Link href="/admin/cupons" className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
        <ArrowLeft className="size-4" /> Cupons
      </Link>
      <h1 className="text-4xl">Novo cupom</h1>
      <CouponForm initial={EMPTY_COUPON} />
    </div>
  );
}

export default function NovoCupomPage() {
  return (
    <Suspense fallback={<div className="p-10 text-muted-foreground">Carregando…</div>}>
      <NewCoupon />
    </Suspense>
  );
}
