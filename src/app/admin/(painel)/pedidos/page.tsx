import { ShoppingCart } from "lucide-react";
import type { Metadata } from "next";
import { connection } from "next/server";
import Link from "next/link";
import { Suspense } from "react";

import { requireAdminPage } from "@/features/auth/session";
import { deliveryLabel, formatSchedule } from "@/features/orders/delivery";
import { ORDER_STATUS, PAYMENT_METHOD } from "@/features/orders/labels";
import { releaseExpiredOrders } from "@/features/orders/service";
import type { Prisma } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import { formatBRL } from "@/lib/money";

export const metadata: Metadata = { title: "Pedidos", robots: { index: false } };

const FILTERS = [
  { key: "combinar", label: "Combinar entrega", where: { status: { in: ["PAGO", "AGUARDANDO_COMBINAR_ENTREGA"] } } },
  { key: "aguardando", label: "Aguardando pagamento", where: { status: "AGUARDANDO_PAGAMENTO" } },
  { key: "combinada", label: "Entrega combinada", where: { status: "ENTREGA_COMBINADA" } },
  { key: "entregues", label: "Entregues", where: { status: "ENTREGUE" } },
  { key: "cancelados", label: "Cancelados", where: { status: { in: ["CANCELADO", "REEMBOLSADO"] } } },
  { key: "todos", label: "Todos", where: {} },
] as const satisfies readonly { key: string; label: string; where: Prisma.OrderWhereInput }[];

function NoOrderPermission() {
  return (
    <div className="p-10">
      <h1 className="text-3xl">Sem permissão</h1>
      <p className="mt-2 text-muted-foreground">Peça para a dona da loja liberar o acesso aos pedidos.</p>
    </div>
  );
}

async function OrderList({ searchParams }: { searchParams: PageProps<"/admin/pedidos">["searchParams"] }) {
  await connection();
  const user = await requireAdminPage("/admin/pedidos");
  if (!user.can("GERENCIAR_PEDIDOS")) return <NoOrderPermission />;

  await releaseExpiredOrders(undefined, { refreshCache: false });
  const sp = await searchParams;
  const active = FILTERS.find((f) => f.key === sp.status) ?? FILTERS[0];
  const scope: Prisma.OrderWhereInput = user.can("VER_TODOS_PEDIDOS") ? {} : { sellerId: user.id };

  const [orders, counts] = await Promise.all([
    db.order.findMany({
      where: { ...scope, ...active.where },
      orderBy: { createdAt: "desc" },
      take: 100,
      include: {
        items: { select: { quantity: true } },
        localDelivery: { select: { method: true, scheduledAt: true } },
        payments: { where: { status: "APROVADO" }, select: { method: true, installments: true, amountCents: true } },
      },
    }),
    Promise.all(FILTERS.map((f) => (f.key === "todos" ? Promise.resolve(null) : db.order.count({ where: { ...scope, ...f.where } })))),
  ]);

  return (
    <div className="mx-auto max-w-5xl space-y-6 p-6 lg:p-10">
      <header>
        <h1 className="text-4xl">Pedidos</h1>
        <p className="text-sm text-muted-foreground">Pedidos pagos pelo site aparecem em “Combinar entrega”.</p>
      </header>

      <nav aria-label="Filtrar pedidos" className="flex flex-wrap gap-2">
        {FILTERS.map((f, i) => (
          <Link
            key={f.key}
            href={`/admin/pedidos?status=${f.key}`}
            className={`inline-flex h-9 items-center gap-2 rounded-full border px-4 text-sm font-semibold transition ${
              f.key === active.key ? "border-primary bg-primary text-primary-foreground" : "bg-card hover:bg-muted"
            }`}
          >
            {f.label}
            {counts[i] ? <span className="rounded-full bg-background/80 px-1.5 text-xs text-foreground">{counts[i]}</span> : null}
          </Link>
        ))}
      </nav>

      {orders.length === 0 ? (
        <div className="grid place-items-center gap-3 rounded-2xl border bg-card p-12 text-center">
          <ShoppingCart className="size-10 text-muted-foreground" aria-hidden />
          <p className="text-lg font-semibold">Nenhum pedido aqui</p>
        </div>
      ) : (
        <ul className="divide-y overflow-hidden rounded-2xl border bg-card">
          {orders.map((o) => {
            const status = ORDER_STATUS[o.status];
            const qty = o.items.reduce((n, i) => n + i.quantity, 0);
            // Só o pagamento aprovado com o valor certo do pedido
            const paid = o.payments.find((p) => p.amountCents === o.totalCents);
            return (
              <li key={o.id}>
                <Link href={`/admin/pedidos/detalhe?id=${o.id}`} className="flex items-center gap-4 p-4 transition hover:bg-muted/60">
                  <span className="w-16 shrink-0 font-bold tabular-nums">#{o.number}</span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-semibold">{o.customerName}</span>
                    <span className="block truncate text-sm text-muted-foreground">
                      {o.createdAt.toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short", timeZone: "America/Sao_Paulo" })} · {qty}{" "}
                      {qty === 1 ? "item" : "itens"}
                      {paid ? ` · ${PAYMENT_METHOD[paid.method]}${paid.installments && paid.installments > 1 ? ` ${paid.installments}x` : ""}` : ""}
                    </span>
                    {o.localDelivery ? (
                      <span className="block truncate text-sm font-semibold text-primary">
                        {deliveryLabel(o.localDelivery.method)}
                        {o.localDelivery.scheduledAt ? ` · ${formatSchedule(o.localDelivery.scheduledAt)}` : ""}
                      </span>
                    ) : null}
                  </span>
                  <span className="hidden font-semibold tabular-nums sm:block">{formatBRL(o.totalCents)}</span>
                  <span className={`shrink-0 rounded-full px-2.5 py-1 text-xs font-semibold ${status.className}`}>{status.label}</span>
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

export default function PedidosPage({ searchParams }: PageProps<"/admin/pedidos">) {
  return (
    <Suspense fallback={<div className="p-10 text-muted-foreground">Carregando pedidos…</div>}>
      <OrderList searchParams={searchParams} />
    </Suspense>
  );
}
