import { Plus, Tags } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { connection } from "next/server";
import { Suspense } from "react";

import { NoCouponPermission } from "@/components/admin/coupons/no-permission";
import { requireAdminPage } from "@/features/auth/session";
import { couponLabel } from "@/features/coupons/rules";
import { COUNTS_AS_USE } from "@/features/coupons/service";
import { db } from "@/lib/db";
import { formatBRL } from "@/lib/money";

export const metadata: Metadata = { title: "Cupons", robots: { index: false } };

const shortDate = (d: Date) => d.toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" });

async function loadCoupons() {
  const coupons = await db.coupon.findMany({
    orderBy: [{ active: "desc" }, { createdAt: "desc" }],
    include: { _count: { select: { orders: { where: COUNTS_AS_USE } } } },
  });
  const now = new Date();
  return coupons.map((c) => {
    const uses = c._count.orders;
    const scheduled = c.startsAt !== null && now < c.startsAt;
    const status = !c.active
      ? "Desligado"
      : c.endsAt && now > c.endsAt
        ? "Vencido"
        : c.maxUses !== null && uses >= c.maxUses
          ? "Usos esgotados"
          : scheduled
            ? "Agendado"
            : "Valendo";
    const rules = [
      couponLabel(c),
      c.minSubtotalCents ? `compra mínima ${formatBRL(c.minSubtotalCents)}` : null,
      c.firstPurchaseOnly ? "primeira compra" : null,
      scheduled ? `a partir de ${shortDate(c.startsAt!)}` : null,
      c.endsAt ? `até ${shortDate(c.endsAt)}` : null,
    ];
    return {
      id: c.id,
      code: c.code,
      description: c.description,
      status,
      rules: rules.filter(Boolean).join(" · "),
      uses: c.maxUses !== null ? `${uses} de ${c.maxUses} usos` : `${uses} ${uses === 1 ? "uso" : "usos"}`,
    };
  });
}

async function CouponList() {
  await connection();
  const user = await requireAdminPage("/admin/cupons");
  if (!user.can("GERENCIAR_CUPONS")) return <NoCouponPermission />;

  const coupons = await loadCoupons();

  return (
    <div className="mx-auto max-w-5xl space-y-6 p-6 lg:p-10">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-4xl">Cupons</h1>
          <p className="text-sm text-muted-foreground">A cliente digita o código no resumo da compra.</p>
        </div>
        <Link
          href="/admin/cupons/novo"
          className="inline-flex h-11 items-center gap-2 rounded-full bg-primary px-5 font-semibold text-primary-foreground transition hover:opacity-90"
        >
          <Plus className="size-4" /> Novo cupom
        </Link>
      </header>

      {coupons.length === 0 ? (
        <div className="grid place-items-center gap-3 rounded-2xl border bg-card p-12 text-center">
          <Tags className="size-10 text-muted-foreground" aria-hidden />
          <p className="text-lg font-semibold">Nenhum cupom ainda</p>
          <Link href="/admin/cupons/novo" className="text-primary underline">
            Criar o primeiro
          </Link>
        </div>
      ) : (
        <ul className="divide-y overflow-hidden rounded-2xl border bg-card">
          {coupons.map((c) => (
            <li key={c.id}>
              <Link href={`/admin/cupons/editar?id=${c.id}`} className="flex items-center gap-4 p-4 transition hover:bg-muted/60">
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-semibold tracking-wide">{c.code}</span>
                  <span className="block text-sm text-muted-foreground">{c.rules}</span>
                  {c.description ? <span className="block truncate text-xs text-muted-foreground">{c.description}</span> : null}
                </span>
                <span className="shrink-0 text-right">
                  <span
                    className={`inline-block rounded-full px-2.5 py-1 text-xs font-semibold ${c.status === "Valendo" ? "bg-primary/15 text-primary" : "bg-muted text-muted-foreground"}`}
                  >
                    {c.status}
                  </span>
                  <span className="mt-1 block text-xs text-muted-foreground tabular-nums">{c.uses}</span>
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export default function CuponsPage() {
  return (
    <Suspense fallback={<div className="p-10 text-muted-foreground">Carregando cupons…</div>}>
      <CouponList />
    </Suspense>
  );
}
