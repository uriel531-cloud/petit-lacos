"use client";

import { Loader2, Trash2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { deleteCoupon, saveCoupon } from "@/features/coupons/actions";
import { MAX_PERCENT, normalizeCouponCode } from "@/features/coupons/rules";
import { parseBRLToCents } from "@/lib/money";

export type CouponFormData = {
  id?: string;
  code: string;
  description: string;
  type: "PERCENTUAL" | "VALOR_FIXO";
  /** Porcentagem ("10") ou reais ("5,00"), conforme o tipo */
  value: string;
  minSubtotal: string;
  maxUses: string;
  perCustomerLimit: string;
  firstPurchaseOnly: boolean;
  startsOn: string;
  endsOn: string;
  active: boolean;
};

const selectClass =
  "h-10 w-full rounded-lg border border-input bg-transparent px-3 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 dark:bg-input/30";

const toNumber = (text: string) => (text.trim() ? Number(text.replace("%", "").trim()) : null);

export function CouponForm({ initial }: { initial: CouponFormData }) {
  const router = useRouter();
  const [form, setForm] = useState(initial);
  const [saving, startSaving] = useTransition();
  const [deleting, startDeleting] = useTransition();
  const percent = form.type === "PERCENTUAL";

  function set<K extends keyof CouponFormData>(key: K, value: CouponFormData[K]) {
    setForm((f) => ({ ...f, [key]: value }));
  }

  function onSubmit(event: React.FormEvent) {
    event.preventDefault();
    const value = percent ? toNumber(form.value) : parseBRLToCents(form.value);
    if (!value) {
      toast.error(percent ? "Informe a porcentagem, ex.: 10" : "Informe um valor válido, ex.: 5,00");
      return;
    }
    const minSubtotalCents = form.minSubtotal.trim() ? parseBRLToCents(form.minSubtotal) : null;
    if (form.minSubtotal.trim() && !minSubtotalCents) {
      toast.error("O valor da compra mínima não é válido. Ex.: 50,00");
      return;
    }
    startSaving(async () => {
      const res = await saveCoupon({
        id: form.id,
        code: form.code,
        description: form.description,
        type: form.type,
        value,
        minSubtotalCents,
        maxUses: toNumber(form.maxUses),
        perCustomerLimit: toNumber(form.perCustomerLimit),
        firstPurchaseOnly: form.firstPurchaseOnly,
        startsOn: form.startsOn || null,
        endsOn: form.endsOn || null,
        active: form.active,
      });
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      toast.success(form.id ? "Cupom salvo." : "Cupom criado.");
      router.push("/admin/cupons");
      router.refresh();
    });
  }

  function onDelete() {
    if (!form.id) return;
    if (!window.confirm(`Excluir o cupom ${initial.code}? Isso não pode ser desfeito.`)) return;
    startDeleting(async () => {
      const res = await deleteCoupon(form.id!);
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      toast.success("Cupom excluído.");
      router.replace("/admin/cupons");
      router.refresh();
    });
  }

  const busy = saving || deleting;

  return (
    <form onSubmit={onSubmit} className="space-y-6">
      <section className="space-y-4 rounded-2xl border bg-card p-5">
        <div className="grid gap-1.5">
          <Label htmlFor="code">Código</Label>
          <Input
            id="code"
            value={form.code}
            onChange={(e) => set("code", normalizeCouponCode(e.target.value))}
            required
            maxLength={30}
            autoComplete="off"
            placeholder="NATAL10"
            className="font-semibold tracking-wide placeholder:font-normal"
          />
          <p className="text-xs text-muted-foreground">É o que a cliente digita na hora de finalizar a compra.</p>
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="grid content-start gap-1.5">
            <Label htmlFor="type">Tipo de desconto</Label>
            <select
              id="type"
              className={selectClass}
              value={form.type}
              onChange={(e) => setForm((f) => ({ ...f, type: e.target.value as CouponFormData["type"], value: "" }))}
            >
              <option value="PERCENTUAL">Porcentagem (%)</option>
              <option value="VALOR_FIXO">Valor fixo (R$)</option>
            </select>
          </div>
          <div className="grid content-start gap-1.5">
            <Label htmlFor="value">{percent ? "Desconto (%)" : "Desconto (R$)"}</Label>
            <Input
              id="value"
              inputMode={percent ? "numeric" : "decimal"}
              value={form.value}
              onChange={(e) => set("value", e.target.value)}
              required
              placeholder={percent ? "10" : "5,00"}
              className="h-10"
            />
            {percent ? <p className="text-xs text-muted-foreground">De 1 a {MAX_PERCENT}%.</p> : null}
          </div>
        </div>
        <p className="text-sm text-muted-foreground">O desconto vale só para os produtos. A taxa do motoboy não muda.</p>
        <div className="grid gap-1.5">
          <Label htmlFor="description">Anotação (só aparece no painel)</Label>
          <Input id="description" value={form.description} onChange={(e) => set("description", e.target.value)} maxLength={200} placeholder="Ex.: campanha de Natal no Instagram" />
        </div>
      </section>

      <section className="space-y-4 rounded-2xl border bg-card p-5">
        <div>
          <h2 className="text-lg font-bold">Regras</h2>
          <p className="text-sm text-muted-foreground">Deixe em branco o que não quiser limitar.</p>
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="grid gap-1.5">
            <Label htmlFor="startsOn">Primeiro dia</Label>
            <Input id="startsOn" type="date" value={form.startsOn} onChange={(e) => set("startsOn", e.target.value)} />
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="endsOn">Último dia</Label>
            <Input id="endsOn" type="date" min={form.startsOn || undefined} value={form.endsOn} onChange={(e) => set("endsOn", e.target.value)} />
          </div>
        </div>
        <div className="grid gap-4 sm:grid-cols-3">
          <div className="grid gap-1.5">
            <Label htmlFor="minSubtotal">Compra mínima (R$)</Label>
            <Input id="minSubtotal" inputMode="decimal" value={form.minSubtotal} onChange={(e) => set("minSubtotal", e.target.value)} placeholder="sem mínimo" />
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="maxUses">Total de usos</Label>
            <Input id="maxUses" type="number" min={1} step={1} value={form.maxUses} onChange={(e) => set("maxUses", e.target.value)} placeholder="sem limite" />
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="perCustomerLimit">Usos por cliente</Label>
            <Input
              id="perCustomerLimit"
              type="number"
              min={1}
              step={1}
              value={form.firstPurchaseOnly ? "1" : form.perCustomerLimit}
              onChange={(e) => set("perCustomerLimit", e.target.value)}
              disabled={form.firstPurchaseOnly}
              placeholder="sem limite"
            />
          </div>
        </div>
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" className="size-4 accent-primary" checked={form.firstPurchaseOnly} onChange={(e) => set("firstPurchaseOnly", e.target.checked)} />
          Só na primeira compra (confere pelo CPF e pelo e-mail)
        </label>
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" className="size-4 accent-primary" checked={form.active} onChange={(e) => set("active", e.target.checked)} />
          Cupom ligado
        </label>
      </section>

      <div className="flex flex-wrap items-center gap-3">
        <Button type="submit" size="lg" className="h-11 rounded-full px-6 text-base" disabled={busy}>
          {saving ? <Loader2 className="animate-spin" /> : null}
          {saving ? "Salvando…" : form.id ? "Salvar alterações" : "Criar cupom"}
        </Button>
        {form.id ? (
          <Button type="button" variant="destructive" className="ml-auto" onClick={onDelete} disabled={busy}>
            {deleting ? <Loader2 className="animate-spin" /> : <Trash2 />}
            Excluir cupom
          </Button>
        ) : null}
      </div>
    </form>
  );
}
