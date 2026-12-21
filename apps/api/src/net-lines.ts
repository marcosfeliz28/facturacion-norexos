import { Prisma } from "@prisma/client";

// Regla de devoluciones en los informes de ventas y dinero (DECISIONES 13,
// cambiada el 18-dic): una devolución cuenta en el período de su PROPIA fecha
// (SaleReturn.createdAt, en America/Santo_Domingo), no en el de la venta
// original. Cada desglose la descuenta en su propia dimensión: el día (y la
// hora) de la devolución, la vendedora, la categoría y el producto de la línea
// vendida, y la forma de pago del reembolso o, lo que redujo la deuda, el
// crédito/contraentrega de la venta.
//
// `netLinesSql` da las «líneas netas» del período: cada línea vendida en el
// período (sold = true, en positivo) y cada parte de una devolución hecha en
// el período (sold = false, en negativo, sobre su línea original). Quien la
// usa la une con la venta original («Sale» s ON s.id = l."saleId") para sus
// filtros (sucursal, estado, GV, vendedora), sin volver a filtrar por la fecha
// de la venta. Columnas: "saleId", "itemId", "variantId", "returnId" (NULL en
// lo vendido), at (fecha del evento, UTC), sold, qty, "lineTotal", tax,
// discount y cost (costo neto, como Sale.costTotal − SaleReturn.costTotal: lo
// que volvió al stock vendible sale del costo; la merma, no).
const utc = (date: Date) =>
  Prisma.sql`(${date}::timestamptz AT TIME ZONE 'UTC')`;

/** Partes de las devoluciones «r» con su línea vendida «i» (alias part, q). */
export const RETURN_PARTS = Prisma.sql`CROSS JOIN LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof(r.items::jsonb) = 'array' THEN r.items::jsonb ELSE '[]'::jsonb END) AS part JOIN "SaleItem" i ON i."saleId" = r."saleId" AND i.id = CASE WHEN part->>'saleItemId' ~ '^[0-9a-fA-F-]{36}$' THEN (part->>'saleItemId')::uuid END CROSS JOIN LATERAL (SELECT COALESCE((part->>'qty')::numeric, 0) AS q) pq`;

// Las líneas reparten los totales guardados: lo vendido suma exactamente
// Sale.costTotal y las partes de una devolución suman SaleReturn.total y
// SaleReturn.costTotal. Así el desglose cuadra al centavo con el año, el
// resumen y el informe formal aunque cantidades fraccionarias redondeen
// distinto línea por línea (visto en CI el 18-dic: 0.20 de costo de más).
/** Importe devuelto de la parte: lo registrado o, en partes antiguas, la proporción de la línea. */
export const PART_TOTAL = Prisma.sql`COALESCE((part->>'total')::numeric, i."lineTotal" * pq.q / NULLIF(i.qty, 0), 0)`;

/**
 * Costo que la parte devolvió al stock vendible (lo que resta del costo).
 * `legacyIsWaste`: una parte antigua sin costo, sin bandera de reingreso y sin
 * merma registrada se toma como merma (no resta) en vez de como reingreso.
 */
const partCost = (legacyIsWaste: boolean) =>
  Prisma.sql`CASE WHEN part ? 'cost' THEN (part->>'cost')::numeric WHEN part->>'restock' = 'true' THEN pq.q * i."unitCost" WHEN part ? 'wasteCost' THEN pq.q * i."unitCost" - (part->>'wasteCost')::numeric WHEN part->>'restock' = 'false' THEN 0 ELSE ${legacyIsWaste ? Prisma.sql`0` : Prisma.sql`pq.q * i."unitCost"`} END`;

export function netLinesSql(
  branchId: string,
  range: { gte: Date; lte: Date },
  options: { legacyIsWaste?: boolean } = {},
) {
  return Prisma.sql`(
    SELECT i."saleId", i.id AS "itemId", i."variantId", NULL::uuid AS "returnId", s."createdAt" AS at, true AS sold,
      i.qty, i."lineTotal", i.tax, i.discount,
      CASE WHEN SUM(i.qty * i."unitCost") OVER (PARTITION BY s.id) <> 0
        THEN i.qty * i."unitCost" * s."costTotal" / SUM(i.qty * i."unitCost") OVER (PARTITION BY s.id)
        ELSE i.qty * i."unitCost" END AS cost
    FROM "SaleItem" i JOIN "Sale" s ON s.id = i."saleId"
    WHERE s."branchId" = ${branchId} AND s."createdAt" >= ${utc(range.gte)} AND s."createdAt" <= ${utc(range.lte)}
    UNION ALL
    SELECT i."saleId", i.id, i."variantId", r.id, r."createdAt", false,
      -pq.q,
      -(CASE WHEN SUM(${PART_TOTAL}) OVER (PARTITION BY r.id) <> 0
        THEN ${PART_TOTAL} * r.total / SUM(${PART_TOTAL}) OVER (PARTITION BY r.id)
        ELSE ${PART_TOTAL} END),
      -COALESCE((part->>'tax')::numeric, i.tax * pq.q / NULLIF(i.qty, 0), 0),
      -COALESCE(i.discount * pq.q / NULLIF(i.qty, 0), 0),
      -(${
        options.legacyIsWaste
          ? partCost(true)
          : Prisma.sql`CASE WHEN SUM(${partCost(false)}) OVER (PARTITION BY r.id) <> 0
        THEN ${partCost(false)} * r."costTotal" / SUM(${partCost(false)}) OVER (PARTITION BY r.id)
        ELSE ${partCost(false)} END`
      })
    FROM "SaleReturn" r ${RETURN_PARTS}
    WHERE r."branchId" = ${branchId} AND r."createdAt" >= ${utc(range.gte)} AND r."createdAt" <= ${utc(range.lte)}
  )`;
}
