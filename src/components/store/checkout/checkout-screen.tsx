"use client";

import { AlertCircle, Bike, CalendarClock, Loader2, Lock, ShoppingBag, Store, Tag } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState, useTransition } from "react";

import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { applyCouponAction, createOrderAction, quoteCartAction } from "@/features/orders/actions";
import {
  addDays,
  DELIVERY_LABEL,
  formatSchedule,
  MAX_ADVANCE_DAYS,
  parseSchedule,
  scheduleProblem,
  TIME_SLOTS,
  todayInBrazil,
  type DeliveryMethod,
} from "@/features/orders/delivery";
import type { QuotedLine } from "@/features/orders/service";
import { formatBrPhone, formatCpf } from "@/lib/br";
import { formatBRL } from "@/lib/money";

import { useCart } from "../cart/cart-context";
import { SmartImage } from "../smart-image";
import { useHref, useStore } from "../store-context";

type Quote = { lines: QuotedLine[]; subtotalCents: number };

export function CheckoutScreen() {
  const { items, clear, update, remove } = useCart();
  const { settings } = useStore();
  const href = useHref();
  const router = useRouter();
  const [quote, setQuote] = useState<Quote | null>(null);
  const [quoteError, setQuoteError] = useState<string | null>(null);
  const [error, setError] = useState<{ message: string; field?: string } | null>(null);
  const [pending, start] = useTransition();
  const [coupon, setCoupon] = useState<{ code: string; discountCents: number } | null>(null);
  const [couponInput, setCouponInput] = useState("");
  const [couponError, setCouponError] = useState<string | null>(null);
  const [checkingCoupon, startCoupon] = useTransition();
  const [form, setForm] = useState({
    name: "",
    email: "",
    whatsapp: "",
    cpf: "",
    deliveryMethod: "" as DeliveryMethod | "",
    scheduleDate: "",
    scheduleTime: "",
    localArea: "",
    notes: "",
    website: "",
  });
  // A data de hoje só é calculada no navegador (a página pré-montada não pode depender do relógio)
  const [today, setToday] = useState("");
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- depende do relógio do navegador
    setToday(todayInBrazil());
  }, []);

  const cartKey = useMemo(() => items.map((i) => `${i.variantId}:${i.quantity}`).join("|"), [items]);

  // Preços e estoque sempre vêm do servidor (o que está salvo no navegador pode estar velho)
  useEffect(() => {
    if (items.length === 0) return;
    let cancelled = false;
    quoteCartAction(items.map((i) => ({ variantId: i.variantId, quantity: i.quantity }))).then((r) => {
      if (cancelled) return;
      if (r.ok) {
        setQuote({ lines: r.lines, subtotalCents: r.subtotalCents });
        setQuoteError(null);
      } else setQuoteError(r.error);
    });
    if (coupon) checkCoupon(coupon.code, () => cancelled);
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- recalcula quando itens/quantidades mudam
  }, [cartKey]);

  const problems = quote?.lines.filter((l) => !l.ok) ?? [];
  const canSubmit = Boolean(quote) && problems.length === 0 && !pending && !checkingCoupon;
  const discountCents = coupon?.discountCents ?? 0;
  const feeCents = form.deliveryMethod === "MOTOBOY" ? settings.motoboyFeeCents : 0;
  // Só horários com a antecedência mínima (no dia de hoje, some os que já passaram)
  const slots = form.scheduleDate ? TIME_SLOTS.filter((t) => { const w = parseSchedule(form.scheduleDate, t); return w && !scheduleProblem(w); }) : [];
  const chosen = form.scheduleDate && form.scheduleTime ? parseSchedule(form.scheduleDate, form.scheduleTime) : null;

  function set<K extends keyof typeof form>(key: K, value: (typeof form)[K]) {
    setForm((f) => ({ ...f, [key]: value, ...(key === "scheduleDate" ? { scheduleTime: "" } : {}) }));
    if (error?.field === key) setError(null);
  }

  /** O servidor confere o cupom e devolve o desconto para a sacola atual. */
  function checkCoupon(code: string, isStale = () => false) {
    setCouponError(null);
    startCoupon(async () => {
      const r = await applyCouponAction({ code, items: items.map((i) => ({ variantId: i.variantId, quantity: i.quantity })) });
      if (isStale()) return;
      if (r.ok) {
        setCoupon({ code: r.code, discountCents: r.discountCents });
        setCouponInput("");
      } else {
        setCoupon(null);
        setCouponInput(code);
        setCouponError(r.error);
      }
    });
  }

  function removeCoupon() {
    setCoupon(null);
    setCouponError(null);
    setError(null);
  }

  function submit(event: React.FormEvent) {
    event.preventDefault();
    setError(null);
    start(async () => {
      const result = await createOrderAction({
        ...form,
        deliveryMethod: form.deliveryMethod || undefined,
        localArea: form.deliveryMethod === "MOTOBOY" ? form.localArea || undefined : undefined,
        notes: form.notes || undefined,
        website: form.website || undefined,
        couponCode: coupon?.code,
        items: items.map((i) => ({ variantId: i.variantId, quantity: i.quantity })),
      });
      if (!result.ok) {
        setError({ message: result.error, field: result.field });
        return;
      }
      clear();
      router.push(href(`/pedido/${result.token}`));
    });
  }

  if (!settings.onlinePayment) {
    return (
      <div className="mx-auto grid max-w-md place-items-center gap-4 px-4 py-24 text-center">
        <h1 className="text-3xl">Pagamento pelo site em breve</h1>
        <p className="text-muted-foreground">Por enquanto, envie seu pedido pela sacola usando o WhatsApp.</p>
        <Link href={href("/produtos")} className="btn-theme">
          Voltar para a loja
        </Link>
      </div>
    );
  }

  if (items.length === 0) {
    return (
      <div className="mx-auto grid max-w-md place-items-center gap-4 px-4 py-24 text-center">
        <ShoppingBag className="size-10 text-muted-foreground" aria-hidden />
        <h1 className="text-3xl">Sua sacola está vazia</h1>
        <Link href={href("/produtos")} className="btn-theme">
          Ver os laços
        </Link>
      </div>
    );
  }

  const fieldError = (name: string) => (error?.field === name ? error.message : null);

  return (
    <div className="mx-auto max-w-6xl px-4 py-10 sm:px-6 md:py-14 lg:px-8">
      <h1 className="text-4xl md:text-5xl">Finalizar compra</h1>
      <p className="mt-2 text-muted-foreground">Preencha seus dados. Na próxima tela você escolhe como pagar.</p>

      <div className="mt-8 grid gap-8 lg:grid-cols-[1fr_24rem]">
        <form onSubmit={submit} className="order-2 space-y-5 lg:order-1" noValidate>
          <fieldset className="space-y-4 rounded-[var(--radius)] border bg-card p-5 sm:p-6" disabled={pending}>
            <legend className="px-1 font-heading text-2xl">Seus dados</legend>
            <Field id="name" label="Nome completo" error={fieldError("name")}>
              <Input id="name" autoComplete="name" required value={form.name} onChange={(e) => set("name", e.target.value)} className="h-11" />
            </Field>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field id="email" label="E-mail" error={fieldError("email")}>
                <Input id="email" type="email" autoComplete="email" required value={form.email} onChange={(e) => set("email", e.target.value)} className="h-11" />
              </Field>
              <Field id="whatsapp" label="WhatsApp (com DDD)" error={fieldError("whatsapp")}>
                <Input
                  id="whatsapp"
                  type="tel"
                  inputMode="tel"
                  autoComplete="tel-national"
                  placeholder="(35) 99999-9999"
                  required
                  value={form.whatsapp}
                  onChange={(e) => set("whatsapp", e.target.value)}
                  onBlur={(e) => set("whatsapp", formatBrPhone(e.target.value))}
                  className="h-11"
                />
              </Field>
            </div>
            <Field id="cpf" label="CPF" hint="O Mercado Pago pede o CPF para emitir o pagamento." error={fieldError("cpf")}>
              <Input id="cpf" inputMode="numeric" placeholder="000.000.000-00" required value={form.cpf} onChange={(e) => set("cpf", formatCpf(e.target.value))} className="h-11" />
            </Field>
            <Field id="notes" label="Observações (opcional)" error={fieldError("notes")}>
              <Textarea id="notes" rows={3} maxLength={500} value={form.notes} onChange={(e) => set("notes", e.target.value)} />
            </Field>
            {/* Campo-isca contra robôs: escondido para pessoas */}
            <div aria-hidden className="absolute -left-[9999px] h-0 overflow-hidden">
              <label htmlFor="website">Não preencha</label>
              <input id="website" tabIndex={-1} autoComplete="off" value={form.website} onChange={(e) => set("website", e.target.value)} />
            </div>
          </fieldset>

          <fieldset className="space-y-4 rounded-[var(--radius)] border bg-card p-5 sm:p-6" disabled={pending}>
            <legend className="px-1 font-heading text-2xl">Como você quer receber?</legend>
            <div role="radiogroup" aria-label="Forma de entrega" className="grid gap-3 sm:grid-cols-2">
              {(
                [
                  { value: "RETIRADA", icon: Store, price: "Grátis", text: "Você retira com a gente no dia e horário escolhidos." },
                  { value: "MOTOBOY", icon: Bike, price: formatBRL(settings.motoboyFeeCents), text: "Levamos até você. A taxa é paga junto com o pedido." },
                ] as const
              ).map((o) => {
                const selected = form.deliveryMethod === o.value;
                const Icon = o.icon;
                return (
                  <button
                    key={o.value}
                    type="button"
                    role="radio"
                    aria-checked={selected}
                    onClick={() => set("deliveryMethod", o.value)}
                    className={`flex gap-3 rounded-[calc(var(--radius)*0.8)] border-2 p-4 text-left transition ${selected ? "border-primary bg-primary/5" : "border-border hover:border-primary/40"}`}
                  >
                    <Icon className={`mt-0.5 size-5 shrink-0 ${selected ? "text-primary" : "text-muted-foreground"}`} aria-hidden />
                    <span className="min-w-0">
                      <span className="flex flex-wrap items-baseline gap-x-2 font-semibold">
                        {DELIVERY_LABEL[o.value]} <span className="text-sm font-bold text-primary">{o.price}</span>
                      </span>
                      <span className="block text-sm text-muted-foreground">{o.text}</span>
                    </span>
                  </button>
                );
              })}
            </div>
            {fieldError("deliveryMethod") ? <p className="text-sm text-destructive" role="alert">{fieldError("deliveryMethod")}</p> : null}

            {form.deliveryMethod ? (
              <>
                <div className="grid gap-4 sm:grid-cols-2">
                  <Field id="scheduleDate" label={form.deliveryMethod === "MOTOBOY" ? "Dia da entrega" : "Dia da retirada"} error={fieldError("scheduleDate")}>
                    <Input
                      id="scheduleDate"
                      type="date"
                      required
                      min={today || undefined}
                      max={today ? addDays(today, MAX_ADVANCE_DAYS) : undefined}
                      value={form.scheduleDate}
                      onChange={(e) => set("scheduleDate", e.target.value)}
                      className="h-11"
                    />
                  </Field>
                  <Field id="scheduleTime" label="Horário" error={fieldError("scheduleTime")}>
                    <select
                      id="scheduleTime"
                      required
                      disabled={!form.scheduleDate || slots.length === 0}
                      value={form.scheduleTime}
                      onChange={(e) => set("scheduleTime", e.target.value)}
                      className="h-11 w-full rounded-md border bg-background px-3 text-sm disabled:opacity-60"
                    >
                      <option value="">{!form.scheduleDate ? "Escolha o dia primeiro" : slots.length === 0 ? "Sem horários neste dia" : "Escolha o horário"}</option>
                      {slots.map((t) => (
                        <option key={t} value={t}>
                          {t}
                        </option>
                      ))}
                    </select>
                  </Field>
                </div>
                {form.deliveryMethod === "MOTOBOY" ? (
                  <Field id="localArea" label="Endereço para entrega" hint="Rua, número, bairro e cidade (e um ponto de referência, se ajudar)." error={fieldError("localArea")}>
                    <Input id="localArea" autoComplete="street-address" required maxLength={200} value={form.localArea} onChange={(e) => set("localArea", e.target.value)} className="h-11" />
                  </Field>
                ) : null}
                <p className="flex items-start gap-2 rounded-lg bg-muted/60 p-3 text-sm text-muted-foreground">
                  <CalendarClock className="mt-0.5 size-4 shrink-0" aria-hidden />
                  Depois do pagamento, um botão manda o agendamento direto para o nosso WhatsApp para a gente confirmar.
                </p>
              </>
            ) : null}
          </fieldset>

          {error && !error.field ? (
            <p role="alert" className="flex items-start gap-2 rounded-lg bg-destructive/10 px-3 py-2.5 text-sm text-destructive">
              <AlertCircle className="mt-0.5 size-4 shrink-0" aria-hidden /> {error.message}
            </p>
          ) : null}

          <button type="submit" className="btn-theme w-full" disabled={!canSubmit}>
            {pending ? (
              <>
                <Loader2 className="size-4 animate-spin" aria-hidden /> Criando seu pedido…
              </>
            ) : (
              <>
                <Lock className="size-4" aria-hidden /> Continuar para o pagamento
              </>
            )}
          </button>
          <p className="text-center text-xs text-muted-foreground">Pagamento seguro pelo Mercado Pago · Pix, cartão em até {settings.maxInstallmentsNoInterest}x sem juros ou boleto</p>
        </form>

        <aside className="order-1 h-fit rounded-[var(--radius)] border bg-card p-5 sm:p-6 lg:order-2 lg:sticky lg:top-24" aria-label="Resumo do pedido">
          <h2 className="font-heading text-2xl">Resumo</h2>
          {quoteError ? <p className="mt-3 text-sm text-destructive">{quoteError}</p> : null}
          {!quote ? (
            <p className="mt-4 flex items-center gap-2 text-sm text-muted-foreground">
              <Loader2 className="size-4 animate-spin" aria-hidden /> Conferindo preços e estoque…
            </p>
          ) : (
            <>
              <ul className="mt-4 divide-y">
                {quote.lines.map((l) => (
                  <li key={l.variantId} className="flex gap-3 py-3">
                    <span className="relative size-16 shrink-0 overflow-hidden rounded-lg bg-muted">
                      {l.imageUrl ? <SmartImage src={l.imageUrl} alt="" fill sizes="64px" className="object-cover" /> : null}
                    </span>
                    <span className="min-w-0 flex-1 text-sm">
                      <span className="block font-semibold">{l.name}</span>
                      {l.variantName ? <span className="block text-muted-foreground">{l.variantName}</span> : null}
                      <span className="block text-muted-foreground">
                        {l.quantity} × {formatBRL(l.unitPriceCents)}
                      </span>
                      {l.problem ? (
                        <span className="mt-1 block text-destructive">
                          {l.problem}{" "}
                          {l.available > 0 ? (
                            <button type="button" className="underline" onClick={() => update(l.variantId, l.available)}>
                              Ajustar para {l.available}
                            </button>
                          ) : (
                            <button type="button" className="underline" onClick={() => remove(l.variantId)}>
                              Tirar da sacola
                            </button>
                          )}
                        </span>
                      ) : null}
                    </span>
                    <span className="text-sm font-semibold tabular-nums">{formatBRL(l.unitPriceCents * l.quantity)}</span>
                  </li>
                ))}
              </ul>
              <div className="mt-2 border-t py-4 text-sm">
                {coupon ? (
                  <div className="flex items-center gap-2 rounded-lg bg-primary/10 px-3 py-2.5">
                    <Tag className="size-4 shrink-0 text-primary" aria-hidden />
                    <span className="min-w-0 flex-1 break-all">
                      Cupom <strong>{coupon.code}</strong> aplicado
                    </span>
                    {checkingCoupon ? <Loader2 className="size-4 animate-spin" aria-label="Conferindo o cupom" /> : null}
                    <button type="button" className="shrink-0 underline underline-offset-4" onClick={removeCoupon} disabled={pending || checkingCoupon}>
                      Remover
                    </button>
                  </div>
                ) : (
                  <form
                    noValidate
                    onSubmit={(e) => {
                      e.preventDefault();
                      if (couponInput.trim()) checkCoupon(couponInput);
                      else setCouponError("Digite o código do cupom.");
                    }}
                  >
                    <Field id="coupon" label="Cupom de desconto" error={couponError}>
                      <div className="flex gap-2">
                        <Input
                          id="coupon"
                          value={couponInput}
                          onChange={(e) => {
                            setCouponInput(e.target.value.toUpperCase());
                            setCouponError(null);
                          }}
                          maxLength={40}
                          autoComplete="off"
                          autoCapitalize="characters"
                          spellCheck={false}
                          placeholder="Digite o código"
                          className="h-11"
                          disabled={pending}
                          aria-invalid={couponError ? true : undefined}
                        />
                        <button
                          type="submit"
                          className="inline-flex h-11 shrink-0 items-center justify-center gap-2 rounded-md border border-primary px-4 font-semibold text-primary transition hover:bg-primary/10 disabled:opacity-60"
                          disabled={pending || checkingCoupon}
                        >
                          {checkingCoupon ? <Loader2 className="size-4 animate-spin" aria-hidden /> : null}
                          Aplicar
                        </button>
                      </div>
                    </Field>
                  </form>
                )}
              </div>
              <div className="space-y-1 border-t pt-4 text-sm">
                <div className="flex justify-between">
                  <span>Subtotal</span>
                  <span className="tabular-nums">{formatBRL(quote.subtotalCents)}</span>
                </div>
                {discountCents > 0 ? (
                  <div className="flex justify-between font-semibold text-primary">
                    <span>Desconto do cupom</span>
                    <span className="tabular-nums">− {formatBRL(discountCents)}</span>
                  </div>
                ) : null}
                <div className="flex justify-between text-muted-foreground">
                  <span>{form.deliveryMethod ? DELIVERY_LABEL[form.deliveryMethod] : "Entrega"}</span>
                  <span className="tabular-nums">{!form.deliveryMethod ? "escolha ao lado" : feeCents > 0 ? formatBRL(feeCents) : "grátis"}</span>
                </div>
                {chosen ? <p className="text-right text-xs text-muted-foreground">{formatSchedule(chosen)}</p> : null}
                <div className="flex items-baseline justify-between pt-2 text-base">
                  <span className="font-semibold">Total</span>
                  <span className="text-xl font-bold tabular-nums">{formatBRL(quote.subtotalCents - discountCents + feeCents)}</span>
                </div>
              </div>
            </>
          )}
        </aside>
      </div>
    </div>
  );
}

function Field({ id, label, hint, error, children }: { id: string; label: string; hint?: string; error?: string | null; children: React.ReactNode }) {
  return (
    <div className="grid gap-1.5">
      <Label htmlFor={id}>{label}</Label>
      {children}
      {error ? (
        <p className="text-sm text-destructive" role="alert">
          {error}
        </p>
      ) : hint ? (
        <p className="text-xs text-muted-foreground">{hint}</p>
      ) : null}
    </div>
  );
}
