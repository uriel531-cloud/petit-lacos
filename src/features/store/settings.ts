import "server-only";

import { cacheLife, cacheTag } from "next/cache";

import { isMercadoPagoConfigured } from "@/features/payments/mercadopago";
import { db } from "@/lib/db";

export const SETTINGS_TAG = "store-settings";

/** Número usado enquanto a tela de Configurações não salva um no banco. */
export const DEFAULT_WHATSAPP = "5535997568372"; // (35) 99756-8372

/** Número antigo da loja, guardado como reserva (não aparece no site). */
export const WHATSAPP_RESERVA = "5535997813556"; // (35) 99781-3556

/** Só o que a vitrine precisa saber (dados seguros para ir ao navegador). */
export type PublicStoreSettings = {
  storeName: string;
  whatsappMain: string | null;
  whatsappTemplates: Record<string, string>;
  nationwideShippingEnabled: boolean;
  pixDiscountPercent: number;
  maxInstallmentsNoInterest: number;
  servedAreas: string[];
  instagramUrl: string | null;
  /** Taxa da entrega por motoboy, em centavos (retirada é grátis). */
  motoboyFeeCents: number;
  /** Pagamento pelo site ligado (só quando as chaves do Mercado Pago estão configuradas). */
  onlinePayment: boolean;
};

export async function getPublicStoreSettings(): Promise<PublicStoreSettings> {
  "use cache";
  cacheTag(SETTINGS_TAG);
  cacheLife("hours");

  const s = await db.storeSettings.findUnique({ where: { id: "default" } });
  const templates = (s?.whatsappTemplates ?? {}) as Record<string, unknown>;
  return {
    storeName: s?.storeName ?? "Petit Laços",
    whatsappMain: s?.whatsappMain || DEFAULT_WHATSAPP,
    whatsappTemplates: Object.fromEntries(
      Object.entries(templates).filter((e): e is [string, string] => typeof e[1] === "string"),
    ),
    nationwideShippingEnabled: s?.nationwideShippingEnabled ?? false,
    pixDiscountPercent: s?.pixDiscountPercent ?? 0,
    maxInstallmentsNoInterest: s?.maxInstallmentsNoInterest ?? 3,
    servedAreas: s?.servedAreas ?? [],
    instagramUrl: s?.instagramUrl ?? null,
    motoboyFeeCents: s?.motoboyFeeCents ?? 1500,
    onlinePayment: isMercadoPagoConfigured(),
  };
}
