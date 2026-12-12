/** Reduz a foto no navegador (WebP) para o envio ser rápido e caber no limite. */
export async function shrinkImage(file: File, maxSize: number): Promise<Blob> {
  try {
    const bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
    const scale = Math.min(1, maxSize / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(bitmap.width * scale);
    canvas.height = Math.round(bitmap.height * scale);
    const ctx = canvas.getContext("2d");
    ctx?.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    bitmap.close();
    const encode = (type: string) => new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, type, 0.86));
    let blob = await encode("image/webp");
    // O Safari não gera WebP e devolve um PNG enorme no lugar: nesse caso usa JPEG
    if (blob && blob.type !== "image/webp") {
      if (ctx) {
        // JPEG não tem transparência: põe fundo branco para não ficar preto
        ctx.globalCompositeOperation = "destination-over";
        ctx.fillStyle = "#fff";
        ctx.fillRect(0, 0, canvas.width, canvas.height);
      }
      blob = await encode("image/jpeg");
    }
    if (blob && blob.size > 0) return blob;
  } catch {
    // formato que o navegador não abre (ex.: HEIC fora do iPhone): envia o original
  }
  return file;
}
