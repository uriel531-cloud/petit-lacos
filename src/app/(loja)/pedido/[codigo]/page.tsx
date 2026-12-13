import { CalendarClock, CheckCircle2, Clock, ExternalLink, PackageX, ShieldCheck } from "lucide-react";
import type { Metadata } from "next";
import { connection } from "next/server";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";

import { WhatsAppIcon } from "@/components/store/layout/whatsapp-button";
import { PaymentBrick } from "@/components/store/order/payment-brick";
import { CheckPaymentButton, PixBox, SwitchPaymentButton, WaitingPoll } from "@/components/store/order/payment-waiting";
import { SmartImage } from "@/components/store/smart-image";
import { deliveryLabel, formatSchedule, scheduleMessage } from "@/features/orders/delivery";
import { ORDER_STATUS, PAID_STATUSES, PAYMENT_METHOD } from "@/features/orders/labels";
import { refreshOrderPayments, releaseExpiredOrders } from "@/features/orders/service";
import { mercadoPagoPublicKey } from "@/features/payments/mercadopago";
import { rejectionMessage } from "@/features/payments/messages";
import { getPublicStoreSettings } from "@/features/store/settings";
import { whatsappLink } from "@/features/whatsapp/links";
import { db } from "@/lib/db";
import { formatBRL } from "@/lib/money";

export const metadata: Metadata = { title: "Seu pedido", robots: { index: false, follow: false } };

const TOKEN = /^[A-Za-z0-9_-]{20,64}$/;

// Cache Components exige ao menos um parâmetro conhecido; os pedidos de verdade abrem na hora
export function generateStaticParams() {
  return [{ codigo: "exemplo" }];
}

async function loadOrder(token: string) {
  return db.order.findUnique({
    where: { publicToken: token },
    include: { items: true, localDelivery: true, payments: { orderBy: { createdAt: "desc" } }, reservations: { where: { releasedAt: null } } },
  });
}

async function OrderPage({ params }: { params: PageProps<"/pedido/[codigo]">["params"] }) {
  await connection(); // sempre na hora: confere prazo da reserva e pagamento
  const { codigo } = await params;
  if (!TOKEN.test(codigo)) notFound();

  let order = await loadOrder(codigo);
  if (!order) notFound();
  if (order.status === "AGUARDANDO_PAGAMENTO") {
    // Confere pagamentos pendentes e o prazo da reserva antes de mostrar
    await refreshOrderPayments(order.id);
    await releaseExpiredOrders(order.id, { refreshCache: false });
    order = (await loadOrder(codigo))!;
  }

  const settings = await getPublicStoreSettings();
  const status = ORDER_STATUS[order.status];
  const paid = PAID_STATUSES.includes(order.status);
  const latest = order.payments[0];
  const paidWith = order.payments.find((p) => p.status === "APROVADO" && p.amountCents === order.totalCents);
  const now = new Date();
  const pendingPix = latest?.method === "PIX" && latest.status === "PENDENTE" && latest.pixQrCode && (!latest.pixExpiresAt || latest.pixExpiresAt > now) ? latest : null;
  const pendingBoleto = latest?.method === "BOLETO" && latest.status === "PENDENTE" && latest.boletoUrl ? latest : null;
  const inAnalysis = latest?.status === "EM_ANALISE" ? latest : null;
  const lastRejected = latest && (latest.status === "RECUSADO" || latest.status === "CANCELADO" || latest.status === "EXPIRADO") ? latest : null;
  const publicKey = mercadoPagoPublicKey();
  const reservedUntil = order.reservations.length ? new Date(Math.min(...order.reservations.map((r) => r.expiresAt.getTime()))) : null;

  const itemsText = order.items.map((i) => `${i.quantity}x ${i.productName}${i.variantName ? ` (${i.variantName})` : ""}`).join(", ");
  const delivery = order.localDelivery;
  // Mensagem com o agendamento escolhido no checkout, pronta para mandar no WhatsApp da loja
  const whatsappMessage = scheduleMessage({
    name: order.customerName,
    orderNumber: order.number,
    items: itemsText,
    total: formatBRL(order.totalCents),
    paid,
    method: delivery?.method,
    scheduledAt: delivery?.scheduledAt ?? null,
    address: delivery?.location,
  });
  const scheduleBox = delivery ? (
    <div className="flex items-start gap-3 rounded-lg bg-muted/60 p-4 text-left text-sm">
      <CalendarClock className="mt-0.5 size-5 shrink-0 text-primary" aria-hidden />
      <span>
        <span className="block font-semibold">{deliveryLabel(delivery.method)}</span>
        {delivery.scheduledAt ? <span className="block">{formatSchedule(delivery.scheduledAt)} (a confirmar)</span> : null}
        {delivery.method === "MOTOBOY" && delivery.location ? <span className="block text-muted-foreground">{delivery.location}</span> : null}
      </span>
    </div>
  ) : null;
  const [firstName, ...rest] = order.customerName.split(" ");

  return (
    <div className="mx-auto max-w-5xl px-4 py-10 sm:px-6 md:py-14 lg:px-8">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-sm text-muted-foreground">Olá, {firstName}!</p>
          <h1 className="text-4xl md:text-5xl">Pedido #{order.number}</h1>
        </div>
        <span className={`rounded-full px-3 py-1 text-sm font-semibold ${status.className}`}>{status.customer}</span>
      </header>

      <div className="mt-8 grid gap-8 lg:grid-cols-[1fr_22rem]">
        <section className="space-y-5" aria-label="Pagamento">
          {paid ? (
            <div className="space-y-4 rounded-[var(--radius)] border bg-card p-6 text-center">
              <CheckCircle2 className="mx-auto size-12 text-primary" aria-hidden />
              <h2 className="font-heading text-3xl">Pagamento aprovado!</h2>
              <p className="text-muted-foreground">
                Obrigada pela compra 💙 Agora mande o seu agendamento para a gente confirmar pelo WhatsApp — a mensagem já vai pronta.
              </p>
              {scheduleBox}
              {settings.whatsappMain ? (
                <a href={whatsappLink(settings.whatsappMain, whatsappMessage)} target="_blank" rel="noopener noreferrer" className="btn-theme w-full">
                  <WhatsAppIcon className="size-5" /> {delivery?.scheduledAt ? "Enviar agendamento no WhatsApp" : "Combinar entrega no WhatsApp"}
                </a>
              ) : null}
              <p className="text-xs text-muted-foreground">Guarde este link: é por ele que você acompanha o pedido.</p>
            </div>
          ) : order.status === "CANCELADO" || order.status === "REEMBOLSADO" ? (
            <div className="space-y-4 rounded-[var(--radius)] border bg-card p-6 text-center">
              <PackageX className="mx-auto size-12 text-muted-foreground" aria-hidden />
              <h2 className="font-heading text-3xl">{order.status === "REEMBOLSADO" ? "Pedido reembolsado" : "Pedido cancelado"}</h2>
              <p className="text-muted-foreground">
                {order.status === "REEMBOLSADO"
                  ? "O valor foi estornado pelo Mercado Pago."
                  : "O pagamento não foi concluído no prazo e os produtos voltaram para a loja. Se ainda quiser, é só fazer um novo pedido."}
              </p>
              <Link href="/produtos" className="btn-theme">
                Voltar para a loja
              </Link>
            </div>
          ) : pendingPix ? (
            <PixBox token={codigo} qrCode={pendingPix.pixQrCode!} qrCodeBase64={pendingPix.pixQrCodeBase64} expiresAt={pendingPix.pixExpiresAt?.toISOString() ?? null} />
          ) : pendingBoleto ? (
            <div className="space-y-4 rounded-[var(--radius)] border bg-card p-6 text-center">
              <h2 className="font-heading text-2xl">Boleto gerado</h2>
              <p className="text-sm text-muted-foreground">
                Pague até o vencimento. A confirmação do banco leva até 3 dias úteis — quando cair, esta página mostra “Pagamento aprovado”.
              </p>
              <a href={pendingBoleto.boletoUrl!} target="_blank" rel="noopener noreferrer" className="btn-theme w-full">
                <ExternalLink className="size-4" aria-hidden /> Abrir o boleto
              </a>
              <CheckPaymentButton token={codigo} />
              <SwitchPaymentButton token={codigo} />
            </div>
          ) : inAnalysis ? (
            <div className="space-y-4 rounded-[var(--radius)] border bg-card p-6 text-center">
              <Clock className="mx-auto size-10 text-primary" aria-hidden />
              <h2 className="font-heading text-2xl">Pagamento em análise</h2>
              <p className="text-sm text-muted-foreground">O Mercado Pago está conferindo o pagamento. Costuma levar poucos minutos — esta página atualiza sozinha.</p>
              <WaitingPoll token={codigo} />
              <CheckPaymentButton token={codigo} label="Conferir agora" />
            </div>
          ) : !publicKey ? (
            <p role="alert" className="rounded-lg bg-destructive/10 px-4 py-3 text-sm text-destructive">
              O pagamento online está em manutenção. Fale com a gente pelo WhatsApp para concluir seu pedido.
            </p>
          ) : (
            <div className="space-y-4">
              <div className="rounded-[var(--radius)] border bg-card p-5">
                <p className="text-sm text-muted-foreground">Total a pagar</p>
                <p className="text-3xl font-bold tabular-nums">{formatBRL(order.totalCents)}</p>
                <p className="mt-1 text-sm text-muted-foreground">
                  Pix, boleto ou cartão em até {settings.maxInstallmentsNoInterest}x sem juros.
                  {reservedUntil ? ` Seus produtos ficam reservados até ${reservedUntil.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit", timeZone: "America/Sao_Paulo" })}.` : ""}
                </p>
              </div>
              {lastRejected ? (
                <p
                  role={lastRejected.status === "CANCELADO" ? "status" : "alert"}
                  className={
                    lastRejected.status === "CANCELADO"
                      ? "rounded-lg bg-muted px-4 py-3 text-sm text-muted-foreground"
                      : "rounded-lg bg-destructive/10 px-4 py-3 text-sm text-destructive"
                  }
                >
                  {lastRejected.status === "RECUSADO"
                    ? rejectionMessage(lastRejected.statusDetail)
                    : lastRejected.status === "CANCELADO"
                      ? "Pronto! Escolha abaixo como prefere pagar."
                      : "O pagamento anterior expirou. Escolha uma forma de pagamento abaixo."}
                </p>
              ) : null}
              <PaymentBrick
                token={codigo}
                publicKey={publicKey}
                amount={order.totalCents / 100}
                maxInstallments={Math.max(1, settings.maxInstallmentsNoInterest)}
                payer={{ email: order.customerEmail, firstName: firstName ?? "", lastName: rest.join(" "), cpf: order.customerCpf }}
              />
              <p className="flex items-center justify-center gap-1.5 text-xs text-muted-foreground">
                <ShieldCheck className="size-4" aria-hidden /> Pagamento processado pelo Mercado Pago. A loja não vê nem guarda os dados do seu cartão.
              </p>
            </div>
          )}
        </section>

        <aside className="h-fit rounded-[var(--radius)] border bg-card p-5" aria-label="Itens do pedido">
          <h2 className="font-heading text-2xl">Itens</h2>
          <ul className="mt-3 divide-y">
            {order.items.map((i) => (
              <li key={i.id} className="flex gap-3 py-3 text-sm">
                <span className="relative size-14 shrink-0 overflow-hidden rounded-lg bg-muted">
                  {i.imageUrl ? <SmartImage src={i.imageUrl} alt="" fill sizes="56px" className="object-cover" /> : null}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block font-semibold">{i.productName}</span>
                  {i.variantName ? <span className="block text-muted-foreground">{i.variantName}</span> : null}
                  <span className="block text-muted-foreground">
                    {i.quantity} × {formatBRL(i.unitPriceCents)}
                  </span>
                </span>
                <span className="font-semibold tabular-nums">{formatBRL(i.totalCents)}</span>
              </li>
            ))}
          </ul>
          {order.shippingCents > 0 || order.discountCents > 0 || delivery ? (
            <div className="space-y-1 border-t pt-3 text-sm">
              <div className="flex justify-between">
                <span>Subtotal</span>
                <span className="tabular-nums">{formatBRL(order.subtotalCents)}</span>
              </div>
              {order.discountCents > 0 ? (
                <div className="flex justify-between gap-3 font-semibold text-primary">
                  <span className="break-all">Cupom {order.couponCode}</span>
                  <span className="shrink-0 tabular-nums">− {formatBRL(order.discountCents)}</span>
                </div>
              ) : null}
              <div className="flex justify-between text-muted-foreground">
                <span>{deliveryLabel(delivery?.method)}</span>
                <span className="tabular-nums">{order.shippingCents > 0 ? formatBRL(order.shippingCents) : "grátis"}</span>
              </div>
              {delivery?.scheduledAt && !paid ? <p className="text-right text-xs text-muted-foreground">{formatSchedule(delivery.scheduledAt)}</p> : null}
            </div>
          ) : null}
          <div className="mt-2 flex items-baseline justify-between border-t pt-3">
            <span className="font-semibold">Total</span>
            <span className="text-xl font-bold tabular-nums">{formatBRL(order.totalCents)}</span>
          </div>
          {paidWith ? (
            <p className="mt-3 text-xs text-muted-foreground">
              Pago com {PAYMENT_METHOD[paidWith.method]}
              {paidWith.installments && paidWith.installments > 1 ? ` em ${paidWith.installments}x` : ""}.
            </p>
          ) : null}
        </aside>
      </div>
    </div>
  );
}

export default function PedidoPage({ params }: PageProps<"/pedido/[codigo]">) {
  return (
    <Suspense fallback={<div className="mx-auto max-w-5xl px-4 py-20 text-muted-foreground">Carregando seu pedido…</div>}>
      <OrderPage params={params} />
    </Suspense>
  );
}
