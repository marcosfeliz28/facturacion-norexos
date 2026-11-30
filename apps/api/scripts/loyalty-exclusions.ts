// Lista de productos que la regla de fidelidad excluye (proteína de 5 libras)
// para que Marcos la revise. Solo lee; no cambia nada.
//   pnpm --filter @fitstore/api exec tsx scripts/loyalty-exclusions.ts            (copia pública de la tienda)
//   pnpm --filter @fitstore/api exec tsx scripts/loyalty-exclusions.ts --db       (base de datos real, DATABASE_URL)
// Nunca imprime credenciales ni costos.
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { loyaltyReport } from "../src/loyalty-report";
import type { LoyaltyProductInfo } from "@fitstore/shared";

async function fromDb(): Promise<LoyaltyProductInfo[]> {
  const { PrismaClient } = await import("@prisma/client");
  const db = new PrismaClient();
  try {
    const rows = await db.variant.findMany({
      where: { active: true, product: { active: true } },
      select: {
        id: true,
        sku: true,
        attributes: true,
        product: {
          select: { name: true, category: { select: { name: true } } },
        },
      },
    });
    return rows.map((v) => ({
      id: v.id,
      sku: v.sku,
      name: v.product.name,
      categoryName: v.product.category.name,
      attributes: v.attributes as Record<string, unknown>,
    }));
  } finally {
    await db.$disconnect();
  }
}

function fromCatalog(): LoyaltyProductInfo[] {
  const path = resolve(
    process.cwd(),
    process.env.LOYALTY_CATALOG_JSON ?? "../tienda/public/catalog.json",
  );
  const catalog = JSON.parse(readFileSync(path, "utf8")) as {
    items: {
      id: string;
      name: string;
      category: string;
      variants: {
        id: string;
        label: string;
        attributes: Record<string, string>;
      }[];
    }[];
  };
  return catalog.items.flatMap((p) =>
    p.variants.map((v) => ({
      id: v.id,
      name: p.name,
      categoryName: p.category,
      attributes: { ...v.attributes, presentacion: v.label },
    })),
  );
}

const line = (p: LoyaltyProductInfo) =>
  `  - ${p.name}${p.attributes && Object.values(p.attributes).length ? "  [" + Object.values(p.attributes).join(" / ") + "]" : ""}`;

async function main() {
  const products = process.argv.includes("--db")
    ? await fromDb()
    : fromCatalog();
  const r = loyaltyReport(products);
  console.log(`Variantes revisadas: ${products.length}`);
  console.log(`\nEXCLUIDAS (no llevan el 10 %): ${r.excluded.length}`);
  for (const p of r.excluded) console.log(line(p));
  console.log(`\nPARA DECIDIR (la regla NO las excluye): ${r.review.length}`);
  for (const x of r.review) console.log(line(x.product) + "  <- " + x.why);
  console.log(
    `\nPROTEÍNAS SIN TAMAÑO EN EL TEXTO (la regla no las excluye): ${r.proteinWithoutSize.length}`,
  );
  for (const p of r.proteinWithoutSize) console.log(line(p));
}
main().catch((e) => {
  console.error(String(e?.message ?? e).slice(0, 300));
  process.exit(1);
});
