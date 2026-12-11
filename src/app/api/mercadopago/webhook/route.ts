import { applyMpPayment, releaseExpiredOrders } from "@/features/orders/service";
import { getMpPayment, verifyWebhookSignature } from "@/features/payments/mercadopago";
import { db } from "@/lib/db";
import { env } from "@/lib/env";

/**
 * Aviso automático do Mercado Pago ("webhook") quando um pagamento muda.
 *
 * Segurança em duas camadas:
 *  1) com MERCADOPAGO_WEBHOOK_SECRET configurado, avisos sem a assinatura x-signature correta são recusados;
 *  2) o conteúdo do aviso NUNCA é usado como verdade: o pagamento é consultado direto na API do
 *     Mercado Pago com o nosso Access Token, e só é aplicado se for deste pedido, em reais e no valor certo.
 */
export async function POST(request: Request) {
  const url = new URL(request.url);
  let body: { type?: string; action?: string; data?: { id?: string | number } } = {};
  try {
    body = await request.json();
  } catch {
    // alguns avisos antigos chegam só com parâmetros na URL
  }

  const type = body.type ?? url.searchParams.get("type") ?? url.searchParams.get("topic");
  const dataId = String(url.searchParams.get("data.id") ?? body.data?.id ?? url.searchParams.get("id") ?? "");
  if (!dataId || !/^[A-Za-z0-9_-]{1,64}$/.test(dataId)) return new Response(null, { status: 200 });

  const requestId = request.headers.get("x-request-id");
  if (env.MERCADOPAGO_WEBHOOK_SECRET) {
    const valid = verifyWebhookSignature({ signature: request.headers.get("x-signature"), requestId, dataId, secret: env.MERCADOPAGO_WEBHOOK_SECRET });
    if (!valid) return new Response("assinatura inválida", { status: 401 });
  }

  if (type !== "payment") return new Response(null, { status: 200 });

  // Registro do aviso (o mesmo aviso pode chegar mais de uma vez)
  const externalId = `payment:${dataId}:${requestId ?? Date.now()}`;
  const event = await db.webhookEvent.upsert({
    where: { provider_externalId: { provider: "mercadopago", externalId } },
    create: { provider: "mercadopago", externalId, type: `${type}${body.action ? `:${body.action}` : ""}`, payload: { type, action: body.action ?? null, id: dataId } },
    update: {},
  });
  if (event.processedAt) return new Response(null, { status: 200 });

  try {
    const payment = await getMpPayment(dataId);
    await applyMpPayment(payment);
    await releaseExpiredOrders();
    await db.webhookEvent.update({ where: { id: event.id }, data: { processedAt: new Date(), error: null } });
    return new Response(null, { status: 200 });
  } catch (error) {
    const status = (error as { status?: number })?.status;
    if (status === 404) {
      // Pagamento que não existe nesta conta: ignora (não é nosso)
      await db.webhookEvent.update({ where: { id: event.id }, data: { processedAt: new Date(), error: "pagamento não encontrado nesta conta" } });
      return new Response(null, { status: 200 });
    }
    console.error("[webhook] falha ao processar aviso do Mercado Pago", error);
    await db.webhookEvent.update({ where: { id: event.id }, data: { error: String(error instanceof Error ? error.message : error).slice(0, 500) } });
    // Erro de nossa parte: devolve 500 para o Mercado Pago tentar de novo mais tarde
    return new Response(null, { status: 500 });
  }
}
