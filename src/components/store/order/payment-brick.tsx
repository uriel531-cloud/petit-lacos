"use client";

import { initMercadoPago, Payment } from "@mercadopago/sdk-react";
import { AlertCircle, CheckCircle2, Loader2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";

import { payOrderAction } from "@/features/orders/actions";
import { rejectionMessage } from "@/features/payments/messages";

type Props = {
  token: string;
  publicKey: string;
  /** Valor exibido no formulário; o valor COBRADO é sempre o do pedido salvo no servidor. */
  amount: number;
  maxInstallments: number;
  payer: {
    email: string;
    firstName: string;
    lastName: string;
    cpf: string | null;
  };
};

type State =
  | { kind: "initializing" }
  | { kind: "ready" }
  | { kind: "processing" }
  | { kind: "success" }
  | { kind: "error"; message: string };

/** Payment Brick do Mercado Pago: cartão, Pix e boleto, sem a cliente sair do site. */
export function PaymentBrick({
  token,
  publicKey,
  amount,
  maxInstallments,
  payer,
}: Props) {
  const router = useRouter();
  const [state, setState] = useState<State>({ kind: "initializing" });
  const [attempt, setAttempt] = useState(0);

  const [sdkReady, setSdkReady] = useState(false);

  useEffect(() => {
    // Script antifraude do Mercado Pago: gera o Device ID (window.MP_DEVICE_SESSION_ID) enviado junto com o pagamento
    if (!document.querySelector("script[data-mp-security]")) {
      const script = document.createElement("script");
      script.src = "https://www.mercadopago.com/v2/security.js";
      script.setAttribute("view", "checkout");
      script.dataset.mpSecurity = "";
      script.async = true;
      document.body.appendChild(script);
    }
    initMercadoPago(publicKey, { locale: "pt-BR" });
    // eslint-disable-next-line react-hooks/set-state-in-effect -- o SDK só pode iniciar no navegador
    setSdkReady(true);
  }, [publicKey]);

  return (
    <div data-mp-bricks-page="payment" className="space-y-4">
      {state.kind === "initializing" ? (
        <p
          className="flex items-center gap-2 rounded-lg bg-muted px-4 py-3 text-sm text-muted-foreground"
          aria-live="polite"
        >
          <Loader2 className="size-4 animate-spin" aria-hidden /> Carregando as
          formas de pagamento…
        </p>
      ) : null}
      {state.kind === "processing" ? (
        <p
          className="flex items-center gap-2 rounded-lg bg-muted px-4 py-3 text-sm"
          aria-live="polite"
        >
          <Loader2 className="size-4 animate-spin" aria-hidden /> Processando o
          pagamento… não feche esta página.
        </p>
      ) : null}
      {state.kind === "success" ? (
        <p
          className="flex items-center gap-2 rounded-lg bg-primary/10 px-4 py-3 text-sm font-semibold text-primary"
          aria-live="polite"
        >
          <CheckCircle2 className="size-4" aria-hidden /> Pagamento aprovado!
          Atualizando seu pedido…
        </p>
      ) : null}
      {state.kind === "error" ? (
        <div
          role="alert"
          className="flex items-start gap-2 rounded-lg bg-destructive/10 px-4 py-3 text-sm text-destructive"
        >
          <AlertCircle className="mt-0.5 size-4 shrink-0" aria-hidden />
          <span>
            {state.message}{" "}
            <button
              type="button"
              className="font-semibold underline"
              onClick={() => setState({ kind: "ready" })}
            >
              Tente novamente
            </button>
          </span>
        </div>
      ) : null}

      <div className={state.kind === "success" ? "hidden" : undefined}>
        {sdkReady ? (
          <Payment
            key={attempt}
            initialization={{
              amount,
              payer: {
                email: payer.email,
                firstName: payer.firstName,
                lastName: payer.lastName,
              entityType: "individual",
                ...(payer.cpf
                  ? { identification: { type: "CPF", number: payer.cpf } }
                  : {}),
              },
            }}
            customization={{
              paymentMethods: {
                creditCard: "all",
                ticket: "all",
                bankTransfer: "all",
                maxInstallments,
              },
              visual: { style: { theme: "default" } },
            }}
            locale="pt-BR"
            onReady={() =>
              setState((s) =>
                s.kind === "initializing" ? { kind: "ready" } : s,
              )
            }
            onError={(error) => {
              console.error(
                "[pagamento] erro no formulário do Mercado Pago",
                error,
              );
              if (state.kind === "initializing")
                setState({
                  kind: "error",
                  message:
                    "Não conseguimos carregar as formas de pagamento. Recarregue a página.",
                });
            }}
            onSubmit={async (param) => {
              setState({ kind: "processing" });
              const deviceId = (window as { MP_DEVICE_SESSION_ID?: string }).MP_DEVICE_SESSION_ID;
              const result = await payOrderAction(token, param, deviceId);
              if (!result.ok) {
                setState({ kind: "error", message: result.error });
                setAttempt((n) => n + 1);
                return;
              }
              const paymentId = result.paymentId;
              if (result.status === "approved") {
                setState({ kind: "success" });
                router.refresh();
                return;
              }
              if (result.status === "rejected") {
                setState({
                  kind: "error",
                  message: rejectionMessage(result.statusDetail),
                });
                setAttempt((n) => n + 1);
                return;
              }
              // Pix/boleto gerados ou cartão em análise: a página do pedido mostra o próximo passo
              console.info("[pagamento] criado", {
                paymentId,
                status: result.status,
              });
              router.refresh();
            }}
          />
        ) : null}
      </div>
    </div>
  );
}
