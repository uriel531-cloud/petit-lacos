import "server-only";

import { cloudinaryConfig, cloudinaryPublicId, deleteFromCloudinary, uploadToCloudinary } from "@/lib/cloudinary";
import { UserFacingError } from "@/lib/errors";

import { randomBytes } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";

/**
 * Guarda uma imagem já processada (WebP) e devolve o endereço público.
 *
 * - Cloudinary: quando as três variáveis CLOUDINARY_* existem (tem prioridade).
 * - Vercel Blob: quando BLOB_READ_WRITE_TOKEN existe.
 * - No computador: salva em /public/uploads/<pasta>.
 */
export async function storeImage(folder: string, data: Buffer): Promise<string> {
  const id = `${Date.now()}-${randomBytes(4).toString("hex")}`;
  const name = `${id}.webp`;

  const cloudinary = cloudinaryConfig();
  if (cloudinary) return uploadToCloudinary(cloudinary, `petit-lacos/${folder}/${id}`, data);

  if (process.env.BLOB_READ_WRITE_TOKEN) {
    const { put } = await import("@vercel/blob");
    const blob = await put(`${folder}/${name}`, data, {
      access: "public",
      contentType: "image/webp",
      addRandomSuffix: false,
      cacheControlMaxAge: 60 * 60 * 24 * 365,
    });
    return blob.url;
  }

  if (process.env.VERCEL) {
    throw new UserFacingError("O envio de fotos ainda não está configurado no site publicado. Avise a equipe.");
  }

  const dir = path.join(process.cwd(), "public", "uploads", folder);
  await mkdir(dir, { recursive: true });
  await writeFile(path.join(dir, name), data);
  return `/uploads/${folder}/${name}`;
}

/** Apaga uma imagem enviada (Cloudinary ou Blob; falhas são ignoradas). */
export async function deleteStoredImage(url: string): Promise<void> {
  const cloudinary = cloudinaryConfig();
  const publicId = cloudinary && cloudinaryPublicId(url, cloudinary.cloudName);
  if (cloudinary && publicId) {
    try {
      await deleteFromCloudinary(cloudinary, publicId);
    } catch (error) {
      console.error("[storage] falha ao apagar imagem", error);
    }
    return;
  }

  if (!process.env.BLOB_READ_WRITE_TOKEN || !url.includes(".blob.vercel-storage.com/")) return;
  try {
    const { del } = await import("@vercel/blob");
    await del(url);
  } catch (error) {
    console.error("[storage] falha ao apagar imagem", error);
  }
}
