import { tenantUnique } from "./tenant-context";
import { Controller, Get, Inject, Param, Query, Res } from "@nestjs/common";
import type { Response } from "express";
import ExcelJS from "exceljs";
import PDFDocument from "pdfkit";
import { Prisma } from "@prisma/client";
import { gvTotals, saleNotGvSql, saleNotGvWhere } from "./gv-scope";
import { netLinesSql, PART_TOTAL, RETURN_PARTS } from "./net-lines";
import {
  COUNT_CORRECTION_SQL,
  INVENTORY_LOSS_SQL,
  SUPPLIER_RETURN_SQL,
} from "./inventory";
import {
  formatMoney,
  businessDate,
  expiryDays,
  BUSINESS_TIME_ZONE,
  abc,
  money,
  d,
  margin,
  netProfit,
  averageTicket,
  can,
  bookedLineCosts,
  replayReturns,
  returnedAt,
  PAYMENT_GROUPS,
  z,
} from "@fitstore/shared";
import {
  Actor,
  CurrentUser,
  Database,
  Permit,
  bad,
  parse,
  uuid,
  safe,
  denied,
  canViewCashExpected,
  audit,
} from "./common";
import { ADMIN_ONLY_ALERT_TYPES, alertForActor } from "./alerts";
import { REPORTES } from "./reportes";
import {
  PRESENTACION,
  exportable,
  comprobarLimite,
  construirModelo,
  esFormato,
  nombreArchivo,
  puedeVerReporte,
} from "./reportes/export";
import { renderPdf } from "./reportes/export-pdf";
import { GUIA_REPORTES } from "./reportes/guia";
import { renderXlsx } from "./reportes/export-xlsx";
import { safeErrorSummary } from "./safe-log";

// Títulos en español de los PDF de los informes de siempre (salía «profit»),
// los mismos de la pantalla de Reportes.
const TITULOS: Record<string, string> = {
  sales: "Ventas detalladas",
  "monthly-consumption": "Consumo mensual",
  profit: "Utilidad por producto",
  "inventory-value": "Inventario valorizado",
  kardex: "Kardex",
  "low-stock": "Stock bajo y reposición",
  "no-movement": "Productos sin movimiento",
  expiring: "Lotes próximos a vencer",
  abc: "Clasificación ABC",
  expenses: "Gastos y presupuesto",
  "income-statement": "Estado de resultados",
  cash: "Cierres y diferencias",
  "by-seller": "Ventas por vendedor",
  "by-payment": "Ventas por método de pago",
  "ventas-categoria-forma-pago":
    "Ventas por categoría y forma de pago (% y monto)",
  "returns-discounts": "Devoluciones y descuentos",
  customers: "Mejores clientes",
  purchases: "Compras y cuentas por pagar",
};
// Reportes de Dinero que no miden ventas netas (cuadres, abonos, anuladas…).
const NOT_NET_SALES = [
  "descuadres",
  "entradas-cuenta",
  "diferencias-cuadre",
  "anulaciones",
  "devoluciones-producto",
  "envios-mensajero",
];

// PDF de los informes de siempre: encabezado de columnas una vez y filas con
// sus valores (antes cada fila repetía «Campo: valor»). Total solo donde sumar
// tiene sentido (utilidad por producto), con el margen de ese total.
export function pdfLines(rows: Record<string, unknown>[], withTotal: boolean) {
  if (!rows.length) return ["Sin datos en este período."];
  const keys = Object.keys(rows[0]);
  const lines = [
    keys.join(" | "),
    ...rows.map((r) => keys.map((k) => String(r[k] ?? "")).join(" | ")),
  ];
  if (withTotal) {
    const sum = (k: string) =>
      money(rows.reduce((t, r) => t.plus(Number(r[k]) || 0), d(0)));
    const total: Record<string, unknown> = { [keys[0]]: "Total" };
    for (const k of ["Ventas", "Costo", "Unidades", "Utilidad"])
      if (keys.includes(k)) total[k] = sum(k);
    if (keys.includes("Margen"))
      total.Margen = margin(total.Ventas as number, total.Costo as number);
    lines.push(keys.map((k) => String(total[k] ?? "")).join(" | "));
  }
  return lines;
}

// Acepta fecha sola («2026-11-19», se completa con el día entero en UTC-4) o
// fecha con hora («2026-11-19T00:00:00-04:00», se usa tal cual): Caja manda la
// segunda forma y pegarle otra hora la volvía inválida (auditoría A1).
// Auditoría de dinero (18-dic): una hora sin zona («2026-11-19T00:00:00») se
// lee en hora de Santo Domingo (UTC-4 todo el año, sin horario de verano),
// no en la del servidor; y un día que no existe en el calendario
// («2026-02-30») se rechaza como en incomeOptions, en vez de correrse al mes
// siguiente.
const withTime = (value: string, time: string) => {
  const m = /^(\d{4})-(\d{2})-(\d{2})(T.*)?$/.exec(value);
  if (!m) return new Date(value.includes("T") ? value : value + time);
  const [, y, mo, day, clock] = m;
  if (
    new Date(Date.UTC(+y, +mo - 1, +day)).toISOString().slice(0, 10) !==
    `${y}-${mo}-${day}`
  )
    return new Date(NaN);
  if (!clock) return new Date(value + time);
  return new Date(/(Z|[+-]\d{2}(:?\d{2})?)$/i.test(clock) ? value : value + "-04:00");
};
export function dateRange(query: Record<string, string>) {
  const from = query.from
    ? withTime(query.from, "T00:00:00-04:00")
    : new Date(Date.now() - 30 * 86400000);
  const to = query.to ? withTime(query.to, "T23:59:59.999-04:00") : new Date();
  if (!Number.isFinite(+from) || !Number.isFinite(+to))
    bad("Rango de fechas inválido.");
  if (from > to) bad("La fecha inicial es posterior a la final.");
  return { gte: from, lte: to };
}
// Prisma guarda DateTime como «timestamp sin zona» en UTC, pero un Date de JS
// llega al SQL crudo como timestamptz: al compararlo con la columna, PostgreSQL
// la convertiría con la zona horaria de la sesión y, en UTC-4, el período se
// corría cuatro horas respecto a los totales del ORM. Se compara con la hora
// UTC, que además deja usar el índice de la columna.
const utc = (date: Date) =>
  Prisma.sql`(${date}::timestamptz AT TIME ZONE 'UTC')`;
const sum = (rows: any[], field: string) =>
  money(rows.reduce((total, row) => total.plus(row[field] ?? 0), d(0)));
const group = (
  rows: any[],
  key: (row: any) => string,
  value: (row: any) => number,
) => {
  const result = new Map<string, number>();
  for (const row of rows) {
    const label = key(row);
    result.set(label, money(d(result.get(label) || 0).plus(value(row))));
  }
  return [...result]
    .map(([name, amount]) => ({ name, amount }))
    .sort((a, b) => b.amount - a.amount);
};

// Formas de pago en español para los informes (no los códigos internos).
const METHOD_NAME: Record<string, string> = {
  cash: "Efectivo",
  card: "Tarjeta",
  transfer: "Transferencia",
  credit: "Crédito",
  cod: "Contraentrega",
  credit_note: "Nota de crédito",
};
// Nombre de cada usuaria en vez de su código interno.
async function userNames(db: any, ids: (string | null | undefined)[]) {
  const list = [...new Set(ids.filter((id): id is string => !!id))];
  const users: { id: string; name: string }[] = list.length
    ? await db.user.findMany({
        where: { id: { in: list.filter((id) => /^[0-9a-f-]{36}$/i.test(id)) } },
        select: { id: true, name: true },
      })
    : [];
  return new Map(users.map((u) => [u.id, u.name]));
}
// PDF: los importes como RD$ #,###.00; cantidades, conteos y % tal cual.
const MONEY_KEY =
  /venta|monto|total|costo|precio|itbis|^desc|utilidad|ganancia|deuda|saldo|esperado|contado|diferencia|cobros_de|pendiente|pagado|ordenado|valor|presupuesto|efectivo|tarjeta|transferencia|crédito|contraentrega|devoluc|neto/i;
const NOT_MONEY_KEY =
  /%|cant|unidad|factura|días|stock|ticket|clientes|^(pagados|pendientes|cobros|compras|envíos)$/i;
// Columnas que en un reporte concreto son conteos aunque el nombre suene a dinero.
const COUNT_COLUMNS: Record<string, RegExp> = {
  "devoluciones-producto": /^devoluciones$/i,
  kardex: /^saldo$/i,
};
export function pdfValue(key: string, value: unknown, report = "") {
  const notMoney = COUNT_COLUMNS[report];
  return typeof value === "number" &&
    MONEY_KEY.test(key) &&
    !NOT_MONEY_KEY.test(key) &&
    !notMoney?.test(key)
    ? formatMoney(value)
    : String(value ?? "");
}

// PERF-informes: ningún informe carga todas las ventas del período. Con ~300
// ventas al día, el mes en curso (lo que abre Reportes) agotaba el montón de
// 256 MB de la API en Render. Los totales se agregan en PostgreSQL y lo que
// necesita la lógica de la API (costos contabilizados, devoluciones) se recorre
// por lotes con sólo las columnas necesarias; nunca comprobantes en base64.
const SALE_BATCH = 2000;
const RETURN_BATCH = 300;
// Listados que crecen con el historial: página en JSON y exportación por lotes.
export const LISTING_PAGE = { default: 500, max: 2000 };
export const EXPORT_LIMIT: Record<string, number> = { xlsx: 50000, pdf: 10000 };
// Utilidad y ABC: facturas que se recorren en un pedido (unos 4 meses).
export const PROFIT_LIMIT = 40000;
// Mismo filtro que `saleWhere`, en SQL sobre el alias «s».
function saleSql(
  actor: Actor,
  range: { gte: Date; lte: Date } | null,
  sellerId?: string,
  method?: string,
) {
  return Prisma.sql`s."branchId" = ${actor.branchId} AND s.status = 'completed' AND ${saleNotGvSql()}${range ? Prisma.sql` AND s."createdAt" >= ${utc(range.gte)} AND s."createdAt" <= ${utc(range.lte)}` : Prisma.empty}${sellerId ? Prisma.sql` AND s."sellerId" = ${sellerId}::uuid` : Prisma.empty}${method ? Prisma.sql` AND EXISTS (SELECT 1 FROM "Payment" pm WHERE pm."saleId" = s.id AND pm.method = ${method})` : Prisma.empty}`;
}
const addTo = (map: Map<string, any>, key: string, amount: unknown) =>
  map.set(key, (map.get(key) ?? d(0)).plus(amount as any));

// D-05: una sola definición de venta neta en todos los informes de ventas.
// Lo vendido en el período menos lo devuelto EN el período: la devolución cuenta
// en el período de su propia fecha (DECISIONES 13; cambiado el 18-dic, antes iba
// al período de la venta original, «opción A»), igual que «ingresos por día».
// Cada desglose descuenta la devolución en su propia dimensión: día de la
// devolución, vendedor y categoría de la venta original, y forma de pago (lo
// reembolsado con su método; lo que redujo la deuda, con el crédito o la
// contraentrega de la venta). Ver net-lines.ts para los informes por línea.
async function periodReturns(
  db: Database,
  actor: Actor,
  range: { gte: Date; lte: Date },
  sale?: Record<string, unknown>,
  cursor?: string,
) {
  // Por lotes (forEachPeriodReturn): sin cargar todas las del período.
  return db.saleReturn.findMany({
    where: {
      branchId: actor.branchId,
      createdAt: range,
      ...(sale ? { sale } : {}),
    },
    orderBy: { id: "asc" },
    take: RETURN_BATCH,
    ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
    include: {
      sale: {
        select: {
          sellerId: true,
          customerId: true,
          createdAt: true,
          payments: { select: { method: true, entryType: true } },
          items: {
            select: {
              id: true,
              qty: true,
              lineTotal: true,
              variant: {
                select: {
                  product: {
                    select: {
                      category: { select: { name: true, color: true } },
                    },
                  },
                },
              },
            },
          },
        },
      },
    },
  });
}
type PeriodReturn = Awaited<ReturnType<typeof periodReturns>>[number];
// Importe devuelto de cada forma de pago.
function returnedByMethod(r: PeriodReturn, includeRefund = true) {
  const parts: { method: string; amount: ReturnType<typeof d> }[] = [];
  if (includeRefund && d(r.refundAmount).gt(0))
    parts.push({ method: r.refundMethod, amount: d(r.refundAmount) });
  const debt = d(r.total).minus(r.refundAmount);
  if (debt.gt(0))
    parts.push({
      method:
        r.sale.payments.find(
          (p) =>
            p.entryType !== "installment" &&
            (p.method === "credit" || p.method === "cod"),
        )?.method ?? "credit",
      amount: debt,
    });
  return parts;
}
// Importe devuelto de cada categoría: lo registrado en cada parte o, en
// devoluciones antiguas sin ese dato, la proporción de la línea.
function returnedByCategory(r: PeriodReturn) {
  return (r.items as any[]).flatMap((part) => {
    const line = r.sale.items.find((i) => i.id === part.saleItemId);
    if (!line) return [];
    const amount =
      typeof part.total === "number"
        ? d(part.total)
        : d(line.lineTotal).times(part.qty).dividedBy(line.qty);
    return [{ category: line.variant.product.category, amount }];
  });
}
async function forEachPeriodReturn(
  db: Database,
  actor: Actor,
  range: { gte: Date; lte: Date },
  sale: Record<string, unknown> | undefined,
  visit: (r: PeriodReturn) => void,
) {
  for (let cursor: string | undefined; ;) {
    const page = await periodReturns(db, actor, range, sale, cursor);
    page.forEach(visit);
    if (page.length < RETURN_BATCH) return;
    cursor = page[page.length - 1].id;
  }
}
// P22: nombre visible de cada vendedora; si dos personas se llaman igual, la
// segunda sale con «(2)» para que no parezcan una sola.
export function sellerLabels(names: Map<string, string>, ids: string[]) {
  const seen = new Map<string, number>();
  const out = new Map<string, string>();
  for (const id of ids) {
    const name = names.get(id) ?? "(sin nombre)";
    const n = (seen.get(name) ?? 0) + 1;
    seen.set(name, n);
    out.set(id, n > 1 ? `${name} (${n})` : name);
  }
  return out;
}
// D-05 del dashboard: lo devuelto en el período por día, categoría, forma de
// pago (lo reembolsado en cajas ocultas no se desglosa) y vendedor.
async function returnedBreakdown(
  db: Database,
  actor: Actor,
  range: { gte: Date; lte: Date },
  hiddenOpenCashSessionIds: string[],
) {
  const days = new Map<string, any>(),
    categories = new Map<string, any>(),
    colors = new Map<string, string>(),
    methods = new Map<string, any>(),
    sellers = new Map<string, any>();
  await forEachPeriodReturn(db, actor, range, saleNotGvWhere, (r) => {
    addTo(days, businessDate(r.createdAt), r.total);
    for (const { category, amount } of returnedByCategory(r)) {
      addTo(categories, category.name, amount);
      if (!colors.has(category.name)) colors.set(category.name, category.color);
    }
    for (const m of returnedByMethod(
      r,
      !r.cashSessionId || !hiddenOpenCashSessionIds.includes(r.cashSessionId),
    ))
      addTo(methods, m.method, m.amount);
    addTo(sellers, r.sale.sellerId, r.total);
  });
  const list = (map: Map<string, any>) =>
    [...map].map(([key, amount]) => ({ key, amount }));
  return {
    days: list(days),
    categories: list(categories),
    colors,
    methods: list(methods),
    sellers: list(sellers),
  };
}
@Controller()
export class ReportsController {
  constructor(@Inject(Database) private db: Database) {}
  @Get("dashboard/summary")
  @Permit("reports:read")
  async dashboard(
    @Query() query: Record<string, string>,
    @CurrentUser() actor: Actor,
  ) {
    const range = dateRange(query);
    // GV es otra empresa: fuera de las cifras de Macgen, aparte en `gv`.
    const where = {
      branchId: actor.branchId,
      status: "completed",
      createdAt: range,
      ...saleNotGvWhere,
    };
    // Los mismos límites para los paneles en SQL crudo.
    const since = utc(range.gte),
      until = utc(range.lte);
    const priorYearStart = new Date(range.gte);
    priorYearStart.setUTCFullYear(priorYearStart.getUTCFullYear() - 1);
    const priorYearEnd = new Date(range.lte);
    priorYearEnd.setUTCFullYear(priorYearEnd.getUTCFullYear() - 1);
    const previousRange = {
      gte: new Date(+range.gte - (+range.lte - +range.gte)),
      lt: range.gte,
    };
    // El dashboard conserva los totales operativos, pero para quien no puede
    // ver el arqueo no desglosa cómo se cobraron ventas que todavía pertenecen
    // a cajas abiertas. De lo contrario `payments` revela el efectivo/tarjeta/
    // transferencia esperado antes del cierre.
    const hiddenOpenCashSessionIds = canViewCashExpected(actor)
      ? []
      : (
          await this.db.cashSession.findMany({
            where: { branchId: actor.branchId, closedAt: null },
            select: { id: true },
          })
        ).map((session) => session.id);
    const [
      sales,
      returns,
      expenses,
      previous,
      variants,
      alerts,
      daily,
      category,
      payments,
      top,
      sellers,
      priorYear,
      priorYearReturns,
      peakHours,
      previousReturns,
      collected,
      returned,
      inventoryLossRows,
      gv,
    ] = await Promise.all([
      this.db.sale.aggregate({
        where,
        _sum: { total: true, taxTotal: true, costTotal: true },
        _count: true,
      }),
      // DECISIONES 13: las devoluciones hechas en el período (por su fecha).
      this.db.saleReturn.aggregate({
        where: {
          branchId: actor.branchId,
          createdAt: range,
          sale: saleNotGvWhere,
        },
        _sum: { total: true, taxTotal: true, costTotal: true },
      }),
      this.db.expense.aggregate({
        where: { branchId: actor.branchId, voided: false, date: range },
        _sum: { amount: true },
      }),
      this.db.sale.aggregate({
        where: {
          branchId: actor.branchId,
          status: "completed",
          createdAt: previousRange,
          ...saleNotGvWhere,
        },
        _sum: { total: true },
      }),
      this.db.$queryRaw<
        any[]
      >`SELECT SUM(s.qty * v."costAvg") AS cost, SUM(s.qty * v.price) AS retail FROM "Variant" v JOIN "VariantStock" s ON s."variantId"=v.id JOIN "Warehouse" w ON w.id=s."warehouseId" AND w."branchId"=v."branchId" WHERE v."branchId"=${actor.branchId} AND v.active=true`,
      this.db.alert.findMany({
        where: {
          branchId: actor.branchId,
          status: { not: "resolved" },
          ...(!can(actor.permissions, "*")
            ? { type: { notIn: ADMIN_ONLY_ALERT_TYPES } }
            : {}),
        },
        orderBy: { createdAt: "desc" },
        take: 6,
      }),
      this.db.$queryRaw<
        any[]
      >`SELECT to_char(("createdAt" AT TIME ZONE 'UTC') AT TIME ZONE 'America/Santo_Domingo','YYYY-MM-DD') AS day, SUM(total) AS total FROM "Sale" s WHERE "branchId"=${actor.branchId} AND status='completed' AND ${saleNotGvSql()} AND "createdAt">=${since} AND "createdAt"<=${until} GROUP BY day ORDER BY day`,
      this.db.$queryRaw<
        any[]
      >`SELECT c.name,c.color,SUM(i."lineTotal") AS total FROM "SaleItem" i JOIN "Sale" s ON s.id=i."saleId" JOIN "Variant" v ON v.id=i."variantId" JOIN "Product" p ON p.id=v."productId" JOIN "Category" c ON c.id=p."categoryId" WHERE s."branchId"=${actor.branchId} AND s.status='completed' AND ${saleNotGvSql()} AND s."createdAt">=${since} AND s."createdAt"<=${until} GROUP BY c.name,c.color ORDER BY total DESC`,
      // Cómo se cobraron las ventas del período: el crédito es su propio
      // método y sus abonos no se suman otra vez (R9-dinero-9).
      this.db.payment.groupBy({
        by: ["method", "status"],
        where: {
          sale: where,
          entryType: { not: "installment" },
          ...(hiddenOpenCashSessionIds.length
            ? {
                OR: [
                  { cashSessionId: null },
                  { cashSessionId: { notIn: hiddenOpenCashSessionIds } },
                ],
              }
            : {}),
        },
        _sum: { amount: true, feeAmount: true },
      }),
      this.db.$queryRaw<
        any[]
      >`SELECT p.name,c.name AS category, SUM(l.qty) AS units,SUM(l."lineTotal") AS revenue FROM ${netLinesSql(actor.branchId, range)} l JOIN "Sale" s ON s.id=l."saleId" JOIN "Variant" v ON v.id=l."variantId" JOIN "Product" p ON p.id=v."productId" JOIN "Category" c ON c.id=p."categoryId" WHERE s."branchId"=${actor.branchId} AND s.status='completed' AND ${saleNotGvSql()} GROUP BY p.id,p.name,c.name ORDER BY revenue DESC LIMIT 10`,
      this.db.$queryRaw<
        any[]
      >`SELECT u.id,u.name,SUM(s.total) AS total FROM "Sale" s JOIN "User" u ON u.id=s."sellerId" WHERE s."branchId"=${actor.branchId} AND s.status='completed' AND ${saleNotGvSql()} AND s."createdAt">=${since} AND s."createdAt"<=${until} GROUP BY u.id,u.name ORDER BY total DESC`,
      this.db.sale.aggregate({
        where: {
          branchId: actor.branchId,
          status: "completed",
          createdAt: { gte: priorYearStart, lte: priorYearEnd },
          ...saleNotGvWhere,
        },
        _sum: { total: true },
      }),
      this.db.saleReturn.aggregate({
        where: {
          branchId: actor.branchId,
          createdAt: { gte: priorYearStart, lte: priorYearEnd },
          sale: saleNotGvWhere,
        },
        _sum: { total: true },
      }),
      this.db.$queryRaw<
        any[]
      >`SELECT EXTRACT(ISODOW FROM (("createdAt" AT TIME ZONE 'UTC') AT TIME ZONE 'America/Santo_Domingo'))::int AS day, EXTRACT(HOUR FROM (("createdAt" AT TIME ZONE 'UTC') AT TIME ZONE 'America/Santo_Domingo'))::int AS hour, COUNT(*)::int AS invoices, SUM(total) AS total FROM "Sale" s WHERE "branchId"=${actor.branchId} AND status='completed' AND ${saleNotGvSql()} AND "createdAt">=${since} AND "createdAt"<=${until} GROUP BY day,hour ORDER BY day,hour`,
      // La tendencia compara ingresos netos de devoluciones (R9-dinero-10).
      this.db.saleReturn.aggregate({
        where: {
          branchId: actor.branchId,
          createdAt: previousRange,
          sale: saleNotGvWhere,
        },
        _sum: { total: true },
      }),
      // Abonos cobrados en el período (fecha del abono, no de la venta): su
      // comisión bancaria es gasto del período en que entró (R9-dinero-9).
      this.db.payment.aggregate({
        where: {
          entryType: "installment",
          status: "ok",
          createdAt: range,
          sale: {
            branchId: actor.branchId,
            status: "completed",
            ...saleNotGvWhere,
          },
        },
        _sum: { feeAmount: true },
      }),
      returnedBreakdown(this.db, actor, range, hiddenOpenCashSessionIds),
      // M-5: mermas, ajustes, conteos y salidas de mercancía a costo.
      this.db.$queryRaw<
        any[]
      >`SELECT COALESCE(SUM(-m.qty * m."unitCost") FILTER (WHERE NOT (${Prisma.raw(COUNT_CORRECTION_SQL)})), 0) AS loss, COALESCE(SUM(-m.qty * m."unitCost") FILTER (WHERE ${Prisma.raw(COUNT_CORRECTION_SQL)}), 0) AS "countCorrections", COALESCE(SUM(-m.qty * m."unitCost") FILTER (WHERE ${Prisma.raw(SUPPLIER_RETURN_SQL)}), 0) AS "supplierReturns" FROM "InventoryMovement" m WHERE m."branchId"=${actor.branchId} AND m."createdAt">=${since} AND m."createdAt"<=${until} AND ${Prisma.raw(INVENTORY_LOSS_SQL)}`,
      gvTotals(this.db, actor, range),
    ]);
    // D-05: los desgloses descuentan las mismas devoluciones que «revenue».
    const netOf = <T>(
      rows: T[],
      key: (row: T) => string,
      value: (row: T) => unknown,
      returns: { key: string; amount: unknown }[],
    ) => {
      const out = new Map<string, ReturnType<typeof d>>();
      for (const row of rows)
        out.set(key(row), (out.get(key(row)) ?? d(0)).plus(value(row) as any));
      for (const r of returns)
        out.set(r.key, (out.get(r.key) ?? d(0)).minus(r.amount as any));
      return out;
    };
    const dailyNet = netOf(
      daily,
      (i) => i.day,
      (i) => i.total,
      returned.days,
    );
    const colors = new Map<string, string>();
    for (const c of category) colors.set(c.name, c.color);
    for (const [name, color] of returned.colors)
      if (!colors.has(name)) colors.set(name, color);
    const categoryNet = netOf(
      category,
      (i) => i.name,
      (i) => i.total,
      returned.categories,
    );
    const paymentsNet = netOf(
      payments,
      // N-4: una transferencia rechazada no se cobró; pasó a cuenta por cobrar.
      (p) => (p.status === "rejected" ? "credit" : p.method),
      (p) => p._sum.amount ?? 0,
      returned.methods,
    );
    // P22: por persona (id), no por nombre: dos usuarias con el mismo nombre
    // no se suman como una.
    const sellerIds = [
      ...new Set([
        ...returned.sellers.map((r) => r.key),
        ...sellers.map((i) => i.id),
      ]),
    ];
    const sellerNames = new Map<string, string>(
      (sellerIds.length
        ? await this.db.user.findMany({
            where: { id: { in: sellerIds } },
            select: { id: true, name: true },
          })
        : []
      ).map((u) => [u.id, u.name]),
    );
    const sellersNet = netOf(
      sellers,
      (i) => i.id,
      (i) => i.total,
      returned.sellers,
    );
    const sellerLabel = sellerLabels(sellerNames, [...sellersNet.keys()]);
    const byAmount = (a: { total: number }, b: { total: number }) =>
      b.total - a.total;
    const revenue = money(
        d(sales._sum.total ?? 0).minus(returns._sum.total ?? 0),
      ),
      tax = money(
        d(sales._sum.taxTotal ?? 0).minus(returns._sum.taxTotal ?? 0),
      ),
      net = money(d(revenue).minus(tax)),
      cost = money(
        d(sales._sum.costTotal ?? 0).minus(returns._sum.costTotal ?? 0),
      ),
      expense = Number(expenses._sum.amount ?? 0),
      inventoryLoss = money(inventoryLossRows?.[0]?.loss ?? 0),
      supplierReturns = money(inventoryLossRows?.[0]?.supplierReturns ?? 0),
      // Correcciones del conteo inicial del inventario: no son pérdida del mes.
      countCorrections = money(inventoryLossRows?.[0]?.countCorrections ?? 0),
      fees = money(
        payments.reduce(
          (a, p) => a.plus(p._sum.feeAmount ?? 0),
          d(collected._sum.feeAmount ?? 0),
        ),
      ),
      prior = money(
        d(previous._sum.total ?? 0).minus(previousReturns._sum.total ?? 0),
      );
    return safe(
      {
        revenue,
        previousYearRevenue: money(
          d(priorYear._sum.total ?? 0).minus(priorYearReturns._sum.total ?? 0),
        ),
        yearOverYear:
          Number(priorYear._sum.total ?? 0) -
            Number(priorYearReturns._sum.total ?? 0) >
          0
            ? money(
                (revenue /
                  (Number(priorYear._sum.total ?? 0) -
                    Number(priorYearReturns._sum.total ?? 0)) -
                  1) *
                  100,
              )
            : null,
        peakHours: peakHours.map((row) => ({
          ...row,
          total: Number(row.total),
        })),
        netSales: net,
        tax,
        costTotal: cost,
        // Ganancia bruta = ventas con ITBIS (netas de devoluciones) - costo, la
        // misma base del margen (#8); netProfit usa esa misma base.
        grossProfit: money(d(revenue).minus(cost)),
        // Regla de la dueña: ventas con ITBIS − costo; va con `margin` (S-01).
        profit: money(d(revenue).minus(cost)),
        expenses: expense,
        // M-5: lo que salió del inventario sin venta también es pérdida.
        inventoryLoss,
        // N-1: parte de lo anterior que salió como devolución a proveedor.
        supplierReturns,
        countCorrections,
        netProfit: money(
          d(netProfit(revenue, cost, expense, fees)).minus(inventoryLoss),
        ),
        // Margen de la dueña sobre lo cobrado, sin restar ITBIS (#8).
        margin: margin(revenue, cost),
        fees,
        invoices: sales._count,
        ticketAverage: averageTicket(revenue, sales._count),
        // Con un neto anterior en cero o negativo no hay base de comparación:
        // null («sin datos del período anterior»), nunca un «0 %» engañoso.
        trend: prior > 0 ? money(((revenue - prior) / prior) * 100) : null,
        inventoryCost: Number(variants[0]?.cost ?? 0),
        inventoryRetail: Number(variants[0]?.retail ?? 0),
        daily: [...dailyNet]
          .map(([day, total]) => ({ day, total: money(total) }))
          .sort((a, b) => a.day.localeCompare(b.day)),
        category: [...categoryNet]
          .map(([name, total]) => ({
            name,
            color: colors.get(name),
            total: money(total),
          }))
          .sort(byAmount),
        payments: [...paymentsNet].map(([name, amount]) => ({
          name,
          amount: money(amount),
        })),
        top: top.map((i) => ({
          ...i,
          units: Number(i.units),
          revenue: Number(i.revenue),
        })),
        sellers: [...sellersNet]
          .map(([id, total]) => ({
            name: sellerLabel.get(id) ?? id,
            total: money(total),
          }))
          // El orden SQL no define los empates; estabilizarlos también tras
          // descontar devoluciones evita que el ranking cambie entre lecturas.
          .sort(
            (a, b) =>
              byAmount(a, b) ||
              a.name.localeCompare(b.name, "es") ||
              (a.name < b.name ? -1 : a.name > b.name ? 1 : 0),
          ),
        alerts: alerts.map((alert) => alertForActor(alert, actor)),
        gv,
        from: range.gte,
        to: range.lte,
      },
      actor,
    );
  }
  // Ventas del año por mes (círculo del inicio): venta bruta (total vendido con
  // devoluciones descontadas), costo y ganancia = venta − costo (sin restar
  // ITBIS, regla de la dueña). Los meses sin ventas salen en cero.
  @Get("dashboard/year")
  @Permit("reports:read")
  async dashboardYear(
    @Query() query: Record<string, string>,
    @CurrentUser() actor: Actor,
  ) {
    const thisYear = Number(businessDate(new Date()).slice(0, 4));
    const year = query.year ? Number(query.year) : thisYear;
    if (!Number.isInteger(year) || year < 2020 || year > 2100)
      bad("Año inválido.");
    const since = utc(new Date(`${year}-01-01T00:00:00-04:00`));
    const until = utc(new Date(`${year}-12-31T23:59:59.999-04:00`));
    const month = Prisma.sql`EXTRACT(MONTH FROM (("createdAt" AT TIME ZONE 'UTC') AT TIME ZONE 'America/Santo_Domingo'))::int`;
    const [sales, returns] = (await Promise.all([
      this.db
        .$queryRaw`SELECT ${month} AS m, COUNT(*)::int AS invoices, SUM(total) AS revenue, SUM("costTotal") AS cost FROM "Sale" s WHERE "branchId"=${actor.branchId} AND status='completed' AND ${saleNotGvSql()} AND "createdAt">=${since} AND "createdAt"<=${until} GROUP BY m`,
      this.db
        // DECISIONES 13: cada devolución baja el mes en que se hizo.
        .$queryRaw`SELECT EXTRACT(MONTH FROM ((r."createdAt" AT TIME ZONE 'UTC') AT TIME ZONE 'America/Santo_Domingo'))::int AS m, SUM(r.total) AS revenue, SUM(r."costTotal") AS cost FROM "SaleReturn" r JOIN "Sale" s ON s.id=r."saleId" WHERE r."branchId"=${actor.branchId} AND ${saleNotGvSql()} AND r."createdAt">=${since} AND r."createdAt"<=${until} GROUP BY m`,
    ])) as any[][];
    const months = Array.from({ length: 12 }, (_, i) => {
      const sold = sales.find((r) => r.m === i + 1);
      const back = returns.find((r) => r.m === i + 1);
      const revenue = d(sold?.revenue ?? 0).minus(back?.revenue ?? 0);
      const cost = d(sold?.cost ?? 0).minus(back?.cost ?? 0);
      const profit = revenue.minus(cost);
      return {
        month: i + 1,
        invoices: Number(sold?.invoices ?? 0),
        revenue: money(revenue),
        cost: money(cost),
        profit: money(profit),
        margin: margin(revenue, cost),
      };
    });
    const revenue = months.reduce((a, m) => a + m.revenue, 0),
      profit = months.reduce((a, m) => a + m.profit, 0);
    return safe(
      {
        year,
        months,
        revenue: money(revenue),
        profit: money(profit),
        margin: margin(revenue, revenue - profit),
      },
      actor,
    );
  }
  // Desglose de un período (mes o fechas elegidas): por categoría, promedios
  // y las 10 variantes más vendidas por unidades. Se calcula en cada consulta,
  // así siempre está al día.
  @Get("dashboard/breakdown")
  @Permit("reports:read")
  async dashboardBreakdown(
    @Query() query: Record<string, string>,
    @CurrentUser() actor: Actor,
  ) {
    const range = dateRange(query);
    const since = utc(range.gte),
      until = utc(range.lte);
    // El asistente pide la lista completa (`top`, hasta 500); la pantalla, 10.
    const topLimit = Math.min(500, Math.max(1, Number.parseInt(query.top, 10) || 10));
    // DECISIONES 13 (18-dic): lo vendido en el período menos las partes de las
    // devoluciones HECHAS en el período (net-lines.ts), cada una en la
    // categoría y el producto de su línea original. El costo neto sigue al
    // evento: lo que volvió al stock vendible resta en el período de la
    // devolución; la merma no resta (igual que el año y el resumen).
    const nl = Prisma.sql`${netLinesSql(actor.branchId, range)} l JOIN "Sale" s ON s.id=l."saleId" JOIN "Variant" v ON v.id=l."variantId" JOIN "Product" p ON p.id=v."productId" JOIN "Category" c ON c.id=p."categoryId" WHERE s."branchId"=${actor.branchId} AND s.status='completed' AND ${saleNotGvSql()}`;
    const [categories, top, count, mix, ranked, gv] = (await Promise.all([
      this.db
        .$queryRaw`SELECT c.name, c.color, SUM(l."lineTotal") AS revenue, SUM(l.qty) AS units, SUM(l.cost) AS cost FROM ${nl} GROUP BY c.name,c.color ORDER BY revenue DESC`,
      this.db
        .$queryRaw`SELECT p.name, v.sku, SUM(l.qty) AS units, SUM(l."lineTotal") AS revenue, SUM(l.cost) AS cost FROM ${nl} GROUP BY p.name, v.sku HAVING SUM(l.qty) > 0 ORDER BY units DESC, revenue DESC LIMIT ${topLimit}`,
      this.db
        .$queryRaw`SELECT COUNT(*)::int AS invoices FROM "Sale" s WHERE s."branchId"=${actor.branchId} AND s.status='completed' AND ${saleNotGvSql()} AND s."createdAt">=${since} AND s."createdAt"<=${until}`,
      // Orden 18-oct: cómo se pagó cada categoría. Lo vendido de la categoría
      // en cada factura del período se reparte según la mezcla de pagos de esa
      // factura (el crédito pendiente se reconstruye sin lo que bajaron sus
      // devoluciones, que restan aparte). Lo devuelto en el período resta con
      // la forma de su devolución: el reembolso con su método y lo que redujo
      // la deuda como crédito.
      canViewCashExpected(actor)
        ? this.db
            .$queryRaw`WITH nl AS (SELECT l."saleId", l."returnId", l.sold, c.name, l."lineTotal" FROM ${nl}), cl AS (SELECT "saleId", name, SUM("lineTotal") AS rev FROM nl WHERE sold GROUP BY 1, 2), pk AS (SELECT p."saleId", CASE WHEN p.method='transfer' AND p.status='pending_verification' THEN 'transfer_pending' ELSE p.method END AS method, CASE WHEN p.method='transfer' THEN COALESCE(NULLIF(BTRIM(p.bank),''),'Sin banco') WHEN p.method='card' THEN NULLIF(BTRIM(p.bank),'') END AS bank, SUM(p.amount) AS amt FROM "Payment" p WHERE p."entryType"='sale' AND p.status<>'rejected' AND p.method NOT IN ('credit','cod') AND p."saleId" IN (SELECT "saleId" FROM cl) GROUP BY 1, 2, 3), cr AS (SELECT p."saleId", SUM(p.amount) AS amt FROM "Payment" p WHERE p."entryType"='sale' AND (p.status='rejected' OR p.method IN ('credit','cod')) AND p."saleId" IN (SELECT "saleId" FROM cl) GROUP BY 1), rd AS (SELECT r."saleId", SUM(r.total-r."refundAmount") AS debt FROM "SaleReturn" r WHERE r."saleId" IN (SELECT "saleId" FROM cr) GROUP BY 1), owed AS (SELECT cr."saleId", cr.amt, LEAST(cr.amt, s."creditBalance"+COALESCE(rd.debt,0)) AS open FROM cr JOIN "Sale" s ON s.id=cr."saleId" LEFT JOIN rd ON rd."saleId"=cr."saleId"), sp AS (SELECT "saleId", method, bank, amt FROM pk UNION ALL SELECT "saleId", 'credit', NULL::text, open FROM owed UNION ALL SELECT "saleId", 'credit_paid', NULL::text, amt-open FROM owed UNION ALL SELECT s.id, 'unrecorded', NULL::text, GREATEST(s.total-COALESCE((SELECT SUM(amt) FROM pk WHERE pk."saleId"=s.id),0)-COALESCE((SELECT amt FROM cr WHERE cr."saleId"=s.id),0), 0) FROM "Sale" s WHERE s.id IN (SELECT "saleId" FROM cl)), st AS (SELECT "saleId", SUM(amt) AS tot FROM sp GROUP BY "saleId"), rl AS (SELECT "returnId", name, SUM("lineTotal") AS rev FROM nl WHERE NOT sold GROUP BY 1, 2), mx AS (SELECT cl.name AS category, sp.method, sp.bank, cl.rev*sp.amt/NULLIF(st.tot,0) AS amount FROM cl JOIN sp ON sp."saleId"=cl."saleId" JOIN st ON st."saleId"=cl."saleId" WHERE sp.amt>0 UNION ALL SELECT rl.name, r."refundMethod", NULL::text, rl.rev*r."refundAmount"/NULLIF(r.total,0) FROM rl JOIN "SaleReturn" r ON r.id=rl."returnId" WHERE r."refundAmount">0 UNION ALL SELECT rl.name, 'credit', NULL::text, rl.rev*(r.total-r."refundAmount")/NULLIF(r.total,0) FROM rl JOIN "SaleReturn" r ON r.id=rl."returnId" WHERE r.total>r."refundAmount") SELECT category, method, bank, SUM(amount) AS amount FROM mx GROUP BY 1, 2, 3`
        : Promise.resolve(null),
      // Top 10 de cada categoría (la lista de categorías sale de los datos), por unidades y por monto.
      this.db
        .$queryRaw`WITH t AS (SELECT c.name AS category, p.name, v.sku, SUM(l.qty) AS units, SUM(l."lineTotal") AS revenue, SUM(l.cost) AS cost FROM ${nl} GROUP BY c.name, p.name, v.sku HAVING SUM(l.qty) > 0), r AS (SELECT t.*, ROW_NUMBER() OVER (PARTITION BY category ORDER BY units DESC, revenue DESC, sku) AS ru, ROW_NUMBER() OVER (PARTITION BY category ORDER BY revenue DESC, units DESC, sku) AS ra FROM t) SELECT * FROM r WHERE ru<=10 OR ra<=10`,
      gvTotals(this.db, actor, range),
    ])) as [
      any[],
      any[],
      any[],
      any[],
      any[],
      { total: number; count: number },
    ];
    // Devoluciones sin líneas (SaleReturn heredado, items vacíos) hechas en el
    // período: el desglose no las ve por línea, así que van en una fila propia.
    // Criterio único con el año y el resumen: cada devolución se atribuye al
    // período en que se hizo (DECISIONES 13, 18-dic). También bajan los cobros
    // por forma de reembolso.
    const legacyRows = (await this.db
      .$queryRaw`SELECT r."refundMethod" AS method, COALESCE(SUM(r.total),0) AS revenue, COALESCE(SUM(r."costTotal"),0) AS cost FROM "SaleReturn" r JOIN "Sale" s ON s.id=r."saleId" WHERE r."branchId"=${actor.branchId} AND ${saleNotGvSql()} AND r."createdAt">=${since} AND r."createdAt"<=${until} AND jsonb_typeof(r.items::jsonb)='array' AND jsonb_array_length(r.items::jsonb)=0 GROUP BY 1`) as any[];
    const legacyRevenue = legacyRows.reduce((a, r) => a.plus(r.revenue), d(0));
    const legacyCost = legacyRows.reduce((a, r) => a.plus(r.cost), d(0));
    const lines = [
      ...categories,
      ...(legacyRevenue.isZero()
        ? []
        : [
            {
              name: "Devoluciones sin detalle",
              color: "#94a3b8",
              revenue: legacyRevenue.negated(),
              cost: legacyCost.negated(),
              units: 0,
            },
          ]),
    ];
    // Días del período hasta hoy: el promedio diario no se diluye con días
    // que todavía no llegan.
    const last = new Date(Math.min(+range.lte, Date.now()));
    const dayMs = (iso: string) => Date.parse(iso + "T00:00:00Z");
    const days = Math.max(
      1,
      Math.round(
        (dayMs(businessDate(last)) - dayMs(businessDate(range.gte))) / 86400000,
      ) + 1,
    );
    const row = (r: any) => {
      const revenue = d(r.revenue ?? 0),
        cost = d(r.cost ?? 0),
        profit = revenue.minus(cost);
      return {
        revenue: money(revenue),
        units: Number(r.units ?? 0),
        cost: money(cost),
        profit: money(profit),
        margin: margin(revenue, cost),
      };
    };
    const total = row({
      revenue: lines.reduce((a, r) => a.plus(r.revenue ?? 0), d(0)),
      cost: lines.reduce((a, r) => a.plus(r.cost ?? 0), d(0)),
      units: lines.reduce((a, r) => a + Number(r.units ?? 0), 0),
    });
    const invoices = Number(count[0]?.invoices ?? 0);
    return safe(
      {
        from: range.gte,
        to: range.lte,
        days,
        invoices,
        ...total,
        averagePerDay: money(total.revenue / days),
        averageTicket: invoices ? money(total.revenue / invoices) : 0,
        // GV aparte: no entra en los totales de arriba.
        gv,
        categories: lines.map((r) => ({
          name: r.name,
          color: r.color,
          ...row(r),
        })),
        top: top.map((r) => ({ name: r.name, sku: r.sku, ...row(r) })),
        topByCategory: lines.map((c) => {
          const rows = ranked.filter((r) => r.category === c.name);
          const list = (key: string) =>
            rows
              .filter((r) => Number(r[key]) <= 10)
              .sort((a, b) => Number(a[key]) - Number(b[key]))
              .map((r) => ({ name: r.name, sku: r.sku, ...row(r) }));
          return {
            category: c.name,
            byUnits: list("ru"),
            byAmount: list("ra"),
          };
        }),
        // null: quien no ve el esperado de caja no ve la mezcla de pagos.
        payments: mix
          ? [
              ...mix.map((r: any) => ({
                category: r.category,
                method: r.method,
                bank: r.bank ?? null,
                amount: money(d(r.amount ?? 0)),
              })),
              ...legacyRows
                .filter((r) => !d(r.revenue).isZero())
                .map((r) => ({
                  category: "Devoluciones sin detalle",
                  method: r.method,
                  bank: null,
                  amount: money(d(r.revenue).negated()),
                })),
            ]
          : null,
      },
      actor,
    );
  }
  // Exportación a PDF o Excel: las mismas filas que la pantalla (def.run), con
  // los mismos permisos, límite de filas y auditoría de quién exportó qué.
  @Get("reports/:name/export")
  @Permit("reports:read")
  async reportExport(
    @Param("name") name: string,
    @Query() query: Record<string, string>,
    @CurrentUser() actor: Actor,
    @Res() res: Response,
  ) {
    const def = Object.hasOwn(REPORTES, name) ? REPORTES[name] : null;
    if (!def || !exportable(name))
      bad("Este reporte todavía no se puede exportar.");
    if (!esFormato(query.format)) bad("Formato no válido: usa pdf o xlsx.");
    if (!puedeVerReporte(def, actor.permissions)) denied();
    const range = dateRange(query);
    const settings = ((
      await this.db.settings.findUnique({ where: tenantUnique("id", actor.branchId) })
    )?.data ?? {}) as any;
    const rows = await def.run(this.db, actor, range, query);
    comprobarLimite(rows.length);
    const modelo = construirModelo({
      nombre: name,
      guia: GUIA_REPORTES[name],
      presentacion: PRESENTACION[name],
      titulo: def.title,
      filas: rows,
      negocio: settings.name ?? "",
      desde: range.gte,
      hasta: range.lte,
      generadoPor: actor.name,
      emitido: new Date().toLocaleString("es-DO", {
        timeZone: BUSINESS_TIME_ZONE,
        dateStyle: "long",
        timeStyle: "short",
      }),
    });
    const archivo =
      query.format === "xlsx"
        ? await renderXlsx(modelo)
        : await renderPdf(modelo);
    await audit(this.db, actor, "report.export", "Report", name, undefined, {
      format: query.format,
      from: query.from ?? null,
      to: query.to ?? null,
      rows: rows.length,
    });
    res.setHeader(
      "Content-Type",
      query.format === "xlsx"
        ? "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
        : "application/pdf",
    );
    res.setHeader(
      "Content-Disposition",
      `attachment; filename="${nombreArchivo(name, query.from, query.to, query.format)}"`,
    );
    // Datos de ventas, clientes o caja: sin caché compartida.
    res.setHeader("Cache-Control", "private, no-store");
    res.end(archivo);
  }
  // Lista de los 40 reportes que esta persona puede abrir.
  @Get("reportes")
  @Permit("reports:read")
  reportList(@CurrentUser() actor: Actor) {
    const margin = can(actor.permissions, "profit:read");
    return Object.entries(REPORTES)
      .filter(([, r]) => margin || !r.margin)
      .map(([name, r]) => ({
        name,
        title: r.title,
        group: r.group,
        exportable: exportable(name),
      }));
  }
  // «¿Qué es y cómo se lee?»: texto de la guía, solo lectura, mismo permiso.
  @Get("reportes/:name/guia")
  @Permit("reports:read")
  reportGuide(@Param("name") name: string, @CurrentUser() actor: Actor) {
    const def = Object.hasOwn(REPORTES, name) ? REPORTES[name] : null;
    if (!def || !exportable(name)) bad("Este reporte no tiene guía.");
    if (!puedeVerReporte(def, actor.permissions)) denied();
    const { queEs, paraQueSirve, comoSeLee } = GUIA_REPORTES[name];
    return { queEs, paraQueSirve, comoSeLee };
  }
  @Get("reports/:name")
  @Permit("reports:read")
  async report(
    @Param("name") name: string,
    @Query() query: Record<string, string>,
    @CurrentUser() actor: Actor,
    @Res() res: Response,
  ) {
    if (
      [
        "profit",
        "inventory-value",
        "abc",
        "income-statement",
        "purchases",
      ].includes(name) &&
      (actor.role === "seller" || !can(actor.permissions, "profit:read"))
    )
      denied();
    if (name === "cash" && !canViewCashExpected(actor)) denied();
    // NCF-05: el libro fiscal lleva el RNC/cédula del receptor; sólo administración.
    if (name === "fiscal" && !can(actor.permissions, "*")) denied();
    if (name === "by-payment" && !canViewCashExpected(actor)) {
      const openCashSession = await this.db.cashSession.findFirst({
        where: { branchId: actor.branchId, closedAt: null },
        select: { id: true },
      });
      if (openCashSession) denied();
    }
    const r40 = Object.hasOwn(REPORTES, name) ? REPORTES[name] : null;
    if (r40) {
      if (r40.margin && !can(actor.permissions, "profit:read")) denied();
      const range40 = dateRange(query);
      const settings = ((
        await this.db.settings.findUnique({ where: tenantUnique("id", actor.branchId) })
      )?.data ?? {}) as any;
      return sendStoreReport(
        res,
        {
          name,
          title: r40.title,
          group: r40.group,
          business: { name: settings.name ?? "" },
          from: range40.gte,
          to: range40.lte,
          printedAt: new Date(),
          note: NOT_NET_SALES.includes(name)
            ? ""
            : "Ventas netas: facturas vigentes menos devoluciones.",
          rows: await r40.run(this.db, actor, range40, query),
        },
        query.format,
      );
    }
    if (STORE_REPORTS.includes(name))
      return sendStoreReport(
        res,
        await storeReport(this.db, actor, name, query),
        query.format,
      );
    const range = dateRange(query);
    const saleWhere: any = {
      branchId: actor.branchId,
      status: "completed",
      createdAt: range,
      ...(query.sellerId ? { sellerId: parse(uuid, query.sellerId) } : {}),
      ...(query.method ? { payments: { some: { method: query.method } } } : {}),
      // GV es otra empresa: sus ventas no entran en estos informes de Macgen.
      ...saleNotGvWhere,
    };
    // Filtro de la venta original para las devoluciones hechas en el período
    // (DECISIONES 13: cuentan por su fecha, sea cual sea la de la venta).
    const { createdAt: _saleDate, ...returnSaleWhere } = saleWhere;
    if (query.categoryId) parse(uuid, query.categoryId);
    // El catálogo completo sólo para los informes de inventario.
    const variants = [
      "inventory-value",
      "low-stock",
      "expiring",
      "no-movement",
    ].includes(name)
      ? await this.db.variant.findMany({
          where: {
            branchId: actor.branchId,
            active: true,
            ...(query.categoryId
              ? { product: { categoryId: parse(uuid, query.categoryId) } }
              : {}),
          },
          include: {
            product: { include: { category: true } },
            lots: { where: { qty: { gt: 0 } } },
            warehouseStocks: { include: { warehouse: true } },
          },
        })
      : [];
    const baseVariants = variants.map((v) => ({
      SKU: v.sku,
      Producto: v.product.name,
      Categoría: v.product.category.name,
      Stock: Number(v.stock),
      Costo: Number(v.costAvg),
      Precio: Number(v.price),
      Casa: Number(
        v.warehouseStocks
          .filter((s) => s.warehouse.kind === "home")
          .reduce((sum, s) => sum.plus(s.qty), d(0)),
      ),
      Total: Number(
        v.warehouseStocks.reduce((sum, s) => sum.plus(s.qty), d(0)),
      ),
      Valor: money(
        v.warehouseStocks
          .reduce((sum, s) => sum.plus(s.qty), d(0))
          .times(v.costAvg),
      ),
    }));
    let rows: any[] = [];
    if (name === "inventory-value") rows = baseVariants;
    else if (name === "low-stock")
      rows = baseVariants
        .filter((v, i) => v.Stock <= Number(variants[i].product.minStock))
        .map((v) => ({ ...v, Sugerido: Math.max(0, 20 - v.Stock) }));
    else if (name === "expiring")
      rows = variants.flatMap((v) =>
        v.lots
          .filter(
            (l) =>
              l.expiryDate &&
              expiryDays(l.expiryDate) <= Number(query.days ?? 60),
          )
          .map((l) => ({
            SKU: v.sku,
            Producto: v.product.name,
            Lote: l.lotNumber,
            Vencimiento: l.expiryDate ? businessDate(l.expiryDate) : "",
            Cantidad: Number(l.qty),
          })),
      );
    else if (name === "expenses")
      rows = (
        await this.db.expense.findMany({
          where: { branchId: actor.branchId, voided: false, date: range },
          include: { category: true },
        })
      ).map((e) => ({
        Fecha: e.date.toLocaleDateString("en-CA", {
          timeZone: BUSINESS_TIME_ZONE,
        }),
        Categoría: e.category.name,
        Descripción: e.description,
        NCF: e.ncf ?? "",
        ITBIS: e.itbis === null ? "" : Number(e.itbis),
        Monto: Number(e.amount),
        Presupuesto: Number(e.category.monthlyBudget),
      }));
    else if (name === "cash") {
      const sessions = await this.db.cashSession.findMany({
        where: { branchId: actor.branchId, openedAt: range },
      });
      const names = await userNames(
        this.db,
        sessions.map((s) => s.userId),
      );
      rows = sessions.map((s) => ({
        Fecha: s.openedAt.toLocaleString("es-DO", {
          timeZone: BUSINESS_TIME_ZONE,
        }),
        Usuario: names.get(s.userId) ?? s.userId,
        Estado: s.closedAt ? "Cerrada" : "Abierta",
        Esperado: Number(s.expectedCash ?? 0),
        Contado: Number(s.countedCash ?? 0),
        Diferencia_efectivo: Number(s.differenceCash ?? 0),
        Diferencia_tarjeta: Number(s.differenceCard ?? 0),
        Diferencia_transferencia: Number(s.differenceTransfer ?? 0),
      }));
    } else if (name === "income-statement") {
      const summary: any = await this.dashboard(query, actor);
      rows = [
        { Concepto: "Ventas sin ITBIS", Monto: summary.netSales },
        { Concepto: "Costo de lo vendido", Monto: summary.costTotal },
        {
          Concepto: "Ganancia bruta (ventas con ITBIS − costo)",
          Monto: summary.grossProfit,
        },
        { Concepto: "Gastos", Monto: summary.expenses },
        { Concepto: "Comisiones bancarias", Monto: summary.fees },
        {
          Concepto:
            "Mermas, ajustes y devoluciones a proveedor de inventario (a costo)",
          Monto: summary.inventoryLoss,
        },
        { Concepto: "Ganancia neta", Monto: summary.netProfit },
      ];
    } else if (name === "purchases") {
      // Compras = lo recibido/facturado y aceptado (total de cada recepción:
      // líneas al costo real, flete e impuestos), con o sin orden. La orden es
      // un compromiso y se muestra aparte; nunca se suma a la deuda (R4-04).
      // Recepciones sin proveedor o sin total quedan "sin conciliar" (R4-02).
      const [orders, receipts, payments] = await Promise.all([
        this.db.purchaseOrder.findMany({
          where: { branchId: actor.branchId, createdAt: range },
        }),
        this.db.goodsReceipt.findMany({
          where: { branchId: actor.branchId, createdAt: range },
          include: { order: { select: { supplierId: true } } },
        }),
        this.db.supplierPayment.findMany({
          where: { branchId: actor.branchId, createdAt: range },
        }),
      ]);
      const suppliers = await this.db.supplier.findMany({
        where: { branchId: actor.branchId },
      });
      const supplierOf = (r: (typeof receipts)[number]) =>
        r.supplierId ?? r.order?.supplierId ?? null;
      rows = suppliers.map((s) => {
        const own = receipts.filter((r) => supplierOf(r) === s.id);
        const bought = d(
          sum(
            own.filter((r) => r.total != null),
            "total",
          ),
        );
        const paid = sum(
          payments.filter((p) => p.supplierId === s.id),
          "amount",
        );
        return {
          Proveedor: s.name,
          Ordenado: sum(
            orders.filter((o) => o.supplierId === s.id),
            "total",
          ),
          Compras: money(bought),
          Pagado: paid,
          Pendiente: money(bought.minus(paid)),
          Sin_conciliar: own.filter((r) => r.total == null).length,
        };
      });
      const orphan = receipts.filter((r) => !supplierOf(r)).length;
      if (orphan)
        rows.push({
          Proveedor: "Recepciones sin proveedor (conciliar)",
          Ordenado: 0,
          Compras: 0,
          Pagado: 0,
          Pendiente: 0,
          Sin_conciliar: orphan,
        });
    } else if (name === "no-movement") {
      const last = await this.db.saleItem.groupBy({
        by: ["variantId"],
        where: {
          sale: {
            branchId: actor.branchId,
            status: "completed",
            createdAt: {
              gte: new Date(Date.now() - Number(query.days ?? 60) * 86400000),
            },
          },
        },
        _count: true,
      });
      rows = baseVariants.filter(
        (v, i) =>
          v.Stock > 0 && !last.some((l) => l.variantId === variants[i].id),
      );
    } else if (LISTINGS.includes(name))
      return sendListing(
        res,
        name,
        query,
        actor,
        range,
        listing(this.db, name, actor, range, saleWhere),
      );
    else {
      // Informes de ventas: agregados en PostgreSQL o recorridos por lotes,
      // nunca todas las ventas del período en memoria (PERF-informes).
      const sellerId = saleWhere.sellerId as string | undefined;
      const filter = saleSql(actor, range, sellerId, query.method);
      // Lo mismo sin la fecha de la venta: con net-lines.ts, cada línea vendida
      // o devuelta ya viene del período por la fecha de su evento.
      const netFilter = saleSql(actor, null, sellerId, query.method);
      const inCategory = query.categoryId
        ? Prisma.sql` AND p."categoryId"::text = ${query.categoryId}`
        : Prisma.empty;
      // Orden de aparición de cada grupo (la venta más reciente primero), como
      // cuando se recorrían las ventas: decide los empates de `group`.
      if (name === "monthly-consumption")
        rows = group(
          await this.db.$queryRaw<
            any[]
          >`SELECT to_char((l.at AT TIME ZONE 'UTC') AT TIME ZONE 'America/Santo_Domingo','YYYY-MM') AS month, p.name, SUM(l.qty) AS units FROM ${netLinesSql(actor.branchId, range)} l JOIN "Sale" s ON s.id = l."saleId" JOIN "Variant" v ON v.id = l."variantId" JOIN "Product" p ON p.id = v."productId" WHERE ${netFilter}${inCategory} GROUP BY 1, 2 ORDER BY MAX(l.at) DESC`,
          (i) => i.month + " · " + i.name,
          (i) => Number(i.units),
        ).map((g) => ({ Mes_Producto: g.name, Unidades: g.amount }));
      else if (name === "by-seller") {
        const sold = await this.db.$queryRaw<
          { seller: string; total: unknown }[]
        >`SELECT s."sellerId" AS seller, SUM(s.total) AS total FROM "Sale" s WHERE ${filter} GROUP BY 1 ORDER BY MAX(s."createdAt") DESC`;
        // D-05: neto de las devoluciones del período, como el dashboard.
        const returned = new Map<string, any>();
        await forEachPeriodReturn(this.db, actor, range, returnSaleWhere, (r) =>
          addTo(returned, r.sale.sellerId, r.total),
        );
        const ids = [
          ...new Set([...sold.map((s) => s.seller), ...returned.keys()]),
        ];
        const users = new Map(
          (ids.length
            ? await this.db.user.findMany({
                where: { id: { in: ids } },
                select: { id: true, name: true },
              })
            : []
          ).map((u) => [u.id, u.name]),
        );
        rows = group(
          [
            ...sold,
            ...[...returned].map(([seller, total]) => ({
              seller,
              total: d(total).negated(),
            })),
          ],
          (s) => users.get(s.seller) || s.seller,
          (s) => Number(s.total),
        ).map((g) => ({ Vendedor: g.name, Ventas: g.amount }));
      } else if (name === "by-payment") {
        // Dos columnas que no se suman entre sí (R9-dinero-9). Ventas: cómo se
        // cobraron las facturas del período, con el crédito como método
        // propio; su suma es la venta neta (D-05). Cobros de crédito: abonos verificados
        // por la fecha en que entraron, aunque la venta sea de otro período.
        const [sold, collected] = await Promise.all([
          this.db.$queryRaw<
            { method: string; amount: unknown }[]
          >`SELECT CASE WHEN p.status = 'rejected' THEN 'credit' ELSE p.method END AS method, SUM(p.amount) AS amount FROM "Payment" p JOIN "Sale" s ON s.id = p."saleId" WHERE ${filter} AND p."entryType" <> 'installment' GROUP BY 1 ORDER BY MAX(s."createdAt") DESC`,
          this.db.payment.groupBy({
            by: ["method"],
            where: {
              entryType: "installment",
              status: "ok",
              createdAt: range,
              ...(query.method ? { method: query.method } : {}),
              sale: {
                branchId: actor.branchId,
                status: "completed",
                ...(sellerId ? { sellerId } : {}),
              },
            },
            _sum: { amount: true },
          }),
        ]);
        const methods = new Map<
          string,
          { sold: ReturnType<typeof d>; collected: ReturnType<typeof d> }
        >();
        const of = (method: string) => {
          if (!methods.has(method))
            methods.set(method, { sold: d(0), collected: d(0) });
          return methods.get(method)!;
        };
        for (const p of sold)
          of(p.method).sold = of(p.method).sold.plus(p.amount as any);
        // D-05: Ventas es neto de las devoluciones del período, como el
        // dashboard: lo reembolsado se descuenta de su método.
        await forEachPeriodReturn(
          this.db,
          actor,
          range,
          returnSaleWhere,
          (r) => {
            for (const m of returnedByMethod(r))
              of(m.method).sold = of(m.method).sold.minus(m.amount);
          },
        );
        for (const p of collected)
          of(p.method).collected = of(p.method).collected.plus(
            p._sum.amount ?? 0,
          );
        rows = [...methods]
          .map(([method, m]) => ({
            Método: METHOD_NAME[method] ?? method,
            Ventas: money(m.sold),
            Cobros_de_crédito: money(m.collected),
          }))
          .sort(
            (a, b) =>
              b.Ventas + b.Cobros_de_crédito - (a.Ventas + a.Cobros_de_crédito),
          );
      } else if (name === "profit" || name === "abc") {
        const grouped = new Map<string, any>();
        const rowOf = (variant: {
          productId: string;
          product: { name: string; category: { name: string } };
        }) =>
          grouped.get(variant.productId) ?? {
            Producto: variant.product.name,
            Categoría: variant.product.category.name,
            Costo: 0,
            Unidades: 0,
          };
        const lineSelect = {
          select: {
            id: true,
            qty: true,
            unitCost: true,
            variantId: true,
            stockAllocations: true,
            lineTotal: true,
            tax: true,
            variant: {
              select: {
                productId: true,
                product: {
                  select: {
                    name: true,
                    categoryId: true,
                    category: { select: { name: true } },
                  },
                },
              },
            },
          },
          orderBy: { id: "asc" as const },
        };
        // Lo contabilizado por línea: el costo redondeado de cada una o, en
        // ventas anteriores a la ronda 7 final, Sale.costTotal repartido. Se
        // reparte sobre todas las líneas de la venta, antes de filtrar por
        // categoría, para que cuadre con el dashboard (R9-dinero-7).
        // El costo contabilizado se calcula venta por venta en la API: con
        // un período muy largo la respuesta tardaría más que el plazo del
        // proxy (60 s en Render). Se avisa antes de empezar.
        const [{ invoices }] = await this.db.$queryRaw<
          { invoices: number }[]
        >`SELECT COUNT(*)::int AS invoices FROM "Sale" s WHERE ${filter}`;
        if (invoices > PROFIT_LIMIT)
          bad(
            `El período tiene ${count(invoices)} facturas y la utilidad por producto se calcula con hasta ${count(PROFIT_LIMIT)}. Selecciona un período más corto.`,
          );
        // Lotes de ventas con sus líneas en una consulta plana; el lote
        // siguiente se pide mientras se procesa el actual.
        const salesBatch = (cursor?: { at: Date; id: string }) => {
          const batch = this.db.$queryRaw<
            any[]
          >`WITH b AS (SELECT s.id, s."costTotal", s."createdAt" FROM "Sale" s WHERE ${filter}${cursor ? Prisma.sql` AND (s."createdAt", s.id) < (${utc(cursor.at)}, ${cursor.id}::uuid)` : Prisma.empty} ORDER BY s."createdAt" DESC, s.id DESC LIMIT ${SALE_BATCH}) SELECT b.id AS "saleId", b."costTotal", b."createdAt", i.id, i.qty, i."unitCost", i."variantId", i."stockAllocations", i."lineTotal" - i.tax AS net, i."lineTotal" AS gross, v."productId", p.name, p."categoryId"::text AS "categoryId", c.name AS category FROM b LEFT JOIN "SaleItem" i ON i."saleId" = b.id LEFT JOIN "Variant" v ON v.id = i."variantId" LEFT JOIN "Product" p ON p.id = v."productId" LEFT JOIN "Category" c ON c.id = p."categoryId" ORDER BY b."createdAt" DESC, b.id DESC, i.id`;
          // Si el lote en curso falla, este no queda como rechazo sin atender.
          batch.catch(() => undefined);
          return batch;
        };
        for (let next: Promise<any[]> | undefined = salesBatch(); next;) {
          const lines: any[] = await next;
          const sales: { costTotal: unknown; items: any[] }[] = [];
          let last: string | undefined;
          for (const l of lines) {
            if (l.saleId !== last)
              sales.push({ costTotal: l.costTotal, items: [] });
            last = l.saleId;
            if (l.id)
              sales[sales.length - 1].items.push({
                id: l.id,
                qty: l.qty,
                unitCost: l.unitCost,
                variantId: l.variantId,
                stockAllocations: l.stockAllocations,
                net: l.net,
                gross: l.gross,
                variant: {
                  productId: l.productId,
                  product: {
                    name: l.name,
                    categoryId: l.categoryId,
                    category: { name: l.category },
                  },
                },
              });
          }
          const end: any = lines[lines.length - 1];
          next =
            sales.length < SALE_BATCH
              ? undefined
              : salesBatch({ at: end.createdAt, id: end.saleId });
          for (const s of sales) {
            const booked = bookedLineCosts(s as any);
            for (const i of s.items) {
              if (
                query.categoryId &&
                i.variant.product.categoryId !== query.categoryId
              )
                continue;
              const row = rowOf(i.variant);
              // Sin redondear hasta el final: ventas y devoluciones parciales se
              // compensan exactamente.
              row.gross = d(row.gross ?? 0).plus(i.gross);
              row.Costo = d(row.Costo).plus(booked.get(i.id)!);
              row.Unidades += Number(i.qty);
              grouped.set(i.variant.productId, row);
            }
          }
        }
        // Lo que contabilizó cada parte de cada devolución (R8-02, R9-dinero-1,
        // R9-dinero-6): el costo guardado desde la ronda 8 o, antes, el
        // reconstruido con todas las devoluciones de la venta, también las de
        // otros períodos. Se calcula al leer, así que es idempotente.
        const histories = new Map<string, ReturnType<typeof replayReturns>>();
        // Devoluciones heredadas sin líneas (items vacío): no se ven por línea,
        // pero el dashboard sí las descuenta; van en una fila propia (igual que
        // el desglose del mes) para que Ventas, Costo y Utilidad cuadren.
        let legacyTotal = d(0),
          legacyCost = d(0);
        for (let cursor: string | undefined; ;) {
          const page = await this.db.saleReturn.findMany({
            // DECISIONES 13: las devoluciones hechas en el período.
            where: {
              branchId: actor.branchId,
              createdAt: range,
              sale: returnSaleWhere,
            },
            orderBy: { id: "asc" },
            take: RETURN_BATCH,
            ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
            select: {
              id: true,
              saleId: true,
              items: true,
              total: true,
              costTotal: true,
              sale: {
                select: {
                  costTotal: true,
                  items: lineSelect,
                  returns: {
                    select: {
                      id: true,
                      number: true,
                      createdAt: true,
                      costTotal: true,
                      items: true,
                    },
                  },
                },
              },
            },
          });
          for (const returned of page) {
            const history =
              histories.get(returned.saleId) ??
              replayReturns(returned.sale, returned.sale.returns);
            histories.set(returned.saleId, history);
            if (Array.isArray(returned.items) && !returned.items.length) {
              legacyTotal = legacyTotal.plus(returned.total);
              legacyCost = legacyCost.plus(returned.costTotal);
            }
            (returned.items as any[]).forEach((part, n) => {
              const found = history.parts.get(returned.id + "#" + n);
              const line = found
                ? returned.sale.items.find((i) => i.id === found.line.id)
                : undefined;
              if (
                !found ||
                !line ||
                (query.categoryId &&
                  line.variant.product.categoryId !== query.categoryId)
              )
                return;
              const row = rowOf(line.variant);
              // Venta devuelta con ITBIS: lo registrado en la parte desde
              // R9-dinero-2; antes, el mismo redondeo acumulado de la línea.
              const after = found.before.plus(part.qty);
              const back = (value: ReturnType<typeof d>) =>
                returnedAt(value, line.qty, after).minus(
                  returnedAt(value, line.qty, found.before),
                );
              row.gross = d(row.gross ?? 0).minus(
                typeof part.total === "number"
                  ? d(part.total)
                  : back(d(line.lineTotal)),
              );
              if (found.restock) row.Costo = d(row.Costo).minus(found.cost);
              row.Unidades -= Number(part.qty);
              grouped.set(line.variant.productId, row);
            });
          }
          if (page.length < RETURN_BATCH) break;
          cursor = page[page.length - 1].id;
        }
        // Sin categoría: con filtro de categoría no aplica. Y «abc» no clasifica restas.
        if (
          name === "profit" &&
          !query.categoryId &&
          (!legacyTotal.isZero() || !legacyCost.isZero())
        )
          grouped.set("legacy-returns", {
            Producto: "Devoluciones sin detalle",
            Categoría: "—",
            Ventas: d(0),
            gross: legacyTotal.negated(),
            Costo: legacyCost.negated(),
            Unidades: 0,
          });
        rows = [...grouped.values()].map(({ gross, ...i }) => {
          // Regla de la dueña (#8): venta con ITBIS, utilidad = venta − costo y
          // margen sobre esa venta, como «Margen por producto» y el panel.
          // Antes Ventas/Utilidad iban sin ITBIS y el margen no cuadraba (S-02).
          const Ventas = money(gross ?? 0),
            Costo = money(i.Costo);
          return {
            ...i,
            Ventas,
            Costo,
            Utilidad: money(d(Ventas).minus(Costo)),
            // Una sola fórmula (A1, regla de la dueña): Ventas es lo cobrado con
            // ITBIS; Utilidad y Margen salen de ahí, como el Resumen.
            Margen: margin(Ventas, Costo),
          };
        });
        if (name === "abc")
          rows = abc(rows.map((i) => ({ ...i, revenue: i.Ventas }))).map(
            ({ revenue: _revenue, ...i }) => ({ ...i, Clasificación: i.class }),
          );
      } else if (name === "customers") {
        const totals = await this.db.$queryRaw<
          { customer: string | null; total: unknown }[]
        >`SELECT s."customerId" AS customer, SUM(s.total) AS total FROM "Sale" s WHERE ${filter} GROUP BY 1 ORDER BY MAX(s."createdAt") DESC`;
        // D-05: neto de las devoluciones del período, como «by-seller».
        const back = new Map<string, any>();
        await forEachPeriodReturn(this.db, actor, range, returnSaleWhere, (r) =>
          addTo(back, r.sale.customerId ?? "", r.total),
        );
        for (const [customer, total] of back)
          totals.push({
            customer: customer || null,
            total: d(total).negated(),
          });
        const ids = totals.flatMap((t) => (t.customer ? [t.customer] : []));
        const names = new Map(
          (ids.length
            ? await this.db.customer.findMany({
                where: { branchId: actor.branchId, id: { in: ids } },
                select: { id: true, name: true },
              })
            : []
          ).map((c) => [c.id, c.name]),
        );
        rows = group(
          totals,
          (t) => (t.customer && names.get(t.customer)) || "Consumidor final",
          (t) => Number(t.total),
        ).map((g) => ({ Cliente: g.name, Ventas: g.amount }));
      } else bad("Reporte no disponible.");
    }
    rows = safe(rows, actor);
    if (query.format === "xlsx") {
      const book = new ExcelJS.Workbook();
      const sheet = book.addWorksheet(name.slice(0, 31));
      const keys = Object.keys(rows[0] || { Resultado: "" });
      sheet.columns = keys.map((k) => ({ header: k, key: k, width: 24 }));
      sheet.addRows(rows);
      sheet.getRow(1).font = { bold: true, color: { argb: "FFFFFFFF" } };
      sheet.getRow(1).fill = {
        type: "pattern",
        pattern: "solid",
        fgColor: { argb: "FF7C3AED" },
      };
      res.setHeader(
        "Content-Type",
        "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      );
      res.setHeader(
        "Content-Disposition",
        `attachment; filename="nexora-${name}.xlsx"`,
      );
      res.end(Buffer.from(await book.xlsx.writeBuffer()));
      return;
    }
    if (query.format === "pdf") {
      res.setHeader("Content-Type", "application/pdf");
      res.setHeader(
        "Content-Disposition",
        `attachment; filename="nexora-${name}.pdf"`,
      );
      const doc = new PDFDocument({
        size: "A4",
        layout: "landscape",
        margin: 32,
      });
      doc.pipe(res);
      doc
        .fontSize(18)
        .text("Norexos · " + (TITULOS[name] ?? name))
        .fontSize(9)
        .text(
          range.gte.toLocaleDateString("en-CA", {
            timeZone: BUSINESS_TIME_ZONE,
          }) +
            " / " +
            range.lte.toLocaleDateString("en-CA", {
              timeZone: BUSINESS_TIME_ZONE,
            }),
        )
        .moveDown();
      for (const line of pdfLines(rows, name === "profit")) doc.text(line);
      doc.end();
      return;
    }
    return res.json({ name, rows, from: range.gte, to: range.lte });
  }
  @Get("sales/mine/:period")
  @Permit("sale:write")
  mine(@Param("period") period: string, @CurrentUser() actor: Actor) {
    return mySales(this.db, actor, parse(z.enum(["today", "week"]), period));
  }
}

/** «Mis ventas de hoy / de la semana»: lo vendido por quien pregunta, neto
 * de las devoluciones del período (igual que el dashboard, D-05), sin costos. */
export async function mySales(
  db: Database,
  actor: Actor,
  period: "today" | "week" = "today",
  now = new Date(),
) {
  const day = businessDate(now);
  // La semana empieza el lunes; la fecha del negocio se trata como UTC.
  const from =
    period === "week"
      ? new Date(
          +new Date(day + "T00:00:00Z") -
            ((new Date(day + "T00:00:00Z").getUTCDay() + 6) % 7) * 86400000,
        )
          .toISOString()
          .slice(0, 10)
      : day;
  const range = {
    gte: new Date(from + "T00:00:00-04:00"),
    lte: new Date(day + "T23:59:59.999-04:00"),
  };
  const where = {
    branchId: actor.branchId,
    sellerId: actor.id,
    status: "completed",
    createdAt: range,
  };
  // Arqueo ciego, igual que el dashboard: sin privilegio de caja no se
  // desglosa lo cobrado en cajas todavía abiertas.
  const open = canViewCashExpected(actor)
    ? []
    : await db.cashSession.findMany({
        where: { branchId: actor.branchId, closedAt: null },
        select: { id: true, userId: true },
      });
  const hidden = open.map((s) => s.id);
  const ownOpen = open.some((s) => s.userId === actor.id);
  const [sales, payments, last, top] = await Promise.all([
    db.sale.aggregate({ where, _sum: { total: true }, _count: true }),
    db.payment.groupBy({
      by: ["method", "status", "cashSessionId"],
      where: { sale: where, entryType: { not: "installment" } },
      _sum: { amount: true },
    }),
    db.sale.findFirst({
      where,
      orderBy: { createdAt: "desc" },
      select: { number: true, total: true, createdAt: true },
    }),
    db.$queryRaw<
      { name: string; units: unknown }[]
    >`SELECT p.name, SUM(l.qty) AS units FROM ${netLinesSql(actor.branchId, range)} l JOIN "Sale" s ON s.id=l."saleId" JOIN "Variant" v ON v.id=l."variantId" JOIN "Product" p ON p.id=v."productId" WHERE s."branchId"=${actor.branchId} AND s."sellerId"=${actor.id}::uuid AND s.status='completed' GROUP BY p.id,p.name HAVING SUM(l.qty)>0 ORDER BY units DESC, p.name LIMIT 1`,
  ]);
  const methods: Record<string, ReturnType<typeof d>> = {
    cash: d(0),
    card: d(0),
    transfer: d(0),
    credit: d(0),
    credit_note: d(0),
  };
  const key = (method: string, rejected = false) =>
    rejected || method === "cod"
      ? "credit"
      : method in methods
        ? method
        : "credit_note";
  const shown = (sessionId: string | null) =>
    !sessionId || !hidden.includes(sessionId);
  let hiddenUntilClose = false;
  for (const p of payments) {
    if (!shown(p.cashSessionId)) {
      hiddenUntilClose = true;
      continue;
    }
    const k = key(p.method, p.status === "rejected");
    methods[k] = methods[k].plus(p._sum.amount ?? 0);
  }
  let returned = d(0);
  await forEachPeriodReturn(db, actor, range, { sellerId: actor.id }, (r) => {
    returned = returned.plus(r.total);
    for (const m of returnedByMethod(r, shown(r.cashSessionId)))
      methods[key(m.method)] = methods[key(m.method)].minus(m.amount);
    if (!shown(r.cashSessionId) && d(r.refundAmount).gt(0))
      hiddenUntilClose = true;
  });
  const pending = await db.payment.aggregate({
    where: {
      sale: where,
      method: "transfer",
      status: "pending_verification",
      entryType: { not: "installment" },
    },
    _sum: { amount: true },
    _count: true,
  });
  // Caja ciega: con caja propia abierta (o cobros en una abierta) ningún
  // importe, ni suelto ni sumable, para que no se deduzca el efectivo esperado.
  if (ownOpen || hiddenUntilClose) {
    const [{ units }] = await db.$queryRaw<
      { units: unknown }[]
    >`SELECT COALESCE(SUM(l.qty),0) AS units FROM ${netLinesSql(actor.branchId, range)} l JOIN "Sale" s ON s.id=l."saleId" WHERE s."branchId"=${actor.branchId} AND s."sellerId"=${actor.id}::uuid AND s.status='completed'`;
    return {
      day,
      from,
      invoices: sales._count,
      units: d(units as any).toNumber(),
      hiddenUntilClose: true as const,
      topProduct: top[0]
        ? { name: top[0].name, units: d(top[0].units as any).toNumber() }
        : null,
    };
  }
  return {
    day,
    from,
    invoices: sales._count,
    total: money(d(sales._sum.total ?? 0).minus(returned)),
    methods: Object.fromEntries(
      Object.entries(methods).map(([k, v]) => [k, money(v)]),
    ) as Record<
      "cash" | "card" | "transfer" | "credit" | "credit_note",
      number
    >,
    hiddenUntilClose: false as const,
    pendingTransfers: {
      count: pending._count,
      amount: money(pending._sum.amount ?? 0),
    },
    lastSale: last
      ? {
          number: last.number,
          total: money(last.total),
          createdAt: last.createdAt,
        }
      : null,
    topProduct: top[0]
      ? { name: top[0].name, units: d(top[0].units as any).toNumber() }
      : null,
  };
}

// ── Listados que crecen con el historial (PERF-informes) ──
// JSON: una página (`page`, `limit`) y el `total` aparte. Excel/PDF: por lotes
// en flujo, hasta EXPORT_LIMIT filas; si el período tiene más, se avisa antes
// de empezar la descarga.
export const LISTINGS = ["sales", "fiscal", "kardex", "returns-discounts"];
const EXPORT_BATCH = 1000;
// Estado fiscal en español para el informe y sus descargas (la base guarda la clave).
export const FISCAL_LABEL: Record<string, string> = {
  not_issued: "Sin emitir",
  issued: "Emitido",
};
type ListingPage = { take: number; skip?: number; cursor?: string };
type Listing = {
  count: () => Promise<number>;
  read: (page: ListingPage) => Promise<{ rows: any[]; last?: string }>;
};
const pageArgs = ({ take, skip, cursor }: ListingPage) => ({
  take,
  ...(cursor ? { cursor: { id: cursor }, skip: 1 } : { skip: skip ?? 0 }),
});
const localTime = (date: Date) =>
  date.toLocaleString("es-DO", { timeZone: BUSINESS_TIME_ZONE });
function listing(
  db: Database,
  name: string,
  actor: Actor,
  range: { gte: Date; lte: Date },
  saleWhere: any,
): Listing {
  if (name === "sales")
    return {
      count: () => db.sale.count({ where: saleWhere }),
      read: async (page) => {
        const sales = await db.sale.findMany({
          where: saleWhere,
          orderBy: [{ createdAt: "desc" }, { id: "desc" }],
          ...pageArgs(page),
          select: {
            id: true,
            number: true,
            createdAt: true,
            sellerId: true,
            total: true,
            taxTotal: true,
            creditBalance: true,
            ncf: true,
            ncfType: true,
            fiscalStatus: true,
          },
        });
        const returned = new Map(
          (sales.length
            ? await db.saleReturn.groupBy({
                by: ["saleId"],
                where: { saleId: { in: sales.map((s) => s.id) } },
                _sum: { total: true },
              })
            : []
          ).map((r) => [r.saleId, r._sum.total ?? 0]),
        );
        // Dueña (21-oct): el nombre de la vendedora, no su código.
        const sellers = new Map(
          (sales.length
            ? await db.user.findMany({
                where: {
                  id: { in: [...new Set(sales.map((s) => s.sellerId))] },
                },
                select: { id: true, name: true },
              })
            : []
          ).map((u) => [u.id, u.name]),
        );
        return {
          last: sales.at(-1)?.id,
          rows: sales.map((s) => ({
            Factura: s.number,
            Fecha: localTime(s.createdAt),
            Vendedor: sellers.get(s.sellerId) ?? s.sellerId,
            Total: Number(s.total),
            ITBIS: Number(s.taxTotal),
            Saldo_crédito: Number(s.creditBalance),
            NCF: s.ncf ?? "",
            Tipo_NCF: s.ncfType ?? "",
            Estado_fiscal: FISCAL_LABEL[s.fiscalStatus] ?? s.fiscalStatus,
            Devoluciones: money(returned.get(s.id) ?? 0),
          })),
        };
      },
    };
  if (name === "fiscal") {
    // NCF-04/05: libro fiscal (607). Todo NCF asignado, vigente o anulado, con
    // su receptor: un anulado nunca deja un salto sin explicar.
    const where = {
      branchId: actor.branchId,
      createdAt: range,
      ncf: { not: null },
    };
    return {
      count: () => db.sale.count({ where }),
      read: async (page) => {
        const sales = await db.sale.findMany({
          where,
          orderBy: [{ createdAt: "desc" }, { id: "desc" }],
          ...pageArgs(page),
          select: {
            id: true,
            number: true,
            createdAt: true,
            status: true,
            total: true,
            taxTotal: true,
            ncf: true,
            ncfType: true,
            recipientLegalId: true,
            voidedReason: true,
          },
        });
        return {
          last: sales.at(-1)?.id,
          rows: sales.map((s) => ({
            NCF: s.ncf ?? "",
            Tipo_NCF: s.ncfType ?? "",
            Estado: s.status === "voided" ? "Anulado" : "Emitido",
            RNC_cédula_receptor: s.recipientLegalId ?? "",
            Fecha: localTime(s.createdAt),
            Factura: s.number,
            Total: Number(s.total),
            ITBIS: Number(s.taxTotal),
            Motivo_anulación: s.voidedReason ?? "",
          })),
        };
      },
    };
  }
  if (name === "kardex") {
    const where = { branchId: actor.branchId, createdAt: range };
    return {
      count: () => db.inventoryMovement.count({ where }),
      read: async (page) => {
        const moves = await db.inventoryMovement.findMany({
          where,
          orderBy: [{ createdAt: "asc" }, { id: "asc" }],
          ...pageArgs(page),
          select: {
            id: true,
            createdAt: true,
            type: true,
            qty: true,
            balanceAfter: true,
            unitCost: true,
            reason: true,
            variant: {
              select: { sku: true, product: { select: { name: true } } },
            },
          },
        });
        return {
          last: moves.at(-1)?.id,
          rows: moves.map((m) => ({
            Fecha: localTime(m.createdAt),
            SKU: m.variant.sku,
            Producto: m.variant.product.name,
            Tipo: m.type,
            Cantidad: Number(m.qty),
            Saldo: Number(m.balanceAfter),
            Costo: Number(m.unitCost),
            Motivo: m.reason,
          })),
        };
      },
    };
  }
  const where = {
    branchId: actor.branchId,
    createdAt: range,
    action: { in: ["void", "return", "discount_approved"] },
  };
  return {
    count: () => db.auditLog.count({ where }),
    read: async (page) => {
      const events = await db.auditLog.findMany({
        where,
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        ...pageArgs(page),
        select: {
          id: true,
          createdAt: true,
          action: true,
          userId: true,
          entityId: true,
          after: true,
        },
      });
      // Nombres y números de factura, no códigos internos (dueña, 21-oct).
      const ids = events
        .map((e) => e.entityId)
        .filter((id) => /^[0-9a-f-]{36}$/i.test(id ?? "")) as string[];
      const [names, sales, returns] = await Promise.all([
        userNames(
          db,
          events.map((e) => e.userId),
        ),
        ids.length
          ? db.sale.findMany({
              where: { id: { in: ids } },
              select: { id: true, number: true },
            })
          : [],
        ids.length
          ? db.saleReturn.findMany({
              where: { id: { in: ids } },
              select: { id: true, number: true },
            })
          : [],
      ]);
      const number = new Map(
        [...sales, ...returns].map((x) => [x.id, x.number]),
      );
      const EVENT: Record<string, string> = {
        void: "Anulación",
        return: "Devolución",
        discount_approved: "Descuento aprobado",
      };
      return {
        last: events.at(-1)?.id,
        rows: events.map((e) => ({
          Fecha: localTime(e.createdAt),
          Evento: EVENT[e.action] ?? e.action,
          Usuario: (e.userId && names.get(e.userId)) ?? e.userId,
          Referencia: number.get(e.entityId ?? "") ?? e.entityId,
          // Sin costos para quien no tiene profit:read: el safe() final no
          // limpia dentro de un texto (R9-dinero-8).
          Detalle: JSON.stringify(safe(e.after, actor)),
        })),
      };
    },
  };
}
const count = (value: number) => value.toLocaleString("en-US");
async function sendListing(
  res: Response,
  name: string,
  query: Record<string, string>,
  actor: Actor,
  range: { gte: Date; lte: Date },
  list: Listing,
) {
  const format = query.format;
  if (format !== "xlsx" && format !== "pdf") {
    const limit = Math.min(
      Math.max(Math.floor(Number(query.limit)) || LISTING_PAGE.default, 1),
      LISTING_PAGE.max,
    );
    const page = Math.max(Math.floor(Number(query.page)) || 1, 1);
    const [total, { rows }] = await Promise.all([
      list.count(),
      list.read({ take: limit, skip: (page - 1) * limit }),
    ]);
    return res.json({
      name,
      rows: safe(rows, actor),
      from: range.gte,
      to: range.lte,
      total,
      page,
      limit,
    });
  }
  const total = await list.count();
  if (total > EXPORT_LIMIT[format])
    bad(
      `El reporte tiene ${count(total)} filas y el máximo para exportar a ${format === "xlsx" ? "Excel" : "PDF"} es ${count(EXPORT_LIMIT[format])}. Selecciona un período más corto.`,
    );
  // El primer lote antes de las cabeceras: si la base falla, el error llega
  // como respuesta normal y no como un archivo cortado.
  let batch = await list.read({ take: EXPORT_BATCH });
  const batches = async function* () {
    for (;;) {
      yield safe(batch.rows, actor);
      if (batch.rows.length < EXPORT_BATCH) return;
      batch = await list.read({ take: EXPORT_BATCH, cursor: batch.last });
    }
  };
  res.setHeader(
    "Content-Type",
    format === "xlsx"
      ? "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
      : "application/pdf",
  );
  res.setHeader(
    "Content-Disposition",
    `attachment; filename="nexora-${name}.${format}"`,
  );
  try {
    if (format === "xlsx") {
      const book = new ExcelJS.stream.xlsx.WorkbookWriter({
        stream: res,
        useStyles: true,
        // Con la tabla de textos compartidos, una celda vacía ("") se
        // conserva igual que en el libro en memoria (NCF sin emitir).
        useSharedStrings: true,
      });
      const sheet = book.addWorksheet(name.slice(0, 31));
      let started = false;
      for await (const rows of batches()) {
        if (!started) {
          const keys = Object.keys(rows[0] || { Resultado: "" });
          sheet.columns = keys.map((k) => ({ header: k, key: k, width: 24 }));
          sheet.getRow(1).font = { bold: true, color: { argb: "FFFFFFFF" } };
          sheet.getRow(1).fill = {
            type: "pattern",
            pattern: "solid",
            fgColor: { argb: "FF7C3AED" },
          };
          started = true;
        }
        for (const row of rows) sheet.addRow(row).commit();
      }
      sheet.commit();
      await book.commit();
      return;
    }
    const doc = new PDFDocument({
      size: "A4",
      layout: "landscape",
      margin: 32,
    });
    doc.pipe(res);
    doc
      .fontSize(18)
      .text("Norexos · " + (TITULOS[name] ?? name))
      .fontSize(9)
      .text(
        range.gte.toLocaleDateString("en-CA", {
          timeZone: BUSINESS_TIME_ZONE,
        }) +
          " / " +
          range.lte.toLocaleDateString("en-CA", {
            timeZone: BUSINESS_TIME_ZONE,
          }),
      )
      .moveDown();
    let first = true;
    for await (const rows of batches()) {
      const lines = pdfLines(rows, false);
      for (const line of first ? lines : lines.slice(1)) doc.text(line);
      first = false;
    }
    doc.end();
  } catch (error) {
    // La descarga ya empezó: se corta para que no quede un archivo a medias
    // que parezca completo. Al registro sólo va el resumen seguro (B7): un
    // error de Prisma copia en su mensaje los datos de la consulta.
    console.error("[reportes] descarga cortada:", safeErrorSummary(error));
    res.destroy(error as Error);
  }
}

// ── Reportes del día de la tienda (docs/tienda/CUADRE_REPORTES_FACTURA.md) ──
export const STORE_REPORTS = [
  "venta-diaria-usuario",
  "venta-por-forma-pago",
  "ventas-categoria-forma-pago",
];
const NOTE = "Verificar si los totales tienen descuentos aplicados";
// Filtros: fechas (from/to), caja (cashSessionId) y usuario (userId). Con
// caja y sin fechas, se toma la caja completa.
export async function storeReport(
  db: any,
  actor: Actor,
  name: string,
  query: Record<string, string | undefined>,
) {
  const session = query.cashSessionId
    ? await db.cashSession.findFirstOrThrow({
        where: {
          id: parse(uuid, query.cashSessionId),
          branchId: actor.branchId,
        },
      })
    : null;
  if (!canViewCashExpected(actor)) {
    // Un reporte por fecha o por otra caja permite reconstruir el arqueo de
    // una jornada abierta. Sin privilegio financiero sólo se admite la caja
    // propia y después de cerrarla.
    if (!session || session.userId !== actor.id) denied();
    if (!session.closedAt) bad("Cierra la caja para consultar sus reportes.");
  }
  const range =
    session && !query.from && !query.to
      ? null
      : dateRange(query as Record<string, string>);
  const userId = query.userId
    ? parse(uuid, query.userId)
    : (session?.userId ?? null);
  // PERF-informes: el reporte por producto se agrega en PostgreSQL; el de
  // formas de pago lista cada factura (una caja o una jornada) con tope.
  const where = Prisma.sql`s."branchId" = ${actor.branchId} AND s.status = 'completed'${session ? Prisma.sql` AND s."cashSessionId" = ${session.id}::uuid` : Prisma.empty}${query.userId ? Prisma.sql` AND s."sellerId" = ${userId}::uuid` : Prisma.empty}${range ? Prisma.sql` AND s."createdAt" >= ${utc(range.gte)} AND s."createdAt" <= ${utc(range.lte)}` : Prisma.empty}`;
  // Neto de devoluciones en todos los reportes de la tienda (D-05): lo devuelto
  // en esta caja o en el período (de ventas de esa vendedora) va en su propia
  // línea «Devoluciones» y el TOTAL es neto.
  const returnsWhere = Prisma.sql`r."branchId" = ${actor.branchId} AND s.status = 'completed'${session ? Prisma.sql` AND r."cashSessionId" = ${session.id}::uuid` : Prisma.empty}${query.userId ? Prisma.sql` AND s."sellerId" = ${userId}::uuid` : Prisma.empty}${range ? Prisma.sql` AND r."createdAt" >= ${utc(range.gte)} AND r."createdAt" <= ${utc(range.lte)}` : Prisma.empty}`;
  const [returned] =
    (await db.$queryRaw`SELECT COALESCE(SUM(r.total), 0) AS total, COALESCE(SUM(r."taxTotal"), 0) AS tax, COALESCE(SUM((SELECT SUM((e->>'qty')::numeric) FROM jsonb_array_elements(r.items::jsonb) e)), 0) AS qty FROM "SaleReturn" r JOIN "Sale" s ON s.id = r."saleId" WHERE ${returnsWhere}`) as any[];
  const sales =
    name === "venta-por-forma-pago" ? await storeSales(db, where) : [];
  const [user, terminal] = await Promise.all([
    userId ? db.user.findUnique({ where: { id: userId } }) : null,
    session && /^[0-9a-f-]{36}$/i.test(session.registerId)
      ? db.terminal.findUnique({ where: { id: session.registerId } })
      : null,
  ]);
  const settings = ((
    await db.settings.findFirst({ where: { id: actor.branchId } })
  )?.data ?? {}) as any;
  const header = {
    name,
    business: {
      name: settings.name ?? "",
      branchName: settings.branchName ?? "",
      address: settings.address ?? "",
      legalId: settings.legalId ?? "",
    },
    from: range?.gte ?? session?.openedAt ?? null,
    to: range?.lte ?? session?.closedAt ?? null,
    printedAt: new Date(),
    user: user
      ? { id: user.id, number: user.cashierNumber ?? null, name: user.name }
      : null,
    register: session
      ? {
          id: session.registerId,
          number: terminal?.registerNumber ?? null,
          name: terminal?.registerName || terminal?.name || session.registerId,
        }
      : null,
    cashSessionId: session?.id ?? null,
    note: NOTE,
  };
  const units = (s: any) =>
    s.items.reduce((a: any, i: any) => a.plus(i.qty), d(0)).toNumber();
  if (name === "venta-diaria-usuario") {
    // Una fila por producto (variante); PRECIO es el bruto antes del descuento.
    // En orden de primera venta, como cuando se recorrían las facturas.
    const lines =
      await db.$queryRaw`SELECT p.name, v.sku, SUM(i.qty) AS qty, SUM(i.tax) AS tax, SUM(i.discount) AS discount, SUM(i."lineTotal" + i.discount) AS gross FROM "SaleItem" i JOIN "Sale" s ON s.id = i."saleId" JOIN "Variant" v ON v.id = i."variantId" JOIN "Product" p ON p.id = v."productId" WHERE ${where} GROUP BY i."variantId", p.name, v.sku ORDER BY MIN(s."createdAt"), v.sku`;
    const rows = (lines as any[])
      .map((r) => ({
        Descripción: r.name as string,
        SKU: r.sku as string,
        Cant: d(r.qty).toNumber(),
        ITBIS: money(r.tax),
        Desc: money(r.discount),
        Precio: money(r.gross),
      }))
      .sort((a, b) => a.Descripción.localeCompare(b.Descripción, "es"));
    rows.push({
      Descripción: "DEVOLUCIONES",
      SKU: "",
      Cant: d(returned.qty).negated().toNumber(),
      ITBIS: money(d(returned.tax).negated()),
      Desc: 0,
      Precio: money(d(returned.total).negated()),
    });
    const totals = {
      Cant: d(rows.reduce((a, r) => a.plus(r.Cant), d(0))).toNumber(),
      ITBIS: money(rows.reduce((a, r) => a.plus(r.ITBIS), d(0))),
      Desc: money(rows.reduce((a, r) => a.plus(r.Desc), d(0))),
      Precio: money(rows.reduce((a, r) => a.plus(r.Precio), d(0))),
    };
    return {
      ...header,
      title: "REPORTE DE LA VENTA DIARIA DE USUARIO",
      totals,
      rows: [...rows, { Descripción: "TOTAL", SKU: "", ...totals }],
    };
  }
  if (name === "ventas-categoria-forma-pago") {
    // Orden 18-oct: % y monto por categoría y forma de pago. Lo vendido de la
    // categoría en cada factura se reparte según la mezcla de pagos. D5
    // (21-dic): lo devuelto resta por la fecha de la devolución (DECISIONES 13),
    // en su categoría y con la forma del reembolso o de la deuda que redujo.
    const mix =
      (await db.$queryRaw`WITH cl AS (SELECT i."saleId", c.name, SUM(i."lineTotal") AS rev FROM "SaleItem" i JOIN "Sale" s ON s.id=i."saleId" JOIN "Variant" v ON v.id=i."variantId" JOIN "Product" p ON p.id=v."productId" JOIN "Category" c ON c.id=p."categoryId" WHERE ${where} GROUP BY i."saleId", c.name),
        sp AS (SELECT p."saleId", CASE WHEN p.status='rejected' THEN 'credit' ELSE p.method END AS method, SUM(p.amount) AS amt FROM "Payment" p WHERE p."entryType"='sale' AND p."saleId" IN (SELECT "saleId" FROM cl) GROUP BY 1, 2),
        st AS (SELECT "saleId", SUM(amt) AS tot FROM sp GROUP BY 1),
        rl AS (SELECT r.id, c.name, SUM(${PART_TOTAL}) AS rev FROM "SaleReturn" r JOIN "Sale" s ON s.id=r."saleId" ${RETURN_PARTS} JOIN "Variant" v ON v.id=i."variantId" JOIN "Product" p ON p.id=v."productId" JOIN "Category" c ON c.id=p."categoryId" WHERE ${returnsWhere} GROUP BY 1, 2),
        rt AS (SELECT id, SUM(rev) AS tot FROM rl GROUP BY 1),
        rm AS (SELECT r.id, r."refundMethod" AS method, r."refundAmount" AS amt FROM "SaleReturn" r WHERE r.id IN (SELECT id FROM rl) AND r."refundAmount" > 0
          UNION ALL SELECT r.id, COALESCE((SELECT q.method FROM "Payment" q WHERE q."saleId"=r."saleId" AND q."entryType"<>'installment' AND q.method IN ('credit', 'cod') LIMIT 1), 'credit'), r.total - r."refundAmount" FROM "SaleReturn" r WHERE r.id IN (SELECT id FROM rl) AND r.total > r."refundAmount")
        SELECT category, method, SUM(amount) AS amount FROM (
          SELECT cl.name AS category, sp.method, cl.rev*sp.amt/NULLIF(st.tot,0) AS amount FROM cl JOIN sp ON sp."saleId"=cl."saleId" JOIN st ON st."saleId"=cl."saleId"
          UNION ALL SELECT rl.name, rm.method, -rl.rev*rm.amt/NULLIF(rt.tot,0) FROM rl JOIN rm ON rm.id=rl.id JOIN rt ON rt.id=rl.id) x
        GROUP BY 1, 2 HAVING ROUND(SUM(amount), 2) <> 0 ORDER BY 1, amount DESC`) as any[];
    const label: Record<string, string> = {
      cash: "Efectivo",
      card: "Tarjeta",
      transfer: "Transferencia",
      cod: "Crédito / contraentrega",
      credit: "Crédito / contraentrega",
      credit_note: "Nota de crédito",
    };
    const block = (title: string, list: any[]) => {
      const total = list.reduce((a, r) => a.plus(r.amount ?? 0), d(0));
      return list.map((r) => ({
        Categoría: title,
        "Forma de pago": label[r.method] ?? r.method,
        Monto: money(d(r.amount ?? 0)),
        "%": total.gt(0)
          ? money(
              d(r.amount ?? 0)
                .div(total)
                .times(100),
            )
          : 0,
      }));
    };
    const categories = [...new Set(mix.map((r) => r.category as string))];
    const all = new Map<string, any>();
    for (const r of mix)
      all.set(r.method, {
        method: r.method,
        amount: d(all.get(r.method)?.amount ?? 0).plus(r.amount ?? 0),
      });
    return {
      ...header,
      title: "VENTAS POR CATEGORÍA Y FORMA DE PAGO",
      rows: [
        ...categories.flatMap((c) =>
          block(
            c,
            mix.filter((r) => r.category === c),
          ),
        ),
        ...block("TODAS", [...all.values()]),
      ],
    };
  }
  // Por forma de pago: una venta combinada aparece en cada grupo con su parte.
  const groups = PAYMENT_GROUPS.map((g) => {
    const rows = sales.flatMap((s: any) => {
      const parts = s.payments.filter(
        (p: any) =>
          p.entryType === "sale" &&
          (g.method === "receivable"
            ? ["credit", "cod"].includes(p.method)
            : p.method === g.method),
      );
      if (!parts.length) return [];
      return [
        {
          saleId: s.id,
          number: s.number,
          description: "Factura",
          units: units(s),
          amount: money(
            parts.reduce((a: any, p: any) => a.plus(p.amount), d(0)),
          ),
          ...(g.method === "receivable"
            ? {
                status: Number(s.creditBalance) > 0 ? "pendiente" : "cobrada",
              }
            : {}),
        },
      ];
    });
    return {
      method: g.method,
      label: g.label,
      rows,
      subtotal: {
        units: d(
          rows.reduce((a: any, r: any) => a.plus(r.units), d(0)),
        ).toNumber(),
        amount: money(rows.reduce((a: any, r: any) => a.plus(r.amount), d(0))),
      },
    };
  }).filter((g) => g.method !== "credit_note" || g.rows.length);
  const byInvoice = {
    invoices: sales.length,
    units: d(
      sales.reduce((a: any, s: any) => a.plus(units(s)), d(0)),
    ).toNumber(),
    amount: money(sales.reduce((a: any, s: any) => a.plus(s.total), d(0))),
  };
  const returns = money(returned.total);
  const net = money(d(byInvoice.amount).minus(returns));
  const rows: any[] = [];
  for (const g of groups) {
    rows.push({ COD: "", Descripción: g.label, Cant: "", T_Venta: "" });
    for (const r of g.rows)
      rows.push({
        COD: r.number,
        Descripción:
          r.description + ((r as any).status ? " · " + (r as any).status : ""),
        Cant: r.units,
        T_Venta: r.amount,
      });
    rows.push({
      COD: "",
      Descripción: "Sub-Total por Pago",
      Cant: g.subtotal.units,
      T_Venta: g.subtotal.amount,
    });
  }
  rows.push(
    {
      COD: "",
      Descripción: "Sub-Total por Fact.",
      Cant: byInvoice.units,
      T_Venta: byInvoice.amount,
    },
    {
      COD: "",
      Descripción: "Devoluciones",
      Cant: d(returned.qty).negated().toNumber(),
      T_Venta: -returns,
    },
    {
      COD: "",
      Descripción: "TOTAL",
      Cant: d(byInvoice.units).minus(returned.qty).toNumber(),
      T_Venta: net,
    },
  );
  return {
    ...header,
    title: "REPORTE DE VENTA USUARIO",
    groups,
    byInvoice,
    returns,
    total: net,
    rows,
  };
}
// Facturas del reporte por forma de pago: sólo lo que imprime, sin
// comprobantes ni catálogo, y con tope para un período muy largo.
const STORE_REPORT_LIMIT = 10000;
async function storeSales(db: any, where: Prisma.Sql) {
  const [{ total }] =
    await db.$queryRaw`SELECT COUNT(*)::int AS total FROM "Sale" s WHERE ${where}`;
  if (total > STORE_REPORT_LIMIT)
    bad(
      `El período tiene ${count(total)} facturas y este reporte admite hasta ${count(STORE_REPORT_LIMIT)}. Elige una caja o un período más corto.`,
    );
  // Por factura: sus unidades y lo cobrado al vender con cada método. Un pago
  // rechazado (transferencia que no llegó) no cuenta como cobrado: es cuenta
  // por cobrar, igual que en el cuadre y el dashboard.
  const rows: any[] =
    await db.$queryRaw`WITH sl AS (SELECT s.id, s.number, s.total, s."creditBalance", s."createdAt" FROM "Sale" s WHERE ${where}), u AS (SELECT i."saleId", SUM(i.qty) AS qty FROM "SaleItem" i JOIN sl ON sl.id = i."saleId" GROUP BY 1), pm AS (SELECT p."saleId", CASE WHEN p.status = 'rejected' THEN 'credit' ELSE p.method END AS method, SUM(p.amount) AS amount FROM "Payment" p JOIN sl ON sl.id = p."saleId" WHERE p."entryType" = 'sale' GROUP BY 1, 2) SELECT sl.id, sl.number, sl.total, sl."creditBalance", u.qty, pm.method, pm.amount FROM sl LEFT JOIN u ON u."saleId" = sl.id LEFT JOIN pm ON pm."saleId" = sl.id ORDER BY sl."createdAt", sl.id, pm.method`;
  const sales: any[] = [];
  for (const row of rows) {
    if (sales.at(-1)?.id !== row.id)
      sales.push({
        id: row.id,
        number: row.number,
        total: row.total,
        creditBalance: row.creditBalance,
        items: row.qty == null ? [] : [{ qty: row.qty }],
        payments: [],
      });
    if (row.method)
      sales.at(-1).payments.push({
        method: row.method,
        amount: row.amount,
        entryType: "sale",
      });
  }
  return sales;
}
// Envía un reporte de la tienda como JSON, Excel o PDF (filas planas).
export async function sendStoreReport(
  res: Response,
  report: any,
  format?: string,
) {
  const rows: any[] = report.rows;
  if (format === "xlsx") {
    const book = new ExcelJS.Workbook();
    const sheet = book.addWorksheet(report.name.slice(0, 31));
    const keys = Object.keys(rows[0] || { Resultado: "" });
    sheet.columns = keys.map((k) => ({ header: k, key: k, width: 24 }));
    sheet.addRows(rows);
    sheet.getRow(1).font = { bold: true };
    res.setHeader(
      "Content-Type",
      "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    );
    res.setHeader(
      "Content-Disposition",
      `attachment; filename="nexora-${report.name}.xlsx"`,
    );
    res.end(Buffer.from(await book.xlsx.writeBuffer()));
    return;
  }
  if (format === "pdf") {
    res.setHeader("Content-Type", "application/pdf");
    res.setHeader(
      "Content-Disposition",
      `attachment; filename="nexora-${report.name}.pdf"`,
    );
    const doc = new PDFDocument({ size: "A4", margin: 32 });
    doc.pipe(res);
    const date = (v: any) =>
      v
        ? new Date(v).toLocaleString("es-DO", { timeZone: BUSINESS_TIME_ZONE })
        : "";
    doc
      .fontSize(14)
      .text(report.business.name || "Norexos")
      .fontSize(12)
      .text(report.title)
      .fontSize(9)
      .text("Desde: " + date(report.from) + "  Hasta: " + date(report.to))
      .text(
        (report.user
          ? "Usuario: " + (report.user.number ?? "") + " " + report.user.name
          : "") +
          (report.register
            ? "   Caja: " +
              (report.register.number ?? "") +
              " " +
              report.register.name
            : ""),
      )
      .moveDown();
    if (rows[0]) doc.text(Object.keys(rows[0]).join("  |  ")).moveDown(0.3);
    for (const row of rows)
      doc.text(
        Object.entries(row)
          .map(([k, v]) => pdfValue(k, v, report.name))
          .join("  |  "),
      );
    doc.moveDown().text(report.note);
    doc.end();
    return;
  }
  res.json(report);
}
