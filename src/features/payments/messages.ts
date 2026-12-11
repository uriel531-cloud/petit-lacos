/** Mensagens do pagamento para a tela (podem ser usadas no navegador). */

/** Mensagem curta e amigável para cartões recusados (status_detail do Mercado Pago). */
export function rejectionMessage(detail?: string | null): string {
  switch (detail) {
    case "cc_rejected_insufficient_amount":
      return "O cartão não tem limite suficiente. Tente outro cartão ou o boleto.";
    case "cc_rejected_bad_filled_security_code":
      return "O código de segurança (CVV) não confere. Confira e tente de novo.";
    case "cc_rejected_bad_filled_date":
      return "A data de validade não confere. Confira e tente de novo.";
    case "cc_rejected_bad_filled_card_number":
    case "cc_rejected_bad_filled_other":
      return "Algum dado do cartão está incorreto. Confira e tente de novo.";
    case "cc_rejected_call_for_authorize":
      return "O banco pediu para autorizar esta compra. Ligue para o banco do cartão e tente de novo.";
    case "cc_rejected_card_disabled":
      return "Este cartão está bloqueado. Ligue para o banco ou use outro cartão.";
    case "cc_rejected_duplicated_payment":
      return "Esse pagamento já foi feito com este cartão. Se precisar pagar de novo, use outro cartão.";
    case "cc_rejected_high_risk":
    case "cc_rejected_blacklist":
      return "O pagamento não foi aprovado por segurança. Tente outro cartão ou o boleto.";
    case "cc_rejected_max_attempts":
      return "Muitas tentativas com este cartão. Use outro cartão ou tente mais tarde.";
    default:
      return "O pagamento não foi aprovado. Tente de novo ou use outro meio de pagamento.";
  }
}
