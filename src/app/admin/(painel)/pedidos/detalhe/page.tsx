import { ArrowLeft, CalendarClock, ExternalLink } from "lucide-react";
import type { Metadata } from "next";
import { connection } from "next/server";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";

import { OrderActions } from "@/components/admin/orders/order-actions";
import { WhatsAppIcon } from "@/components/store/layout/whatsapp-button";
import { requireAdminPage } from "@/features/auth/session";
import { deliveryLabel, formatSchedule } from "@/features/orders/delivery";
import { ORDER_STATUS, PAYMENT_METHOD, PAYMENT_STATUS } from "@/features/orders/labels";
import { refreshOrderPayments, releaseExpiredOrders } from "@/features/orders/service";
import { getPublicStoreSettings } from "@/features/store/settings";
import { fillTemplate, whatsappLink } from "@/features/whatsapp/links";
import { formatBrPhone, maskCpf } from "@/lib/br";
import { db } from "@/lib/db";
import { formatBRL } from "@/lib/money";

export const metadata: Metadata = { title: "Pedido", robots: { index: false } };

const dateTime = (d: Date) => d.toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short", timeZone: "America/Sao_Paulo" });

async function loadOrder(id: string) {
  return db.order.findUnique({
    where: { id },
    include: {
      items: true,
      localDelivery: true,
      payments: { orderBy: { createdAt: "desc" } },
      statusHistory: { orderBy: { createdAt: "desc" }, include: { changedBy: { select: { name: true } } } },
    },
  });
}

async function OrderDetail({ searchParams }: { searchParams: PageProps<"/admin/pedidos/detalhe">["searchParams"] }) {
  await connection();
  const user = await requireAdminPage("/admin/pedidos");
  if (!user.can("GERENCIAR_PEDIDOS")) notFound();
  const { id } = await searchParams;
  if (typeof id !== "string" || id.length > 64) notFound();

  let order = await loadOrder(id);
  if (!order || (!user.can("VER_TODOS_PEDIDOS") && order.sellerId !== user.id)) notFound();
  if (order.status === "AGUARDANDO_PAGAMENTO") {
    await refreshOrderPayments(order.id);
    await releaseExpiredOrders(order.id, { refreshCache: false });
    order = (await loadOrder(id))!;
  }

  const settings = await getPublicStoreSettings();
  const status = ORDER_STATUS[order.status];
  const firstName = order.customerName.split(" ")[0] ?? order.customerName;
  const message = fillTemplate(
    settings.whatsappTemplates.vendedorParaCliente ?? "Olá, {nome}! Aqui é da Petit Laços sobre o seu pedido #{pedido}. Vamos combinar a entrega?",
    { nome: firstName, pedido: order.number },
  );
  const delivery = order.localDelivery;

  return (
    <div className="mx-auto max-w-5xl space-y-6 p-6 lg:p-10">
      <Link href="/admin/pedidos" className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
        <ArrowLeft className="size-4" aria-hidden /> Pedidos
      </Link>
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-4xl">Pedido #{order.number}</h1>
          <p className="text-sm text-muted-foreground">Feito em {dateTime(order.createdAt)}</p>
        </div>
        <span className={`rounded-full px-3 py-1 text-sm font-semibold ${status.className}`}>{status.label}</span>
      </header>

      <div className="grid gap-6 lg:grid-cols-[1fr_20rem]">
        <div className="space-y-6">
          <section className="rounded-2xl border bg-card p-5">
            <h2 className="font-heading text-2xl">O que fazer agora</h2>
            <div className="mt-3">
              <OrderActions orderId={order.id} status={order.status} />
            </div>
          </section>

          {delivery ? (
            <section className="flex items-start gap-3 rounded-2xl border border-primary/30 bg-primary/5 p-5">
              <CalendarClock className="mt-1 size-6 shrink-0 text-primary" aria-hidden />
              <div className="text-sm">
                <h2 className="font-heading text-2xl">{deliveryLabel(delivery.method)}</h2>
                {delivery.scheduledAt ? (
                  <p className="mt-1 text-base font-semibold">
                    {formatSchedule(delivery.scheduledAt)} <span className="text-sm font-normal text-muted-foreground">· pedido pela cliente, confirme no WhatsApp</span>
                  </p>
                ) : null}
                {delivery.method === "MOTOBOY" && delivery.location ? <p className="mt-1">Endereço: {delivery.location}</p> : null}
                {order.shippingCents > 0 ? <p className="mt-1 text-muted-foreground">Taxa de entrega paga: {formatBRL(order.shippingCents)}</p> : null}
              </div>
            </section>
          ) : null}

          <section className="rounded-2xl border bg-card p-5">
            <h2 className="font-heading text-2xl">Itens</h2>
            <ul className="mt-2 divide-y">
              {order.items.map((i) => (
                <li key={i.id} className="flex items-center gap-3 py-3 text-sm">
                  <span className="relative size-12 shrink-0 overflow-hidden rounded-lg bg-muted">
                    {/* eslint-disable-next-line @next/next/no-img-element -- miniatura */}
                    {i.imageUrl ? <img src={i.imageUrl} alt="" className="absolute inset-0 size-full object-cover" /> : null}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block font-semibold">{i.productName}</span>
                    <span className="block text-muted-foreground">
                      {i.variantName ? `${i.variantName} · ` : ""}
                      {i.quantity} × {formatBRL(i.unitPriceCents)}
                      {i.sku ? ` · ${i.sku}` : ""}
                    </span>
                  </span>
                  <span className="font-semibold tabular-nums">{formatBRL(i.totalCents)}</span>
                </li>
              ))}
            </ul>
            {order.discountCents > 0 ? (
              <div className="flex justify-between gap-3 border-t py-3 text-sm font-semibold text-primary">
                <span className="break-all">Cupom {order.couponCode}</span>
                <span className="shrink-0 tabular-nums">− {formatBRL(order.discountCents)}</span>
              </div>
            ) : null}
            {order.shippingCents > 0 ? (
              <div className="flex justify-between border-t pt-3 text-sm text-muted-foreground">
                <span>{deliveryLabel(delivery?.method)}</span>
                <span className="tabular-nums">{formatBRL(order.shippingCents)}</span>
              </div>
            ) : null}
            <div className="flex justify-between border-t pt-3 text-lg font-bold">
              <span>Total</span>
              <span className="tabular-nums">{formatBRL(order.totalCents)}</span>
            </div>
          </section>

          <section className="rounded-2xl border bg-card p-5">
            <h2 className="font-heading text-2xl">Pagamentos</h2>
            {order.payments.length === 0 ? (
              <p className="mt-2 text-sm text-muted-foreground">A cliente ainda não escolheu como pagar.</p>
            ) : (
              <ul className="mt-2 divide-y text-sm">
                {order.payments.map((p) => (
                  <li key={p.id} className="flex flex-wrap items-center justify-between gap-2 py-3">
                    <span>
                      <span className="font-semibold">{PAYMENT_METHOD[p.method]}</span>
                      {p.installments && p.installments > 1 ? ` em ${p.installments}x` : ""} · {formatBRL(p.amountCents)}
                      <span className="block text-xs text-muted-foreground">
                        {dateTime(p.createdAt)} · Mercado Pago nº {p.externalId}
                        {p.statusDetail ? ` · ${p.statusDetail}` : ""}
                      </span>
                    </span>
                    <span className="rounded-full bg-muted px-2.5 py-1 text-xs font-semibold">{PAYMENT_STATUS[p.status]}</span>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section className="rounded-2xl border bg-card p-5">
            <h2 className="font-heading text-2xl">Histórico</h2>
            <ol className="mt-2 space-y-3 text-sm">
              {order.statusHistory.map((h) => (
                <li key={h.id} className="border-l-2 border-primary/40 pl-3">
                  <span className="font-semibold">{ORDER_STATUS[h.toStatus].label}</span>
                  <span className="text-muted-foreground"> · {dateTime(h.createdAt)}{h.changedBy ? ` · ${h.changedBy.name}` : ""}</span>
                  {h.note ? <span className="block text-muted-foreground">{h.note}</span> : null}
                </li>
              ))}
            </ol>
          </section>
        </div>

        <aside className="h-fit space-y-4 rounded-2xl border bg-card p-5 text-sm">
          <h2 className="font-heading text-2xl">Cliente</h2>
          <dl className="space-y-2">
            <div>
              <dt className="text-muted-foreground">Nome</dt>
              <dd className="font-semibold">{order.customerName}</dd>
            </div>
            <div>
              <dt className="text-muted-foreground">WhatsApp</dt>
              <dd className="font-semibold">{formatBrPhone(order.customerWhatsapp)}</dd>
            </div>
            <div>
              <dt className="text-muted-foreground">E-mail</dt>
              <dd className="break-all">{order.customerEmail}</dd>
            </div>
            {user.can("VER_FINANCEIRO") && order.customerCpf ? (
              <div>
                <dt className="text-muted-foreground">CPF</dt>
                <dd>{maskCpf(order.customerCpf)}</dd>
              </div>
            ) : null}
            {order.localArea ? (
              <div>
                <dt className="text-muted-foreground">{delivery?.method === "MOTOBOY" ? "Endereço" : "Bairro/cidade"}</dt>
                <dd>{order.localArea}</dd>
              </div>
            ) : null}
            {order.notes ? (
              <div>
                <dt className="text-muted-foreground">Observações</dt>
                <dd className="whitespace-pre-wrap">{order.notes}</dd>
              </div>
            ) : null}
          </dl>
          <a
            href={whatsappLink(order.customerWhatsapp, message)}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex h-11 w-full items-center justify-center gap-2 rounded-full bg-[#25D366] font-semibold text-white transition hover:opacity-90"
          >
            <WhatsAppIcon className="size-5" /> Chamar no WhatsApp
          </a>
          {order.publicToken ? (
            <a href={`/pedido/${order.publicToken}`} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-xs text-muted-foreground underline-offset-4 hover:underline">
              <ExternalLink className="size-3" aria-hidden /> Ver a página do pedido como a cliente vê
            </a>
          ) : null}
        </aside>
      </div>
    </div>
  );
}

export default function PedidoDetalhePage({ searchParams }: PageProps<"/admin/pedidos/detalhe">) {
  return (
    <Suspense fallback={<div className="p-10 text-muted-foreground">Carregando pedido…</div>}>
      <OrderDetail searchParams={searchParams} />
    </Suspense>
  );
}
