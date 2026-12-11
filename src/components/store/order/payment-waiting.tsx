"use client";

import { Check, Copy, CreditCard, Loader2, RefreshCw } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";

import { checkOrderAction, switchPaymentMethodAction } from "@/features/orders/actions";

/** Confere de tempos em tempos se o pagamento caiu (o aviso do Mercado Pago também atualiza o pedido). */
function useOrderPolling(token: string, intervalMs: number, untilIso: string | null) {
  const router = useRouter();
  const stopped = useRef(false);
  useEffect(() => {
    stopped.current = false;
    const until = untilIso ? new Date(untilIso).getTime() + 5 * 60_000 : Date.now() + 30 * 60_000;
    const timer = setInterval(async () => {
      if (stopped.current || document.visibilityState !== "visible") return;
      if (Date.now() > until) {
        clearInterval(timer);
        router.refresh();
        return;
      }
      const r = await checkOrderAction(token);
      if (r.ok && r.status !== "AGUARDANDO_PAGAMENTO") {
        stopped.current = true;
        clearInterval(timer);
        router.refresh();
      }
    }, intervalMs);
    return () => {
      stopped.current = true;
      clearInterval(timer);
    };
  }, [token, intervalMs, untilIso, router]);
}

export function CheckPaymentButton({ token, label = "Já paguei — conferir" }: { token: string; label?: string }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [message, setMessage] = useState<string | null>(null);
  return (
    <div className="space-y-2">
      <button
        type="button"
        className="btn-theme-secondary w-full"
        disabled={pending}
        onClick={() =>
          start(async () => {
            const r = await checkOrderAction(token);
            if (r.ok && r.status !== "AGUARDANDO_PAGAMENTO") router.refresh();
            else setMessage("Ainda não recebemos a confirmação. Pode levar alguns minutos — esta página atualiza sozinha.");
          })
        }
      >
        {pending ? <Loader2 className="size-4 animate-spin" aria-hidden /> : <RefreshCw className="size-4" aria-hidden />} {label}
      </button>
      {message ? <p className="text-center text-sm text-muted-foreground">{message}</p> : null}
    </div>
  );
}

/** Troca o Pix/boleto gerado por outra forma de pagamento (cancela o pendente no Mercado Pago). */
export function SwitchPaymentButton({ token, label = "Prefiro pagar com cartão" }: { token: string; label?: string }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  return (
    <div className="space-y-2">
      <button
        type="button"
        className="inline-flex w-full items-center justify-center gap-2 text-sm font-medium text-primary underline-offset-4 hover:underline disabled:opacity-60"
        disabled={pending}
        onClick={() =>
          start(async () => {
            setError(null);
            const r = await switchPaymentMethodAction(token);
            if (r.ok) router.refresh();
            else setError(r.error);
          })
        }
      >
        {pending ? <Loader2 className="size-4 animate-spin" aria-hidden /> : <CreditCard className="size-4" aria-hidden />} {label}
      </button>
      {error ? (
        <p role="alert" className="text-center text-sm text-destructive">
          {error}
        </p>
      ) : null}
    </div>
  );
}

export function PixBox({ token, qrCode, qrCodeBase64, expiresAt }: { token: string; qrCode: string; qrCodeBase64: string | null; expiresAt: string | null }) {
  const [copied, setCopied] = useState(false);
  useOrderPolling(token, 5000, expiresAt);

  return (
    <div className="space-y-4 rounded-[var(--radius)] border bg-card p-5 text-center sm:p-6">
      <h2 className="font-heading text-2xl">Pague com Pix</h2>
      <p className="text-sm text-muted-foreground">
        Abra o app do seu banco, escolha <strong>Pix → Ler QR Code</strong> ou <strong>Pix copia e cola</strong>.
        {expiresAt ? (
          <>
            {" "}
            O código vale até <strong>{new Date(expiresAt).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })}</strong>.
          </>
        ) : null}
      </p>
      {qrCodeBase64 ? (
        // eslint-disable-next-line @next/next/no-img-element -- QR Code gerado pelo Mercado Pago (imagem em base64)
        <img src={`data:image/png;base64,${qrCodeBase64}`} alt="QR Code do Pix" width={220} height={220} className="mx-auto rounded-lg border bg-white p-2" />
      ) : null}
      <div className="flex gap-2">
        <input readOnly value={qrCode} aria-label="Código Pix copia e cola" className="h-11 min-w-0 flex-1 rounded-lg border bg-muted px-3 font-mono text-xs" onFocus={(e) => e.target.select()} />
        <button
          type="button"
          className="btn-theme shrink-0"
          onClick={async () => {
            await navigator.clipboard.writeText(qrCode);
            setCopied(true);
            setTimeout(() => setCopied(false), 2500);
          }}
        >
          {copied ? <Check className="size-4" aria-hidden /> : <Copy className="size-4" aria-hidden />} {copied ? "Copiado!" : "Copiar"}
        </button>
      </div>
      <p className="flex items-center justify-center gap-2 text-sm text-muted-foreground" aria-live="polite">
        <Loader2 className="size-4 animate-spin" aria-hidden /> Aguardando o pagamento — esta página atualiza sozinha.
      </p>
      <CheckPaymentButton token={token} />
      <SwitchPaymentButton token={token} />
    </div>
  );
}

export function WaitingPoll({ token }: { token: string }) {
  useOrderPolling(token, 15000, null);
  return null;
}
