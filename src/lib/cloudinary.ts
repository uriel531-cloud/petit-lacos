import { createHash } from "node:crypto";

/** Credenciais do Cloudinary (só no servidor). Nulo se faltar alguma das três variáveis. */
export function cloudinaryConfig() {
  const cloudName = process.env.CLOUDINARY_CLOUD_NAME?.trim();
  const apiKey = process.env.CLOUDINARY_API_KEY?.trim();
  const apiSecret = process.env.CLOUDINARY_API_SECRET?.trim();
  return cloudName && apiKey && apiSecret ? { cloudName, apiKey, apiSecret } : null;
}

type CloudinaryConfig = NonNullable<ReturnType<typeof cloudinaryConfig>>;

/** Assinatura da API: parâmetros em ordem alfabética + segredo, em SHA-1. */
export function signCloudinary(params: Record<string, string>, apiSecret: string): string {
  const toSign = Object.keys(params)
    .sort()
    .map((key) => `${key}=${params[key]}`)
    .join("&");
  return createHash("sha1").update(toSign + apiSecret).digest("hex");
}

async function callCloudinary(config: CloudinaryConfig, action: "upload" | "destroy", params: Record<string, string>, file?: Blob) {
  const signed = { ...params, timestamp: String(Math.floor(Date.now() / 1000)) };
  const body = new FormData();
  for (const [key, value] of Object.entries(signed)) body.set(key, value);
  body.set("api_key", config.apiKey);
  body.set("signature", signCloudinary(signed, config.apiSecret));
  if (file) body.set("file", file, "foto.webp");

  const res = await fetch(`https://api.cloudinary.com/v1_1/${config.cloudName}/image/${action}`, {
    method: "POST",
    body,
    signal: AbortSignal.timeout(30_000),
  });
  const json = (await res.json().catch(() => null)) as { secure_url?: string; error?: { message?: string } } | null;
  if (!res.ok) throw new Error(`Cloudinary ${action} (${res.status}): ${json?.error?.message ?? "sem detalhes"}`);
  return json;
}

export async function uploadToCloudinary(config: CloudinaryConfig, publicId: string, data: Buffer): Promise<string> {
  const json = await callCloudinary(config, "upload", { public_id: publicId }, new Blob([new Uint8Array(data)], { type: "image/webp" }));
  if (!json?.secure_url) throw new Error("Cloudinary upload: resposta sem endereço da imagem");
  return json.secure_url;
}

/** Extrai o public_id de um endereço desta conta; nulo se a imagem for de outro lugar. */
export function cloudinaryPublicId(url: string, cloudName: string): string | null {
  const prefix = `https://res.cloudinary.com/${cloudName}/image/upload/`;
  if (!url.startsWith(prefix)) return null;
  const id = url.slice(prefix.length).replace(/^v\d+\//, "").replace(/\.[a-z0-9]+$/i, "");
  // Só apaga o que o painel enviou
  return id.startsWith("petit-lacos/") ? id : null;
}

export async function deleteFromCloudinary(config: CloudinaryConfig, publicId: string): Promise<void> {
  await callCloudinary(config, "destroy", { public_id: publicId, invalidate: "true" });
}
