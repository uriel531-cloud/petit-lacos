import type { NextConfig } from "next";

// O banco local do `prisma dev` (PGlite) aceita poucas conexões ao mesmo tempo.
// Em .env local usamos NEXT_BUILD_CPUS=1 para o build não abrir várias de uma vez.
// Em produção (Neon/Supabase) a variável fica vazia e o Next usa todos os núcleos.
const buildCpus = Number(process.env.NEXT_BUILD_CPUS) || undefined;

/**
 * Cabeçalhos de segurança em todas as páginas.
 * O CSP aqui só trava o que não depende de domínios externos: ninguém pode
 * colocar a loja dentro de um iframe de outro site (clickjacking), nem trocar a
 * base dos links, nem enviar formulários para fora. A lista de domínios
 * permitidos (Mercado Pago, YouTube, imagens) entra junto com o checkout.
 */
const SECURITY_HEADERS = [
  {
    key: "Content-Security-Policy",
    value: "frame-ancestors 'self'; base-uri 'self'; object-src 'none'; form-action 'self'",
  },
  { key: "X-Frame-Options", value: "SAMEORIGIN" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(), browsing-topics=()" },
  { key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains" },
];

const nextConfig: NextConfig = {
  poweredByHeader: false,
  async headers() {
    return [{ source: "/:path*", headers: SECURITY_HEADERS }];
  },
  cacheComponents: true,
  partialPrefetching: true,
  experimental: {
    // O padrão é 1 MB e recusava fotos maiores. A Vercel aceita no máximo 4,5 MB por envio.
    serverActions: { bodySizeLimit: "4mb" },
    ...(buildCpus ? { cpus: buildCpus, staticGenerationMaxConcurrency: 2 } : {}),
  },
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
