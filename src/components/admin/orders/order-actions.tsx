"use client";

import { Loader2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { toast } from "sonner";

import { cancelOrderAction, setOrderStatusAction } from "@/features/orders/admin-actions";
import type { OrderStatus } from "@/generated/prisma/enums";

type Action = { label: string; status?: "ENTREGA_COMBINADA" | "ENTREGUE" | "PAGO" | "REEMBOLSADO"; cancel?: true; tone: "primary" | "secondary" | "danger"; confirm?: string };

const ACTIONS: Partial<Record<OrderStatus, Action[]>> = {
  AGUARDANDO_PAGAMENTO: [{ label: "Cancelar pedido (devolve ao estoque)", cancel: true, tone: "danger", confirm: "Cancelar este pedido? Os produtos voltam para o estoque." }],
  PAGO: [
    { label: "Entrega combinada", status: "ENTREGA_COMBINADA", tone: "primary" },
    { label: "Já foi entregue", status: "ENTREGUE", tone: "secondary" },
    { label: "Marcar como reembolsado", status: "REEMBOLSADO", tone: "danger", confirm: "Marcar como reembolsado? O estorno do valor precisa ser feito no Mercado Pago." },
  ],
  AGUARDANDO_COMBINAR_ENTREGA: [
    { label: "Entrega combinada", status: "ENTREGA_COMBINADA", tone: "primary" },
    { label: "Já foi entregue", status: "ENTREGUE", tone: "secondary" },
  ],
  ENTREGA_COMBINADA: [
    { label: "Marcar como entregue", status: "ENTREGUE", tone: "primary" },
    { label: "Voltar para “combinar entrega”", status: "PAGO", tone: "secondary" },
    { label: "Marcar como reembolsado", status: "REEMBOLSADO", tone: "danger", confirm: "Marcar como reembolsado? O estorno do valor precisa ser feito no Mercado Pago." },
  ],
  ENTREGUE: [{ label: "Marcar como reembolsado", status: "REEMBOLSADO", tone: "danger", confirm: "Marcar como reembolsado? O estorno do valor precisa ser feito no Mercado Pago." }],
};

const TONE = {
  primary: "bg-primary text-primary-foreground hover:opacity-90",
  secondary: "border bg-card hover:bg-muted",
  danger: "border border-destructive/40 text-destructive hover:bg-destructive/10",
};

export function OrderActions({ orderId, status }: { orderId: string; status: OrderStatus }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [running, setRunning] = useState<string | null>(null);
  const [confirming, setConfirming] = useState<Action | null>(null);
  const [note, setNote] = useState("");
  const actions = ACTIONS[status] ?? [];
  if (actions.length === 0) return <p className="text-sm text-muted-foreground">Nenhuma ação disponível para este pedido.</p>;

  function run(action: Action) {
    setRunning(action.label);
    start(async () => {
      const result = action.cancel
        ? await cancelOrderAction({ orderId, note: note || undefined })
        : await setOrderStatusAction({ orderId, status: action.status, note: note || undefined });
      setRunning(null);
      setConfirming(null);
      if (result.ok) {
        toast.success(result.message);
        setNote("");
        router.refresh();
      } else toast.error(result.error);
    });
  }

  return (
    <div className="space-y-3">
      <label className="grid gap-1.5 text-sm">
        <span className="font-semibold">Observação (opcional)</span>
        <input
          value={note}
          onChange={(e) => setNote(e.target.value)}
          maxLength={300}
          placeholder="Ex.: retirada sábado às 10h"
          className="h-10 rounded-lg border bg-background px-3"
        />
      </label>
      {confirming ? (
        <div className="space-y-3 rounded-xl border border-destructive/30 bg-destructive/5 p-4 text-sm">
          <p>{confirming.confirm}</p>
          <div className="flex flex-wrap gap-2">
            <button type="button" disabled={pending} onClick={() => run(confirming)} className={`inline-flex h-10 items-center gap-2 rounded-full px-4 font-semibold ${TONE.danger}`}>
              {pending ? <Loader2 className="size-4 animate-spin" aria-hidden /> : null} Sim, confirmar
            </button>
            <button type="button" disabled={pending} onClick={() => setConfirming(null)} className={`inline-flex h-10 items-center rounded-full px-4 font-semibold ${TONE.secondary}`}>
              Voltar
            </button>
          </div>
        </div>
      ) : (
        <div className="flex flex-wrap gap-2">
          {actions.map((a) => (
            <button
              key={a.label}
              type="button"
              disabled={pending}
              onClick={() => (a.confirm ? setConfirming(a) : run(a))}
              className={`inline-flex h-10 items-center gap-2 rounded-full px-4 text-sm font-semibold transition disabled:opacity-60 ${TONE[a.tone]}`}
            >
              {running === a.label ? <Loader2 className="size-4 animate-spin" aria-hidden /> : null} {a.label}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
