import { Prisma } from "@prisma/client";
import { saleNotGvSql } from "./gv-scope";
import { netLinesSql } from "./net-lines";
import type { PublicItem } from "./public-catalog-core";

// Destacados de la tienda: los más vendidos y las mayores bajas de precio.
// Al público salen solo identificadores y el precio anterior: nunca unidades
// vendidas, montos, fechas ni quién cambió el precio.
const DAY = 86_400_000;
export const TOP_DAYS = 30;
export const TOP_MAX = 10;
export const DROP_MAX = 12;
export const DROP_DAYS = 60;
// El precio anterior solo cuenta si estuvo vigente este tiempo.
export const PRIOR_PRICE_DAYS = 30;
// Más de 70 % suele ser un precio mal digitado que se corrigió, no una oferta.
export const DROP_MIN = 0.05;
export const DROP_LIMIT = 0.7;
export const HIGHLIGHTS_TTL_MS = 600_000;

export type PriceDrop = {
  productId: string;
  variantId: string;
  antes: number;
  ahora: number;
};
export type Highlights = {
  updatedAt: string;
  masVendidos: string[];
  superEspeciales: PriceDrop[];
};
type DropRow = Omit<PriceDrop, "antes" | "ahora"> & {
  antes: unknown;
  ahora: unknown;
};

const utc = (date: Date) =>
  Prisma.sql`(${date}::timestamptz AT TIME ZONE 'UTC')`;

/** Venta neta de devoluciones, sin ventas anuladas ni de GV. */
export const topSellersSql = (branchId: string, now: Date) =>
  Prisma.sql`SELECT v."productId" AS id FROM ${netLinesSql(branchId, { gte: new Date(now.getTime() - TOP_DAYS * DAY), lte: now })} n JOIN "Sale" s ON s.id = n."saleId" JOIN "Variant" v ON v.id = n."variantId" WHERE s."branchId" = ${branchId} AND s.status = 'completed' AND ${saleNotGvSql()} GROUP BY v."productId" HAVING SUM(n.qty) > 0 ORDER BY SUM(n.qty) DESC, v."productId" LIMIT 200`;

/** Última baja de precio de cada variante, si sigue siendo su precio actual. */
export const priceDropsSql = (branchId: string, now: Date) =>
  Prisma.sql`WITH c AS (
    SELECT "entityId" AS id, (before->>'price')::numeric AS b, (after->>'price')::numeric AS a, "createdAt" AS at,
      LAG("createdAt") OVER (PARTITION BY "entityId" ORDER BY "createdAt") AS prev,
      ROW_NUMBER() OVER (PARTITION BY "entityId" ORDER BY "createdAt" DESC) AS rn
    FROM "AuditLog"
    WHERE "branchId" = ${branchId} AND action = 'price_change' AND entity = 'variant'
      AND before->>'price' ~ '^[0-9]+([.][0-9]+)?$' AND after->>'price' ~ '^[0-9]+([.][0-9]+)?$'
      AND before->>'price' IS DISTINCT FROM after->>'price'
  )
  SELECT v."productId", v.id AS "variantId", c.b AS antes, v.price AS ahora
  FROM c JOIN "Variant" v ON v.id::text = c.id
  WHERE c.rn = 1 AND c.a = v.price AND v.active AND c.b > c.a
    AND c.at >= ${utc(new Date(now.getTime() - DROP_DAYS * DAY))}
    AND c.at - COALESCE(c.prev, v."createdAt") >= make_interval(days => ${PRIOR_PRICE_DAYS}::int)
    AND (c.b - c.a) / c.b BETWEEN ${DROP_MIN}::numeric AND ${DROP_LIMIT}::numeric
  ORDER BY (c.b - c.a) / c.b DESC, v.id LIMIT 200`;

/** Solo productos que la tienda publica y que se pueden comprar hoy. */
export function buildHighlights(
  items: PublicItem[],
  top: { id: string }[],
  drops: DropRow[],
  updatedAt: string,
): Highlights {
  const open = new Map(
    items
      .filter((i) =>
        i.variants.some((v) => v.availability !== "agotado" && v.price > 0),
      )
      .map((i) => [i.id, i]),
  );
  const seen = new Set<string>();
  const superEspeciales: PriceDrop[] = [];
  for (const r of drops) {
    const variant = open
      .get(r.productId)
      ?.variants.find((v) => v.id === r.variantId);
    const antes = Number(Number(String(r.antes)).toFixed(2));
    const ahora = Number(Number(String(r.ahora)).toFixed(2));
    // El catálogo publicado manda: si su precio ya es otro, no se anuncia.
    if (!variant || variant.availability === "agotado") continue;
    if (variant.price !== ahora || !(antes > ahora) || seen.has(r.productId))
      continue;
    seen.add(r.productId);
    superEspeciales.push({
      productId: r.productId,
      variantId: r.variantId,
      antes,
      ahora,
    });
    if (superEspeciales.length === DROP_MAX) break;
  }
  return {
    updatedAt,
    masVendidos: top
      .map((r) => r.id)
      .filter((id) => open.has(id))
      .slice(0, TOP_MAX),
    superEspeciales,
  };
}
