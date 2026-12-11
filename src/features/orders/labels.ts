/** Nomes e cores dos status (podem ser usados no navegador e no servidor). */
import type { OrderStatus, PaymentMethod, PaymentStatus } from "@/generated/prisma/enums";

export const ORDER_STATUS: Record<OrderStatus, { label: string; customer: string; className: string }> = {
  AGUARDANDO_PAGAMENTO: { label: "Aguardando pagamento", customer: "Aguardando pagamento", className: "bg-highlight text-foreground" },
  PAGO: { label: "Pago · combinar entrega", customer: "Pagamento aprovado", className: "bg-primary text-primary-foreground" },
  AGUARDANDO_COMBINAR_ENTREGA: { label: "Pago · combinar entrega", customer: "Pagamento aprovado", className: "bg-primary text-primary-foreground" },
  ENTREGA_COMBINADA: { label: "Entrega combinada", customer: "Entrega combinada", className: "bg-secondary text-secondary-foreground" },
  EM_SEPARACAO: { label: "Em separação", customer: "Em separação", className: "bg-secondary text-secondary-foreground" },
  ENVIADO: { label: "Enviado", customer: "Enviado", className: "bg-secondary text-secondary-foreground" },
  ENTREGUE: { label: "Entregue", customer: "Entregue", className: "bg-muted text-foreground" },
  CANCELADO: { label: "Cancelado", customer: "Cancelado", className: "bg-muted text-muted-foreground" },
  REEMBOLSADO: { label: "Reembolsado", customer: "Reembolsado", className: "bg-muted text-muted-foreground" },
};

export const PAYMENT_METHOD: Record<PaymentMethod, string> = {
  PIX: "Pix",
  CARTAO_CREDITO: "Cartão de crédito",
  BOLETO: "Boleto",
};

export const PAYMENT_STATUS: Record<PaymentStatus, string> = {
  PENDENTE: "Aguardando pagamento",
  EM_ANALISE: "Em análise",
  APROVADO: "Aprovado",
  RECUSADO: "Recusado",
  CANCELADO: "Cancelado",
  EXPIRADO: "Expirado",
  REEMBOLSADO: "Reembolsado",
  PARCIALMENTE_REEMBOLSADO: "Reembolsado em parte",
};

/** Pedido já pago (qualquer etapa depois do pagamento). */
export const PAID_STATUSES: OrderStatus[] = ["PAGO", "AGUARDANDO_COMBINAR_ENTREGA", "ENTREGA_COMBINADA", "EM_SEPARACAO", "ENVIADO", "ENTREGUE"];
