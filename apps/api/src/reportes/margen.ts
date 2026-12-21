import { Prisma } from "@prisma/client";
import type { Actor } from "../common";
import { saleNotGvSql } from "../gv-scope";
import { netLinesSql } from "../net-lines";
import { local, num, pct, utc, type Range, type ReportDef } from "./base";

// Ventas netas de devoluciones, como dashboard/breakdown. Margen de la dueña:
// (precio − costo)/precio sin restar ITBIS.
// DECISIONES 13 (18-dic): lo vendido en el período menos las partes devueltas
// en el período, por la fecha de la devolución (net-lines.ts), en el producto,
// la categoría, la marca y la cajera de la línea original.
const line = Prisma.sql`l."lineTotal"`;
const units = Prisma.sql`l.qty`;
// Costo neto como el panel (Sale.costTotal − SaleReturn.costTotal): lo que se
// devolvió al stock vendible sale del costo (en el período de la devolución),
// pero la merma no. Una parte antigua sin costo ni bandera de reingreso se toma
// como merma (legacyIsWaste), como antes en este grupo.
const cost = Prisma.sql`l.cost`;
// GV es otra empresa: fuera de Macgen salvo en «por empresa», que la muestra aparte.
const sold = (actor: Actor, range: Range, withGv = false) =>
  Prisma.sql`FROM ${netLinesSql(actor.branchId, range, { legacyIsWaste: true })} l JOIN "Sale" s ON s.id=l."saleId" JOIN "Variant" v ON v.id=l."variantId" JOIN "Product" p ON p.id=v."productId" JOIN "Category" c ON c.id=p."categoryId" LEFT JOIN "User" u ON u.id=s."sellerId" WHERE s."branchId"=${actor.branchId} AND s.status='completed'${withGv ? Prisma.empty : Prisma.sql` AND ${saleNotGvSql()}`}`;

// «Ventas con margen bajo» es una vista por factura: cada factura del período
// con todo lo que se le devolvió (como el recibo), no un neto del período.
const saleLine = Prisma.sql`i."lineTotal"*(1-i."returnedQty"/i.qty)`;
// Merma de cada línea, leída de las partes de sus devoluciones (SaleReturn.items,
// campo wasteCost). Una parte antigua sin wasteCost se valora como qty × costo unitario.
const wasteCost = Prisma.sql`COALESCE((SELECT SUM(CASE WHEN part->>'restock' = 'true' THEN 0 WHEN part ? 'wasteCost' THEN (part->>'wasteCost')::numeric ELSE (part->>'qty')::numeric * i."unitCost" END) FROM "SaleReturn" r CROSS JOIN LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof(r.items::jsonb) = 'array' THEN r.items::jsonb ELSE '[]'::jsonb END) AS part WHERE r."saleId" = i."saleId" AND part->>'saleItemId' = i.id::text), 0)`;
const saleCost = Prisma.sql`((i.qty-i."returnedQty")*i."unitCost" + ${wasteCost})`;
const saleSold = (actor: Actor, range: Range) =>
  Prisma.sql`FROM "SaleItem" i JOIN "Sale" s ON s.id=i."saleId" LEFT JOIN "User" u ON u.id=s."sellerId" WHERE s."branchId"=${actor.branchId} AND s.status='completed' AND s."createdAt">=${utc(range.gte)} AND s."createdAt"<=${utc(range.lte)} AND ${saleNotGvSql()}`;
const MIN = 15;

const money = (venta: unknown, costo: unknown) => ({
  Venta: num(venta),
  Costo: num(costo),
  Utilidad: num(Number(venta) - Number(costo)),
  "Margen %": pct(Number(venta) - Number(costo), venta),
});

// Margen agrupado por una columna (producto, categoría, marca, cajera).
const by =
  (
    header: string,
    key: Prisma.Sql,
    withGv = false,
    // Personas distintas con el mismo nombre no se funden: se agrupa también por id.
    groupId?: Prisma.Sql,
  ): ReportDef["run"] =>
  async (db, actor, range) =>
    (
      await db.$queryRaw`SELECT ${key} AS k, SUM(${units}) AS units, SUM(${line}) AS venta, SUM(${cost}) AS costo ${sold(actor, range, withGv)} GROUP BY 1${groupId ? Prisma.sql`, ${groupId}` : Prisma.empty} HAVING SUM(${units}) > 0 OR SUM(${cost}) > 0 ORDER BY venta DESC`
    ).map((r: any) => ({
      [header]: r.k,
      Unidades: num(r.units),
      ...money(r.venta, r.costo),
    }));

export const margen: Record<string, ReportDef> = {
  "margen-por-producto": {
    title: "Margen por producto",
    group: "Margen",
    margin: true,
    run: by("Producto", Prisma.sql`p.name`),
  },
  "margen-por-categoria": {
    title: "Margen por categoría",
    group: "Margen",
    margin: true,
    run: by("Categoría", Prisma.sql`c.name`),
  },
  // GV Makeup Studio y MacGen en la misma tienda (dueña, 20-oct): la
  // empresa sale de la categoría (las de GV empiezan por «GV »).
  "margen-por-empresa": {
    title: "Ventas y ganancia por empresa",
    group: "Margen",
    margin: true,
    // Producto: el nombre de la empresa y sin GV (negocio interno de la tienda).
    run: (db, actor, range, query) =>
      by(
        "Empresa",
        process.env.PRODUCT_TENANCY === "required"
          ? Prisma.sql`COALESCE(NULLIF((SELECT st.data->>'name' FROM "Settings" st WHERE st."tenantId"=s."tenantId" AND st.id=s."branchId" LIMIT 1), ''), 'Empresa')`
          : Prisma.sql`CASE WHEN c.name ILIKE 'GV %' THEN 'GV Makeup Studio' ELSE 'MacGen' END`,
        process.env.PRODUCT_TENANCY !== "required",
      )(db, actor, range, query),
  },
  "margen-por-marca": {
    title: "Margen por marca",
    group: "Margen",
    margin: true,
    run: by("Marca", Prisma.sql`p.brand`),
  },
  "margen-por-cajera": {
    title: "Margen por cajera",
    group: "Margen",
    margin: true,
    run: by(
      "Cajera",
      Prisma.sql`COALESCE(u.name, 'Sin cajera')`,
      false,
      Prisma.sql`s."sellerId"`,
    ),
  },
  "ventas-margen-bajo": {
    title: `Ventas con margen menor a ${MIN} %, por fecha de la venta`,
    group: "Margen",
    margin: true,
    run: async (db, actor, range) =>
      (
        await db.$queryRaw`SELECT s.number, to_char(${local(Prisma.sql`s."createdAt"`)}, 'YYYY-MM-DD HH24:MI') AS fecha, COALESCE(u.name, 'Sin cajera') AS cajera, SUM(${saleLine}) AS venta, SUM(${saleCost}) AS costo ${saleSold(actor, range)} GROUP BY s.id, s.number, s."createdAt", u.name HAVING SUM(${saleLine}) > 0 AND (SUM(${saleLine})-SUM(${saleCost}))/SUM(${saleLine}) < ${MIN / 100} ORDER BY s."createdAt"`
      ).map((r: any) => ({
        Factura: r.number,
        Fecha: r.fecha,
        Cajera: r.cajera,
        Total: num(r.venta),
        Costo: num(r.costo),
        Utilidad: num(Number(r.venta) - Number(r.costo)),
        "Margen %": pct(Number(r.venta) - Number(r.costo), r.venta),
      })),
  },
  "utilidad-bruta-por-mes": {
    title: "Utilidad bruta por mes",
    group: "Margen",
    margin: true,
    run: async (db, actor, range) =>
      (
        await db.$queryRaw`SELECT to_char(${local(Prisma.sql`l.at`)}, 'YYYY-MM') AS mes, COUNT(DISTINCT s.id) FILTER (WHERE l.sold)::int AS facturas, SUM(${line}) AS venta, SUM(${cost}) AS costo ${sold(actor, range)} GROUP BY 1 ORDER BY 1`
      ).map((r: any) => ({
        Mes: r.mes,
        Facturas: r.facturas,
        ...money(r.venta, r.costo),
      })),
  },
  "costo-vendido-vs-inventario": {
    title: "Costo de lo vendido vs valor del inventario",
    group: "Margen",
    margin: true,
    run: async (db, actor, range) => {
      const [[sale], [stock]] = await Promise.all([
        db.$queryRaw`SELECT COALESCE(SUM(${cost}),0) AS costo ${sold(actor, range)}`,
        // Igual que inventory-value: todos los almacenes, al costo promedio.
        db.$queryRaw`SELECT COALESCE(SUM(vs.qty*v."costAvg"),0) AS valor FROM "VariantStock" vs JOIN "Variant" v ON v.id=vs."variantId" WHERE v."branchId"=${actor.branchId} AND v.active`,
      ]);
      // Días del período hasta hoy, para no diluir con días que no llegan.
      const end = Math.min(+range.lte, Date.now());
      const days = Math.max(1, Math.ceil((end - +range.gte) / 86400000));
      const cogs = Number(sale.costo),
        value = Number(stock.valor),
        perDay = cogs / days;
      return [
        {
          "Costo de lo vendido": num(cogs),
          "Valor del inventario (costo)": num(value),
          "Días del período": days,
          "Costo vendido por día": num(perDay),
          "Días de cobertura": perDay ? Math.round(value / perDay) : null,
          "Inventario / costo vendido": cogs ? num(value / cogs) : null,
        },
      ];
    },
  },
  "precio-vendido-vs-lista": {
    title: "Precio promedio vendido vs precio de lista",
    group: "Margen",
    margin: true,
    run: async (db, actor, range) =>
      (
        await db.$queryRaw`SELECT p.name, v.sku, v.price, SUM(${units}) AS units, SUM(${line}) AS venta ${sold(actor, range)} GROUP BY p.name, v.sku, v.price HAVING SUM(${units}) > 0 OR SUM(${cost}) > 0 ORDER BY venta DESC`
      ).map((r: any) => {
        const avg = Number(r.venta) / Number(r.units);
        return {
          Producto: r.name,
          SKU: r.sku,
          Unidades: num(r.units),
          "Precio promedio vendido": num(avg),
          "Precio de lista": num(r.price),
          "Diferencia %": pct(avg - Number(r.price), r.price),
        };
      }),
  },
};

// Mismas cifras que el panel: venta y costo netos de devoluciones. El título
// sale también en la exportación, así que la aclaración viaja con el reporte.
for (const def of Object.values(margen)) def.title += " (neto de devoluciones)";
