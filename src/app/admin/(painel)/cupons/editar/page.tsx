import { ArrowLeft } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";

import { CouponForm } from "@/components/admin/coupons/coupon-form";
import { NoCouponPermission } from "@/components/admin/coupons/no-permission";
import { requireAdminPage } from "@/features/auth/session";
import { getCouponForEdit } from "@/features/coupons/admin-queries";

export const metadata: Metadata = { title: "Editar cupom", robots: { index: false } };

type SearchParams = Promise<{ id?: string | string[] }>;

async function EditCoupon({ searchParams }: { searchParams: SearchParams }) {
  const { id } = await searchParams;
  const user = await requireAdminPage("/admin/cupons");
  if (!user.can("GERENCIAR_CUPONS")) return <NoCouponPermission />;

  if (typeof id !== "string" || id.length > 64) notFound();
  const coupon = await getCouponForEdit(id);
  if (!coupon) notFound();

  return (
    <div className="mx-auto max-w-3xl space-y-6 p-6 lg:p-10">
      <Link href="/admin/cupons" className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
        <ArrowLeft className="size-4" /> Cupons
      </Link>
      <h1 className="text-4xl break-all">{coupon.code}</h1>
      <CouponForm key={coupon.id} initial={coupon} />
    </div>
  );
}

export default function EditarCupomPage({ searchParams }: { searchParams: SearchParams }) {
  return (
    <Suspense fallback={<div className="p-10 text-muted-foreground">Carregando…</div>}>
      <EditCoupon searchParams={searchParams} />
    </Suspense>
  );
}
