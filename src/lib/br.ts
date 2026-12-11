/** Utilidades de dados brasileiros (CPF e telefone). Funcionam no servidor e no navegador. */

export function onlyDigits(value: string): string {
  return value.replace(/\D/g, "");
}

/** Confere os dígitos verificadores do CPF (rejeita 000.000.000-00, 111… etc.). */
export function isValidCpf(value: string): boolean {
  const cpf = onlyDigits(value);
  if (cpf.length !== 11 || /^(\d)\1{10}$/.test(cpf)) return false;
  const digit = (len: number) => {
    let sum = 0;
    for (let i = 0; i < len; i++) sum += Number(cpf[i]) * (len + 1 - i);
    const rest = (sum * 10) % 11;
    return rest === 10 ? 0 : rest;
  };
  return digit(9) === Number(cpf[9]) && digit(10) === Number(cpf[10]);
}

export function formatCpf(value: string): string {
  const d = onlyDigits(value).slice(0, 11);
  return d.replace(/(\d{3})(\d)/, "$1.$2").replace(/(\d{3})(\d)/, "$1.$2").replace(/(\d{3})(\d{1,2})$/, "$1-$2");
}

/** CPF parcialmente escondido para telas do painel: ***.456.789-** */
export function maskCpf(value: string): string {
  const d = onlyDigits(value);
  return d.length === 11 ? `***.${d.slice(3, 6)}.${d.slice(6, 9)}-**` : "—";
}

/**
 * Celular/telefone brasileiro com DDD → só dígitos com 55 na frente (formato do wa.me).
 * Aceita "(35) 99781-3556", "35997813556", "+55 35 99781-3556". Devolve null se inválido.
 */
export function normalizeBrPhone(value: string): string | null {
  let d = onlyDigits(value);
  if (d.length >= 12 && d.startsWith("55")) d = d.slice(2);
  if (d.length !== 10 && d.length !== 11) return null;
  if (d.startsWith("0")) return null;
  return `55${d}`;
}

export function formatBrPhone(value: string): string {
  let d = onlyDigits(value);
  if (d.length >= 12 && d.startsWith("55")) d = d.slice(2);
  if (d.length === 11) return `(${d.slice(0, 2)}) ${d.slice(2, 7)}-${d.slice(7)}`;
  if (d.length === 10) return `(${d.slice(0, 2)}) ${d.slice(2, 6)}-${d.slice(6)}`;
  return value;
}
