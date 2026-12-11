/** Erro com mensagem pensada para quem usa o painel (pode ser mostrada na tela). */
export class UserFacingError extends Error {
  override name = "UserFacingError";
}

/** Mensagem segura para a tela: detalhes técnicos ficam só no log do servidor. */
export function publicErrorMessage(error: unknown, fallback = "Algo deu errado. Tente de novo."): string {
  if (error instanceof UserFacingError) return error.message;
  console.error("[painel]", error);
  return fallback;
}
