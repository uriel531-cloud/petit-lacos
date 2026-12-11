/** Formas de entrega e agendamento da venda local (usado no navegador e no servidor). */

export const DELIVERY_METHODS = ["RETIRADA", "MOTOBOY"] as const;
export type DeliveryMethod = (typeof DELIVERY_METHODS)[number];

export const DELIVERY_LABEL: Record<DeliveryMethod, string> = {
  RETIRADA: "Retirada",
  MOTOBOY: "Entrega com motoboy",
};

/** Taxa cobrada no pedido. O valor do motoboy vem SEMPRE das configurações da loja no servidor. */
export function deliveryFeeCents(method: DeliveryMethod, motoboyFeeCents: number): number {
  return method === "MOTOBOY" ? Math.max(0, Math.trunc(motoboyFeeCents)) : 0;
}

/** Converte o método salvo no banco (LocalDelivery.method) para o texto exibido. */
export function deliveryLabel(method: string | null | undefined): string {
  if (method === "MOTOBOY") return DELIVERY_LABEL.MOTOBOY;
  if (method === "RETIRADA") return DELIVERY_LABEL.RETIRADA;
  return "A combinar";
}

// ── Agendamento ────────────────────────────────────────────────────────────

/** Horários oferecidos (de 30 em 30 minutos, das 9h às 19h). */
export const TIME_SLOTS: readonly string[] = Array.from({ length: 21 }, (_, i) => {
  const minutes = 9 * 60 + i * 30;
  return `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;
});

/** Antecedência mínima para separar o pedido e prazo máximo do agendamento. */
export const MIN_ADVANCE_MINUTES = 120;
export const MAX_ADVANCE_DAYS = 60;

const TZ = "America/Sao_Paulo";

/** "2026-12-13" + "10:30" no horário de Brasília → Date. Devolve null se inválido. */
export function parseSchedule(date: string, time: string): Date | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !TIME_SLOTS.includes(time)) return null;
  const d = new Date(`${date}T${time}:00-03:00`); // Brasília não tem horário de verão desde 2019
  return Number.isNaN(d.getTime()) ? null : d;
}

/** Confere se o horário está dentro da janela permitida (mínimo 2h, máximo 60 dias). */
export function scheduleProblem(when: Date, now = new Date()): string | null {
  if (when.getTime() < now.getTime() + MIN_ADVANCE_MINUTES * 60_000) {
    return `Escolha um horário com pelo menos ${MIN_ADVANCE_MINUTES / 60} horas de antecedência.`;
  }
  if (when.getTime() > now.getTime() + MAX_ADVANCE_DAYS * 24 * 60 * 60_000) return `Escolha uma data nos próximos ${MAX_ADVANCE_DAYS} dias.`;
  return null;
}

/** Data de hoje em Brasília no formato do <input type="date"> (YYYY-MM-DD). */
export function todayInBrazil(now = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
}

export function addDays(isoDate: string, days: number): string {
  const d = new Date(`${isoDate}T12:00:00-03:00`);
  d.setUTCDate(d.getUTCDate() + days);
  return todayInBrazil(d);
}

/** Ex.: "sábado, 13/12 às 10:30" */
export function formatSchedule(when: Date): string {
  const day = new Intl.DateTimeFormat("pt-BR", { timeZone: TZ, weekday: "long", day: "2-digit", month: "2-digit" }).format(when);
  const time = new Intl.DateTimeFormat("pt-BR", { timeZone: TZ, hour: "2-digit", minute: "2-digit" }).format(when);
  return `${day} às ${time}`;
}

/** Mensagem pronta para a cliente mandar no WhatsApp da loja depois do pagamento. */
export function scheduleMessage(args: {
  name: string;
  orderNumber: number;
  items: string;
  total: string;
  paid: boolean;
  method: string | null | undefined;
  scheduledAt: Date | null;
  address?: string | null;
}): string {
  const first = args.name.split(" ")[0] ?? args.name;
  const lines = [
    `Olá! Sou ${first} e fiz o pedido #${args.orderNumber} (${args.items}), total ${args.total}${args.paid ? ", já pago" : ""}.`,
  ];
  const what = args.method === "MOTOBOY" ? "a entrega com motoboy" : args.method === "RETIRADA" ? "a retirada" : "a entrega";
  if (args.scheduledAt) lines.push(`Quero agendar ${what} para ${formatSchedule(args.scheduledAt)}.`);
  else lines.push(`Quero combinar ${what}.`);
  if (args.method === "MOTOBOY" && args.address) lines.push(`Endereço: ${args.address}.`);
  lines.push("Pode confirmar?");
  return lines.join("\n");
}
