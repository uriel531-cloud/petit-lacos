/**
 * Dados iniciais da Petit Laços. Pode rodar várias vezes sem duplicar nada (usa upsert).
 *   npm run db:seed
 */
import "dotenv/config";

import { PrismaPg } from "@prisma/adapter-pg";

import { PrismaClient } from "../src/generated/prisma/client";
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
      whatsappMain: "+55 35 9781-3556",
      whatsappRouting: "PRINCIPAL",
      whatsappTemplates: defaultWhatsappTemplates,
      localDeliveryInfo:
        "Depois do pagamento, você combina a entrega direto com a gente pelo WhatsApp: retirada, entrega em mãos ou motoboy.",
      pixDiscountPercent: 0, // sem desconto no Pix
      whatsappMain: "5535997813556", // (35) 99781-3556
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
    return;
  }
  for (const p of products) {
    const { category, collections: productCollections = [], image, extraImages = [], ...data } = p;
    const urls = [image ?? `/produtos/${p.slug}.webp`, ...extraImages];
    await db.product.create({
      data: {
        ...data,
        status: "PUBLICADO",
        publishedAt: new Date(),
        category: { connect: { slug: category } },
        collections: { connect: productCollections.map((slug) => ({ slug })) },
        variants: { create: { sku: `PL-${p.slug.toUpperCase()}`, name: "Padrão", isDefault: true, stock: 10 } },
        images: { create: urls.map((url, position) => ({ url, alt: position === 0 ? p.name : `${p.name} na foto de uma cliente`, position })) },
      },
    });
  }
  console.log(`✓ ${products.length} produtos com fotos`);
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(() => db.$disconnect());
