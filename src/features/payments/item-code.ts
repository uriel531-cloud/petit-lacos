import { createHash } from "node:crypto";

/** Limite do Mercado Pago para `items[].external_code`. */
export const MP_ITEM_CODE_MAX = 30;

/**
 * Código do item enviado ao Mercado Pago, sempre com no máximo 30 caracteres.
 * Só afeta o código interno do pagamento: nome, SKU e endereço do produto na loja continuam iguais.
 * Códigos curtos vão como estão; os longos viram "começo-do-código-" + 8 caracteres de hash,
 * o que mantém códigos diferentes distintos mesmo depois de resumidos.
 */
export function mpItemCode(code: string): string {
  const clean = code.trim();
  if (clean.length <= MP_ITEM_CODE_MAX) return clean;
  const hash = createHash("sha256").update(clean).digest("hex").slice(0, 8);
  const head = clean.slice(0, MP_ITEM_CODE_MAX - hash.length - 1).replace(/-+$/, "");
  return `${head}-${hash}`;
}
