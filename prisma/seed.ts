/**
 * Dados iniciais da Petit Laços. Pode rodar várias vezes sem duplicar nada (usa upsert).
 *   npm run db:seed
 */
import "dotenv/config";

import { PrismaPg } from "@prisma/adapter-pg";

import { PrismaClient, type Prisma } from "../src/generated/prisma/client";
import { hashPassword } from "../src/lib/password";

const db = new PrismaClient({
  adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL! }),
});

const categories = [
  { slug: "lacos", name: "Laços", position: 0 },
  { slug: "faixinhas-baby", name: "Faixinhas Baby", position: 1 },
  { slug: "parzinhos", name: "Parzinhos", position: 2 },
  { slug: "tematicos", name: "Temáticos", position: 3 },
] as const;

const collections = [
  { slug: "natal", name: "Natal", position: 0 },
  { slug: "kits-para-presente", name: "Kits para presente", position: 1 },
] as const;

type SeedProduct = {
  slug: string;
  name: string;
  category: (typeof categories)[number]["slug"];
  collections?: (typeof collections)[number]["slug"][];
  priceCents: number;
  compareAtPriceCents?: number;
  description: string;
  materials?: string;
  tags: string[];
  isNew?: boolean;
  isFeatured?: boolean;
  /** Foto principal. Padrão: /produtos/<slug>.webp (fotos reais da loja). */
  image?: string;
  /** Fotos extras (ex.: criança usando o laço). A 2ª aparece ao passar o mouse no card. */
  extraImages?: string[];
};

// Produtos da loja atual. Preços marcados com "conferir" não estavam visíveis
// na referência e precisam ser confirmados no painel.
const products: SeedProduct[] = [
  {
    slug: "teddy-noel",
    name: "Teddy Noel",
    category: "parzinhos",
    collections: ["natal"],
    priceCents: 1490,
    description: "Parzinho de presilhas com ursinho bordado sobre lacinho vermelho. Um charme para o Natal.",
    tags: ["natal", "ursinho", "vermelho", "presilha"],
    isNew: true,
    isFeatured: true,
    extraImages: ["/fotos/bebe-teddy-noel.webp"],
  },
  {
    slug: "faixinha-baby-floral",
    name: "Faixinha Baby Floral",
    category: "faixinhas-baby",
    priceCents: 1990,
    description: "Faixinha macia e elástica com laço floral em tons de creme e rosa. Confortável para bebês.",
    materials: "Meia de nylon macia e tecido estampado",
    tags: ["floral", "creme", "rosa", "bebe"],
    isFeatured: true,
    image: "/demo/faixinha-baby-floral.webp", // ainda sem foto nova
  },
  {
    slug: "laco-trama",
    name: "Laço Trama",
    category: "lacos",
    priceCents: 1500,
    description: "Laço grande em tecido tramado rosa, com presilha. Delicado para o dia a dia.",
    materials: "Tecido tramado (tweed)",
    tags: ["rosa", "tweed", "presilha"],
    isFeatured: true,
    image: "/demo/laco-trama.webp", // ainda sem foto nova
  },
  {
    slug: "laco-de-linho",
    name: "Laço de Linho",
    category: "lacos",
    priceCents: 1500,
    description: "Laço em linho lilás com fios brilhantes, com presilha.",
    materials: "Linho",
    tags: ["lilas", "linho", "presilha"],
    isFeatured: true,
  },
  {
    slug: "faixinha-baby-lilas",
    name: "Faixinha Baby Lilás",
    category: "faixinhas-baby",
    priceCents: 1990, // conferir
    description: "Faixinha macia com lacinho lilás de tricô. Leve e confortável.",
    tags: ["lilas", "trico", "bebe"],
    isNew: true,
  },
  {
    slug: "parzinho-candy",
    name: "Parzinho Candy",
    category: "parzinhos",
    priceCents: 2490, // conferir
    compareAtPriceCents: 2790, // conferir (-11% na referência)
    description: "Parzinho com lacinho creme e lacinho de tricô com cereja. Doce como o nome.",
    tags: ["creme", "cereja", "trico", "presilha"],
    isNew: true,
  },
  {
    slug: "parzinho-tweed",
    name: "Parzinho Tweed",
    category: "parzinhos",
    priceCents: 1990, // conferir
    description: "Par de lacinhos em tweed rosa, com presilhas. Perfeito para chiquinhas.",
    materials: "Tweed",
    tags: ["rosa", "tweed", "presilha"],
    isNew: true,
  },

  // ── Coleção de Natal (fotos enviadas em 11/12/2026) ─────────────────────
  // Nomes e preços sugeridos a partir das fotos: CONFERIR com a dona antes de publicar a loja.
  {
    slug: "laco-noel-cetim",
    name: "Laço Noel Cetim",
    category: "lacos",
    collections: ["natal"],
    priceCents: 2490, // conferir
    description: "Laço grande de cetim vermelho com acabamento de strass no centro. O clássico das fotos de Natal.",
    materials: "Cetim e aplicação de strass",
    tags: ["natal", "vermelho", "cetim", "strass", "presilha"],
    isNew: true,
    isFeatured: true,
    extraImages: ["/fotos/menina-laco-vermelho.webp"],
  },
  {
    slug: "laco-off-white-strass",
    name: "Laço Off-White Strass",
    category: "lacos",
    collections: ["natal"],
    priceCents: 2490, // conferir
    description: "Laço grande off-white texturizado com centro de strass. Elegante para a ceia e para festas.",
    materials: "Tecido texturizado e aplicação de strass",
    tags: ["natal", "off-white", "creme", "strass", "presilha"],
    isNew: true,
    isFeatured: true,
    extraImages: ["/fotos/menina-laco-off-white.webp"],
  },
  {
    slug: "tiara-veludo-vermelha",
    name: "Tiara Laço de Veludo Vermelho",
    category: "lacos",
    collections: ["natal"],
    priceCents: 2990, // conferir
    description: "Tiara forrada com laço de veludo vermelho. Fica linda com vestidinho de Natal.",
    materials: "Veludo",
    tags: ["natal", "vermelho", "veludo", "tiara"],
    isNew: true,
  },
  {
    slug: "parzinho-brilho-de-natal",
    name: "Parzinho Brilho de Natal",
    category: "parzinhos",
    collections: ["natal"],
    priceCents: 1990, // conferir
    description: "Lacinho vermelho com glitter dourado e presilha de estrelinhas douradas.",
    tags: ["natal", "vermelho", "dourado", "estrela", "glitter", "presilha"],
    isNew: true,
    extraImages: ["/fotos/bebe-brilho-de-natal.webp"],
  },
  {
    slug: "parzinho-estrela-dourada",
    name: "Parzinho Estrela Dourada",
    category: "parzinhos",
    collections: ["natal"],
    priceCents: 1990, // conferir
    description: "Par de lacinhos brancos com fita dourada e estrelinha no centro.",
    tags: ["natal", "branco", "dourado", "estrela", "presilha"],
    isNew: true,
    extraImages: ["/fotos/bebe-estrela-dourada.webp"],
  },
  {
    slug: "parzinho-perola-brilho",
    name: "Parzinho Pérola Brilho",
    category: "parzinhos",
    collections: ["natal"],
    priceCents: 1990, // conferir
    description: "Par de lacinhos off-white com pontinhos brilhantes e centro de strass.",
    tags: ["natal", "off-white", "strass", "presilha"],
    isNew: true,
  },
  {
    slug: "parzinho-veludo-creme",
    name: "Parzinho Veludo Creme",
    category: "parzinhos",
    priceCents: 1790, // conferir
    description: "Par de lacinhos de veludo creme. Delicados e combinam com tudo.",
    materials: "Veludo",
    tags: ["creme", "veludo", "presilha"],
    isNew: true,
  },
];

const defaultWhatsappTemplates = {
  duvidaProduto: "Olá! Tenho uma dúvida sobre o {produto}.",
  combinarEntrega:
    "Olá! Sou {nome} e fiz o pedido #{pedido} ({itens}), total {total}. Quero combinar a entrega.",
  vendedorParaCliente: "Olá, {nome}! Aqui é da Petit Laços sobre o seu pedido #{pedido}. Vamos combinar a entrega?",
  geral: "Olá! Vim pelo site da Petit Laços.",
};

async function seedOwner() {
  const email = process.env.SEED_OWNER_EMAIL?.trim().toLowerCase();
  const password = process.env.SEED_OWNER_PASSWORD;
  const name = process.env.SEED_OWNER_NAME?.trim() || "Dona Petit Laços";

  if (!email || !password) {
    console.warn("⚠️  SEED_OWNER_EMAIL/SEED_OWNER_PASSWORD não definidos — usuário dono não criado.");
    return;
  }
  if (password.length < 10) throw new Error("SEED_OWNER_PASSWORD precisa ter pelo menos 10 caracteres.");

  const existing = await db.user.findFirst({ where: { OR: [{ email }, { role: "DONO" }] } });
  if (existing) {
    // Trocou o SEED_OWNER_EMAIL? Se houver um único dono e ninguém usar o e-mail novo,
    // o login do dono passa a ser o e-mail novo. A senha NÃO muda.
    if (existing.role === "DONO" && existing.email !== email) {
      const [owners, taken] = await Promise.all([db.user.count({ where: { role: "DONO" } }), db.user.findUnique({ where: { email } })]);
      if (owners === 1 && !taken) {
        await db.user.update({ where: { id: existing.id }, data: { email } });
        await db.session.deleteMany({ where: { userId: existing.id } });
        console.log(`✓ E-mail de login do dono atualizado para ${email} (senha mantida)`);
        return;
      }
    }
    console.log(`• Já existe uma conta de dono (${existing.email}) — nada alterado.`);
    return;
  }
  await db.user.create({
    data: { email, name, role: "DONO", passwordHash: await hashPassword(password) },
  });
  console.log(`✓ Usuário dono criado: ${email}`);
}

async function main() {
  await db.storeSettings.upsert({
    where: { id: "default" },
    update: {},
    create: {
      id: "default",
      announcements: ["Seu próximo laço favorito está aqui"],
      nationwideShippingEnabled: false, // venda LOCAL é o padrão
      whatsappRouting: "PRINCIPAL",
      whatsappTemplates: defaultWhatsappTemplates,
      localDeliveryInfo:
        "Retirada grátis ou entrega com motoboy (R$ 15,00). Você escolhe o dia e o horário ao finalizar a compra e confirma com a gente pelo WhatsApp.",
      pixDiscountPercent: 0, // sem desconto no Pix
      whatsappMain: "5535997568372", // (35) 99756-8372
      maxInstallmentsNoInterest: 3,
    },
  });
  console.log("✓ Configurações da loja (modo Venda Local ativo, Brasil desligado)");

  const theme = { version: 1, preset: "petit-classico" };
  await db.themeSettings.upsert({
    where: { id: "default" },
    update: {},
    create: { id: "default", activePreset: "petit-classico", draft: theme, published: theme },
  });
  console.log("✓ Tema padrão: Petit Clássico");

  await seedOwner();

  // Catálogo de exemplo: SÓ na primeira vez (banco vazio). Assim o seed pode rodar
  // em todo deploy sem recriar categorias ou produtos que a dona apagou depois.
  if ((await db.category.count()) === 0) {
    await db.category.createMany({ data: [...categories] });
    console.log(`✓ ${categories.length} categorias de exemplo`);
  } else {
    console.log("• Categorias já existem — mantidas.");
  }
  if ((await db.collection.count()) === 0) {
    await db.collection.createMany({ data: [...collections] });
    console.log(`✓ ${collections.length} coleções de exemplo`);
  }

  if ((await db.product.count()) > 0) {
    console.log("• Produtos já existem — catálogo mantido.");
  } else {
    for (const p of products) await createSeedProduct(p);
    console.log(`✓ ${products.length} produtos com fotos`);
  }

  // Depois do catálogo: num banco vazio estas atualizações não têm o que fazer.
  await runOnce("2026-12-11-fotos-natal-sem-desconto-pix", atualizacaoFotosNatal2026);
  await runOnce("2026-12-11-nova-senha-dona", novaSenhaDona);
  await runOnce("2026-12-11-instagram-use-petit", instagramDaLoja);
  await runOnce("2026-12-19-whatsapp-novo", whatsappNovo);
}

/** Troca o WhatsApp da loja para (35) 99756-8372. O antigo, (35) 99781-3556, fica como reserva no código (WHATSAPP_RESERVA). */
async function whatsappNovo() {
  await db.storeSettings.updateMany({ where: { id: "default" }, data: { whatsappMain: "5535997568372" } });
  console.log("  ✓ WhatsApp da loja: (35) 99756-8372");
}

/** Aplica UMA vez a senha de SEED_OWNER_PASSWORD na conta da dona (e encerra as sessões abertas). */
async function novaSenhaDona(): Promise<boolean> {
  const email = process.env.SEED_OWNER_EMAIL?.trim().toLowerCase();
  const password = process.env.SEED_OWNER_PASSWORD;
  if (!email || !password || password.length < 10) return false;
  const owner = await db.user.findUnique({ where: { email } });
  if (!owner || owner.role !== "DONO") return false;
  await db.user.update({ where: { id: owner.id }, data: { passwordHash: await hashPassword(password) } });
  await db.session.deleteMany({ where: { userId: owner.id } });
  console.log(`  ✓ Senha do painel atualizada para ${email}`);
  return true;
}

/** Cria um produto do seed. Liga só às categorias/coleções que existirem no banco. */
async function createSeedProduct(p: SeedProduct): Promise<boolean> {
  const { category, collections: productCollections = [], image, extraImages = [], ...data } = p;
  if (!(await db.category.findUnique({ where: { slug: category }, select: { id: true } }))) {
    console.warn(`⚠️  Categoria "${category}" não existe — produto ${p.slug} não criado.`);
    return false;
  }
  const existingCollections = await db.collection.findMany({ where: { slug: { in: productCollections } }, select: { slug: true } });
  const urls = [image ?? `/produtos/${p.slug}.webp`, ...extraImages];
  await db.product.create({
    data: {
      ...data,
      status: "PUBLICADO",
      publishedAt: new Date(),
      category: { connect: { slug: category } },
      collections: { connect: existingCollections },
      variants: { create: { sku: `PL-${p.slug.toUpperCase()}`, name: "Padrão", isDefault: true, stock: 10 } },
      images: { create: urls.map((url, position) => ({ url, alt: position === 0 ? p.name : `${p.name} na foto de uma cliente`, position })) },
    },
  });
  return true;
}

// ── Atualizações únicas ────────────────────────────────────────────────────
// Rodam UMA vez por banco (ficam marcadas no log de atividades). Levam ao site
// publicado mudanças que o "catálogo só na primeira vez" não levaria, sem
// recriar nada que a dona tenha apagado depois.
async function runOnce(key: string, fn: () => Promise<void | boolean>) {
  const action = `seed.atualizacao:${key}`;
  if (await db.activityLog.findFirst({ where: { action }, select: { id: true } })) return;
  if ((await fn()) === false) return; // não aplicou: tenta de novo no próximo deploy
  await db.activityLog.create({ data: { action, entityType: "seed" } });
  console.log(`✓ Atualização única aplicada: ${key}`);
}

const NOVOS_NATAL_2026 = [
  "laco-noel-cetim",
  "laco-off-white-strass",
  "tiara-veludo-vermelha",
  "parzinho-brilho-de-natal",
  "parzinho-estrela-dourada",
  "parzinho-perola-brilho",
  "parzinho-veludo-creme",
];

/** Textos e fotos antigos do tema → novos (comparação exata, campo a campo). */
const TROCAS_TEMA: Record<string, string> = {
  "Feito à mão · Pix com desconto · Entrega combinada pelo WhatsApp · Presente com carinho":
    "Feito à mão · Até 3x sem juros · Entrega combinada pelo WhatsApp · Presente com carinho",
  "Pix com desconto": "Pix ou cartão",
  "Pague no Pix e economize": "Parcele em até 3x sem juros",
  "Pague no Pix e ganhe desconto": "Parcele em até 3x sem juros",
  "/demo/teddy-noel.webp": "/fotos/bebe-teddy-noel.webp",
  "/demo/faixinha-baby-lilas.webp": "/produtos/faixinha-baby-lilas.webp",
  "/demo/parzinho-tweed.webp": "/produtos/parzinho-tweed.webp",
  "/demo/parzinho-candy.webp": "/produtos/parzinho-candy.webp",
  "/demo/laco-de-linho.webp": "/produtos/laco-de-linho.webp",
  // Instagram da loja no lugar dos endereços provisórios
  "https://instagram.com/": "https://www.instagram.com/_use.petit/",
  "https://instagram.com/petitlacos": "https://www.instagram.com/_use.petit/",
  "@petitlacos": "@_use.petit",
};

function trocarNoTema(value: unknown): unknown {
  if (typeof value === "string") return TROCAS_TEMA[value] ?? value;
  if (Array.isArray(value)) return value.map(trocarNoTema);
  if (value && typeof value === "object") return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, trocarNoTema(v)]));
  return value;
}

/** Troca os endereços provisórios do Instagram pelo perfil da loja (rascunho e tema publicado). */
async function instagramDaLoja() {
  const t = await db.themeSettings.findUnique({ where: { id: "default" } });
  if (!t) return;
  await db.themeSettings.update({
    where: { id: "default" },
    data: { draft: trocarNoTema(t.draft) as Prisma.InputJsonValue, published: trocarNoTema(t.published) as Prisma.InputJsonValue },
  });
  await db.storeSettings.updateMany({ where: { id: "default", instagramUrl: null }, data: { instagramUrl: "https://www.instagram.com/_use.petit/" } });
  console.log("  ✓ Instagram da loja: @_use.petit");
}

async function atualizacaoFotosNatal2026() {
  // 1. Fotos novas nos produtos que já existiam (só troca a foto de demonstração antiga)
  for (const p of products) {
    if (p.image) continue; // produto ainda sem foto nova
    const product = await db.product.findUnique({ where: { slug: p.slug }, include: { images: true } });
    if (!product) continue;
    const demo = product.images.find((i) => i.url === `/demo/${p.slug}.webp`);
    if (demo) await db.productImage.update({ where: { id: demo.id }, data: { url: `/produtos/${p.slug}.webp` } });
    let position = Math.max(-1, ...product.images.map((i) => i.position)) + 1;
    for (const url of p.extraImages ?? []) {
      if (product.images.some((i) => i.url === url)) continue;
      await db.productImage.create({ data: { productId: product.id, url, alt: `${p.name} na foto de uma cliente`, position: position++ } });
    }
  }

  // 2. Produtos novos da coleção de Natal (só os que ainda não existem)
  let criados = 0;
  for (const p of products.filter((x) => NOVOS_NATAL_2026.includes(x.slug))) {
    if (await db.product.findUnique({ where: { slug: p.slug }, select: { id: true } })) continue;
    if (await createSeedProduct(p)) criados++;
  }
  if (criados) console.log(`  ✓ ${criados} produtos novos de Natal`);

  // 3. Loja: sem desconto no Pix e WhatsApp certo
  const s = await db.storeSettings.findUnique({ where: { id: "default" } });
  const digits = (v: string | null | undefined) => (v ?? "").replace(/\D/g, "");
  if (s) {
    const numeroErrado = !s.whatsappMain || digits(s.whatsappMain) === "553597813556";
    await db.storeSettings.update({
      where: { id: "default" },
      data: { pixDiscountPercent: 0, ...(numeroErrado ? { whatsappMain: "5535997568372" } : {}) },
    });
  }

  // 4. Tema (rascunho e publicado): textos de desconto no Pix e fotos antigas
  const t = await db.themeSettings.findUnique({ where: { id: "default" } });
  if (t) {
    await db.themeSettings.update({
      where: { id: "default" },
      data: { draft: trocarNoTema(t.draft) as Prisma.InputJsonValue, published: trocarNoTema(t.published) as Prisma.InputJsonValue },
    });
  }
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(() => db.$disconnect());
