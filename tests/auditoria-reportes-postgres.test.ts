import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import { execFile } from "node:child_process";
import { createServer } from "node:net";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { createRequire } from "node:module";
import { promisify } from "node:util";
import { fileURLToPath } from "node:url";
import EmbeddedPostgres from "embedded-postgres";
import { permissions as ROLE_PERMISSIONS } from "../packages/shared/src/index";
import { ReportsController } from "../apps/api/src/reports";
import { incomeOptions, incomeSummary } from "../apps/api/src/income-report";
import { FormalReportController } from "../apps/api/src/formal-report";
import { canViewCashExpected } from "../apps/api/src/common";

// Auditoría de reportes (18-dic-2026) con PostgreSQL real: el tablero
// (reports.ts) y el informe de ingresos por día (income-report.ts) sobre datos
// sembrados con cifras conocidas. Período principal: noviembre de 2026 en
// America/Santo_Domingo (UTC−4). Todo es inventado. Los hallazgos que se
// reproducen quedan con it.fails(...) y la expectativa CORRECTA.
const root = resolve(fileURLToPath(new URL("..", import.meta.url)));
const requireApi = createRequire(join(root, "apps/api/package.json"));
const PrismaClient = requireApi("@prisma/client").PrismaClient;
requireApi("reflect-metadata");
const prismaCli = requireApi.resolve("prisma/build/index.js");
const run = promisify(execFile);
const DB_NAME = "nexora_auditoria_reportes";
const port = () =>
  new Promise<number>((done, fail) => {
    const server = createServer();
    server.once("error", fail);
    server.listen(0, "127.0.0.1", () => {
      const a = server.address();
      server.close(() =>
        typeof a === "object" && a ? done(a.port) : fail(new Error("No port")),
      );
    });
  });

let database: any, db: any, dataDir: string;
let reports: ReportsController;
let owner: any, manager: any, accountant: any, viewer: any;
let seller: any;
const n = (v: unknown) => Number(v);
const r2 = (v: number) => Math.round(v * 100) / 100;
const NOV = { from: "2026-11-01", to: "2026-11-30" };
const OCT = { from: "2026-10-01", to: "2026-10-31" };
const DEC = { from: "2026-12-01", to: "2026-12-31" };

// --- Datos sembrados -------------------------------------------------------
// Ventas vigentes de noviembre (hora local en el comentario).
const S1 = { total: 1180, tax: 180, cost: 500 }; // 05-nov 11:00, efectivo
const S2 = { total: 590, tax: 90, cost: 200, fee: 14.75 }; // 10-nov, tarjeta, caja ABIERTA
const S3 = { total: 2360, tax: 360, cost: 1000 }; // 30-nov 23:30, transferencia
const S4 = { total: 1000, tax: 152.54, cost: 400 }; // 12-nov, a crédito
const NOV_SALES = [S1, S2, S3, S4];
const INSTALLMENT_FEE = 10; // abono con tarjeta del 20-nov a S4
const S_OCT = { total: 700, tax: 106.78, cost: 300 }; // 31-oct 23:30 local
const S_DEC = { total: 800, tax: 122.03, cost: 350 }; // 01-dic 00:30 local
const GV_NOV = 450; // venta de GV en noviembre (otra empresa)
const VOIDED_NOV = 999; // anulada en noviembre
// Devoluciones: R1 de S1 hecha en DICIEMBRE; R2 de S2 hecha en noviembre.
const R1 = { total: 590, tax: 90, cost: 250 };
const R2 = { total: 118, tax: 18, cost: 40 };
const EXPENSES_NOV = [300, 200];
// Inventario en noviembre (a costo): merma 2×50, devolución a proveedor
// 1×100, conteo físico 1×40 (posterior al 16-oct: es merma), ajuste
// «Robo detectado durante el conteo semanal» 1×80 y ajuste «Corrección: se
// cargó doble en la recepción» 3×20.
const LOSS_WASTE = 100,
  LOSS_SUPPLIER = 100,
  LOSS_COUNT = 40,
  THEFT_WITH_WORD_COUNT = 80,
  CORRECTION_WITHOUT_WORD = 60;

const sum = (xs: number[]) => r2(xs.reduce((a, b) => a + b, 0));
// Lo que debería dar el tablero de noviembre, a mano.
const novGrossSales = sum(NOV_SALES.map((s) => s.total));
// DECISIONES 13 (18-dic): la devolución cuenta en el período de SU fecha. En
// noviembre sólo R2; R1 (venta de noviembre devuelta en diciembre) baja diciembre.
const novReturns = R2.total;
const novRevenue = r2(novGrossSales - novReturns);
const novTax = r2(sum(NOV_SALES.map((s) => s.tax)) - R2.tax);
const novNet = r2(novRevenue - novTax);
const novCost = r2(sum(NOV_SALES.map((s) => s.cost)) - R2.cost);
const novExpenses = sum(EXPENSES_NOV);
const novFees = r2(S2.fee + INSTALLMENT_FEE);
// Como lo clasifica hoy el código (texto libre del motivo).
const novLossAsCoded = r2(
  LOSS_WASTE + LOSS_SUPPLIER + LOSS_COUNT + CORRECTION_WITHOUT_WORD,
);

let ownerNov: any;
let sessionOpen: string, sessionClosed: string;
let category: string, gvCategory: string;

const dash = (q: Record<string, string>, actor = owner) =>
  reports.dashboard(q, actor) as Promise<any>;
const fakeRes = () => {
  const res: any = {
    body: undefined,
    headers: {},
    setHeader(k: string, v: unknown) {
      this.headers[k] = v;
    },
    json(v: unknown) {
      this.body = v;
      return this;
    },
  };
  return res;
};
const reportRows = async (
  name: string,
  q: Record<string, string>,
  actor = owner,
) => {
  const res = fakeRes();
  await reports.report(name, q, actor, res);
  return res.body.rows as any[];
};
const income = (q: { from: string; to: string }, gv?: "only") =>
  incomeSummary(db, owner, { ...incomeOptions(q), ...(gv ? { gv } : {}) });
const incomeSold = async (q: { from: string; to: string }) =>
  sum((await income(q)).map((d) => d.sold));

async function seedVariant(categoryId: string) {
  const product = await db.product.create({
    data: {
      name: "Producto reporte " + randomUUID().slice(0, 6),
      sku: "P-" + randomUUID(),
      categoryId,
    },
  });
  return (
    await db.variant.create({
      data: {
        productId: product.id,
        sku: "V-" + randomUUID(),
        barcode: "B-" + randomUUID(),
        costAvg: 10,
        price: 100,
        stock: 100,
      },
    })
  ).id as string;
}
let plainVariant: string, gvVariant: string;
async function seedSale(opts: {
  at: string;
  total: number;
  tax: number;
  cost: number;
  method?: string;
  fee?: number;
  session?: string | null;
  status?: string;
  gv?: boolean;
}) {
  const id = randomUUID();
  const sale = await db.sale.create({
    data: {
      id,
      number: "RP-" + id.slice(0, 8),
      offlineUuid: randomUUID(),
      sellerId: seller.id,
      cashSessionId: opts.session ?? null,
      subtotal: opts.total,
      discountTotal: 0,
      taxTotal: opts.tax,
      total: opts.total,
      costTotal: opts.cost,
      status: opts.status ?? "completed",
      creditBalance: opts.method === "credit" ? opts.total : 0,
      createdAt: new Date(opts.at),
      items: {
        create: {
          variantId: opts.gv ? gvVariant : plainVariant,
          qty: 1,
          unitPrice: opts.total,
          unitCost: opts.cost,
          discount: 0,
          tax: opts.tax,
          lineTotal: opts.total,
        },
      },
      payments: {
        create: {
          cashSessionId: opts.session ?? null,
          method: opts.method ?? "cash",
          amount: opts.total,
          tendered: opts.total,
          feeAmount: opts.fee ?? 0,
          status: opts.method === "credit" ? "pending" : "ok",
          createdAt: new Date(opts.at),
        },
      },
    },
    include: { items: true },
  });
  return sale;
}
async function seedReturn(
  sale: any,
  r: { total: number; tax: number; cost: number },
  at: string,
  refundMethod: string,
) {
  return db.saleReturn.create({
    data: {
      saleId: sale.id,
      number: "DV-" + randomUUID().slice(0, 8),
      reason: "Devolución sembrada",
      total: r.total,
      taxTotal: r.tax,
      costTotal: r.cost,
      refundAmount: r.total,
      refundMethod,
      cashSessionId: sessionClosed,
      userId: owner.id,
      items: [{ saleItemId: sale.items[0].id, qty: 0.5, total: r.total }],
      createdAt: new Date(at),
    },
  });
}
async function movement(
  type: string,
  qty: number,
  unitCost: number,
  reason: string,
  at: string,
) {
  await db.inventoryMovement.create({
    data: {
      variantId: plainVariant,
      type,
      qty,
      unitCost,
      balanceAfter: 0,
      reason,
      userId: owner.id,
      createdAt: new Date(at),
    },
  });
}

beforeAll(async () => {
  dataDir = await mkdtemp(join(tmpdir(), "nexora-auditoria-reportes-"));
  let url = process.env.NEXORA_TEST_PG_URL;
  if (url) {
    const admin = new PrismaClient({ datasources: { db: { url } } });
    await admin.$executeRawUnsafe(
      `DROP DATABASE IF EXISTS "${DB_NAME}" WITH (FORCE)`,
    );
    await admin.$executeRawUnsafe(`CREATE DATABASE "${DB_NAME}"`);
    await admin.$disconnect();
    const target = new URL(url);
    target.pathname = "/" + DB_NAME;
    url = target.toString();
  } else {
    const p = await port();
    database = new EmbeddedPostgres({
      databaseDir: dataDir,
      user: "nexora_test",
      password: "nexora_test_only",
      port: p,
      persistent: false,
      authMethod: "scram-sha-256",
      initdbFlags: ["--encoding=UTF8", "--locale=C"],
      postgresFlags: ["-c", "listen_addresses=127.0.0.1", "-c", "timezone=UTC"],
      onLog: () => undefined,
      onError: () => undefined,
    });
    await database.initialise();
    await database.start();
    await database.createDatabase(DB_NAME);
    url = `postgresql://nexora_test:nexora_test_only@127.0.0.1:${p}/${DB_NAME}`;
  }
  await run(
    process.execPath,
    [
      prismaCli,
      "migrate",
      "deploy",
      "--schema",
      join(root, "apps/api/prisma/schema.prisma"),
    ],
    { cwd: root, env: { ...process.env, DATABASE_URL: url }, timeout: 120000 },
  );
  db = new PrismaClient({ datasources: { db: { url } } });
  const mk = async (name: string, perms: string[], role: string) => {
    const r = await db.role.create({
      data: { name: name + " " + randomUUID(), permissions: perms },
    });
    const u = await db.user.create({
      data: {
        name,
        email: `qa-${randomUUID()}@example.invalid`,
        passwordHash: "x",
        pinHash: "x",
        roleId: r.id,
      },
    });
    return {
      id: u.id,
      name,
      email: u.email,
      role,
      permissions: perms,
      branchId: "main",
    };
  };
  owner = await mk("Dueña Reportes", ["*"], "admin");
  manager = await mk("Gerente Reportes", ROLE_PERMISSIONS.manager, "manager");
  accountant = await mk(
    "Contadora Reportes",
    ["reports:read", "profit:read"],
    "contadora",
  );
  viewer = await mk("Consulta Reportes", ["reports:read"], "consulta");
  seller = await mk("Cajera Reportes", ROLE_PERMISSIONS.seller, "seller");
  category = (
    await db.category.create({ data: { name: "Suplementos reportes" } })
  ).id;
  gvCategory = (
    await db.category.create({ data: { name: "GV Cursos reportes" } })
  ).id;
  plainVariant = await seedVariant(category);
  gvVariant = await seedVariant(gvCategory);
  sessionOpen = (
    await db.cashSession.create({
      data: {
        userId: seller.id,
        openingAmount: 0,
        openedAt: new Date("2026-11-10T12:00:00Z"),
      },
    })
  ).id;
  sessionClosed = (
    await db.cashSession.create({
      data: {
        userId: owner.id,
        openingAmount: 0,
        openedAt: new Date("2026-11-01T12:00:00Z"),
        closedAt: new Date("2026-12-15T12:00:00Z"),
      },
    })
  ).id;

  const s1 = await seedSale({
    at: "2026-11-05T15:00:00Z",
    ...S1,
    method: "cash",
    session: sessionClosed,
  });
  const s2 = await seedSale({
    at: "2026-11-10T15:00:00Z",
    ...S2,
    method: "card",
    session: sessionOpen,
  });
  // 30-nov 23:30 en Santo Domingo = 01-dic 03:30 UTC.
  await seedSale({
    at: "2026-12-01T03:30:00Z",
    ...S3,
    method: "transfer",
    session: sessionClosed,
  });
  const s4 = await seedSale({
    at: "2026-11-12T15:00:00Z",
    ...S4,
    method: "credit",
    session: sessionClosed,
  });
  await db.payment.create({
    data: {
      saleId: s4.id,
      cashSessionId: sessionClosed,
      entryType: "installment",
      method: "card",
      amount: 400,
      tendered: 400,
      feeAmount: INSTALLMENT_FEE,
      status: "ok",
      createdAt: new Date("2026-11-20T15:00:00Z"),
    },
  });
  // 31-oct 23:30 local = 01-nov 03:30 UTC (octubre); 01-dic 00:30 local =
  // 01-dic 04:30 UTC (diciembre).
  await seedSale({
    at: "2026-11-01T03:30:00Z",
    ...S_OCT,
    session: sessionClosed,
  });
  await seedSale({
    at: "2026-12-01T04:30:00Z",
    ...S_DEC,
    session: sessionClosed,
  });
  await seedSale({
    at: "2026-11-15T15:00:00Z",
    total: GV_NOV,
    tax: 0,
    cost: 100,
    gv: true,
    session: sessionClosed,
  });
  await seedSale({
    at: "2026-11-15T16:00:00Z",
    total: VOIDED_NOV,
    tax: 152.39,
    cost: 400,
    status: "voided",
    session: sessionClosed,
  });
  await seedReturn(s1, R1, "2026-12-05T15:00:00Z", "cash");
  await seedReturn(s2, R2, "2026-11-20T15:00:00Z", "credit_note");

  const ec = await db.expenseCategory.create({
    data: { name: "Alquiler reportes" },
  });
  for (const amount of EXPENSES_NOV)
    await db.expense.create({
      data: {
        categoryId: ec.id,
        amount,
        method: "cash",
        description: "Gasto de noviembre",
        date: new Date("2026-11-08T15:00:00Z"),
      },
    });
  await db.expense.create({
    data: {
      categoryId: ec.id,
      amount: 999,
      method: "cash",
      description: "Gasto anulado",
      voided: true,
      date: new Date("2026-11-09T15:00:00Z"),
    },
  });
  await db.expense.create({
    data: {
      categoryId: ec.id,
      amount: 150,
      method: "cash",
      description: "Gasto de diciembre",
      date: new Date("2026-12-02T15:00:00Z"),
    },
  });

  await movement("waste", -2, 50, "Producto dañado", "2026-11-06T15:00:00Z");
  await movement(
    "supplier_return",
    -1,
    100,
    "Devolución a proveedor",
    "2026-11-07T15:00:00Z",
  );
  await movement(
    "count",
    -1,
    40,
    "Conteo físico mensual",
    "2026-11-25T15:00:00Z",
  );
  await movement(
    "adjustment",
    -1,
    THEFT_WITH_WORD_COUNT,
    "Robo detectado durante el conteo semanal",
    "2026-11-26T15:00:00Z",
  );
  await movement(
    "adjustment",
    -3,
    20,
    "Corrección: se cargó doble en la recepción",
    "2026-11-27T15:00:00Z",
  );
  await movement(
    "adjustment",
    5,
    20,
    "Entrada encontrada",
    "2026-11-27T16:00:00Z",
  );
  // Conteo de la puesta en marcha (antes del 16-oct): corrección, no merma.
  await movement("count", -1, 30, "Conteo inicial", "2026-10-10T15:00:00Z");

  reports = new ReportsController(db as any);
  ownerNov = await dash(NOV);
}, 240_000);
afterAll(async () => {
  await db?.$disconnect();
  await database?.stop();
  await rm(dataDir, { recursive: true, force: true });
});

// ---------------------------------------------------------------------------
describe("Tablero de noviembre: totales contra los datos sembrados", () => {
  it("cuenta 4 facturas vigentes (sin la anulada ni la de GV)", () => {
    expect(ownerNov.invoices).toBe(4);
  });
  it("ventas (revenue) = Σ totales − devoluciones hechas en el mes", () => {
    expect(ownerNov.revenue).toBe(novRevenue);
  });
  it("ITBIS = Σ ITBIS − ITBIS devuelto", () => {
    expect(ownerNov.tax).toBe(novTax);
  });
  it("ventas sin ITBIS = ventas − ITBIS", () => {
    expect(ownerNov.netSales).toBe(novNet);
    expect(ownerNov.netSales).toBe(r2(ownerNov.revenue - ownerNov.tax));
  });
  it("costo = Σ costos − costo devuelto", () => {
    expect(ownerNov.costTotal).toBe(novCost);
  });
  it("ganancia bruta (fiscal) = ventas sin ITBIS − costo", () => {
    expect(ownerNov.grossProfit).toBe(r2(novNet - novCost));
  });
  it("ganancia de la dueña (profit) = ventas con ITBIS − costo", () => {
    expect(ownerNov.profit).toBe(r2(novRevenue - novCost));
  });
  it("gastos = sólo los vigentes del mes (sin el anulado ni los de diciembre)", () => {
    expect(ownerNov.expenses).toBe(novExpenses);
  });
  it("comisiones bancarias = comisión de la tarjeta + comisión del abono del mes", () => {
    expect(ownerNov.fees).toBe(novFees);
  });
  it("merma de inventario (como la clasifica hoy el código)", () => {
    expect(ownerNov.inventoryLoss).toBe(novLossAsCoded);
  });
  it("devoluciones a proveedor aparte dentro de la merma", () => {
    expect(ownerNov.supplierReturns).toBe(LOSS_SUPPLIER);
  });
  it("ganancia neta = ventas sin ITBIS − costo − gastos − comisiones − merma", () => {
    expect(ownerNov.netProfit).toBe(
      r2(novNet - novCost - novExpenses - novFees - novLossAsCoded),
    );
  });
  it("identidad: netProfit = profit − ITBIS − gastos − comisiones − merma", () => {
    expect(ownerNov.netProfit).toBe(
      r2(
        ownerNov.profit -
          ownerNov.tax -
          ownerNov.expenses -
          ownerNov.fees -
          ownerNov.inventoryLoss,
      ),
    );
  });
  it("identidad: netProfit = grossProfit − gastos − comisiones − merma", () => {
    expect(ownerNov.netProfit).toBe(
      r2(
        ownerNov.grossProfit -
          ownerNov.expenses -
          ownerNov.fees -
          ownerNov.inventoryLoss,
      ),
    );
  });
  it("margen = (ventas − costo) ÷ ventas × 100, sin restar ITBIS", () => {
    expect(ownerNov.margin).toBe(
      r2(((novRevenue - novCost) / novRevenue) * 100),
    );
  });
  it("ticket promedio = ventas ÷ facturas", () => {
    expect(ownerNov.ticketAverage).toBe(r2(novRevenue / 4));
  });
  it("GV va aparte: su venta no suma en ventas y sale en gv", () => {
    expect(ownerNov.gv).toEqual({ total: GV_NOV, count: 1 });
  });
  it("la venta anulada no suma en nada", () => {
    expect(ownerNov.revenue).not.toBe(r2(novRevenue + VOIDED_NOV));
    expect(ownerNov.invoices).toBe(4);
  });
  it("el desglose diario suma lo mismo que ventas", () => {
    expect(sum(ownerNov.daily.map((d: any) => d.total))).toBe(novRevenue);
  });
  it("el desglose por categoría suma lo mismo que ventas", () => {
    expect(sum(ownerNov.category.map((c: any) => c.total))).toBe(novRevenue);
  });
  it("el desglose por forma de pago suma lo mismo que ventas", () => {
    expect(sum(ownerNov.payments.map((p: any) => p.amount))).toBe(novRevenue);
  });
  it("el desglose por vendedora suma lo mismo que ventas", () => {
    expect(sum(ownerNov.sellers.map((s: any) => s.total))).toBe(novRevenue);
  });
  it("tendencia contra los 30 días previos (que incluyen la venta del 31-oct)", () => {
    expect(ownerNov.trend).toBe(
      r2(((novRevenue - S_OCT.total) / S_OCT.total) * 100),
    );
  });
  it("sin ventas el año anterior no hay comparación interanual", () => {
    expect(ownerNov.yearOverYear).toBeNull();
    expect(ownerNov.previousYearRevenue).toBe(0);
  });
});

// ---------------------------------------------------------------------------
describe("Límites de fecha en America/Santo_Domingo", () => {
  it("una venta a las 23:30 del último día del mes cuenta en ese mes", () => {
    const day = ownerNov.daily.find((d: any) => d.day === "2026-11-30");
    expect(day?.total).toBe(S3.total);
  });
  it("la venta de las 23:30 del 30-nov no aparece en diciembre", async () => {
    const dec = await dash(DEC);
    expect(dec.daily.find((d: any) => d.day === "2026-11-30")).toBeUndefined();
    // Diciembre: su venta menos R1, devuelta el 5-dic (DECISIONES 13).
    expect(dec.revenue).toBe(r2(S_DEC.total - R1.total));
  });
  it("la venta de las 00:30 del 1-dic cuenta en diciembre y no en noviembre", async () => {
    const dec = await dash(DEC);
    expect(dec.daily.find((d: any) => d.day === "2026-12-01")?.total).toBe(
      S_DEC.total,
    );
    expect(
      ownerNov.daily.find((d: any) => d.day === "2026-12-01"),
    ).toBeUndefined();
  });
  it("la venta de las 23:30 del 31-oct cuenta en octubre", async () => {
    const oct = await dash(OCT);
    expect(oct.revenue).toBe(S_OCT.total);
    expect(oct.daily.find((d: any) => d.day === "2026-10-31")?.total).toBe(
      S_OCT.total,
    );
  });
  it("consulta de un solo día (30-nov) trae sólo la venta de las 23:30", async () => {
    const day = await dash({ from: "2026-11-30", to: "2026-11-30" });
    expect(day.revenue).toBe(S3.total);
    expect(day.invoices).toBe(1);
  });
  it("consulta de un solo día (1-dic) trae sólo la venta de las 00:30", async () => {
    const day = await dash({ from: "2026-12-01", to: "2026-12-01" });
    expect(day.revenue).toBe(S_DEC.total);
    expect(day.invoices).toBe(1);
  });
  it("fechas con hora explícita (-04:00) dan lo mismo que fechas solas", async () => {
    const withTime = await dash({
      from: "2026-11-01T00:00:00-04:00",
      to: "2026-11-30T23:59:59.999-04:00",
    });
    expect(withTime.revenue).toBe(ownerNov.revenue);
    expect(withTime.invoices).toBe(ownerNov.invoices);
  });
  it("rango invertido se rechaza", async () => {
    await expect(
      dash({ from: "2026-11-30", to: "2026-11-01" }),
    ).rejects.toThrow(/inválido/);
  });
  it("ingresos por día: la venta de las 23:30 cae en el 30-nov", async () => {
    const rows = await income(NOV);
    expect(rows.find((r) => r.day === "2026-11-30")?.sold).toBe(S3.total);
    expect(rows.find((r) => r.day === "2026-11-30")?.transfer).toBe(S3.total);
  });
  it("ingresos por día de diciembre no traen la venta del 30-nov", async () => {
    const rows = await income(DEC);
    expect(rows.find((r) => r.day === "2026-11-30")).toBeUndefined();
  });
  it("tablero anual: cada venta cae en su mes local", async () => {
    const year: any = await reports.dashboardYear({ year: "2026" }, owner);
    expect(year.months[9].revenue).toBe(S_OCT.total);
    expect(year.months[10].invoices).toBe(4);
    expect(year.months[11].invoices).toBe(1);
  });
  it("tablero anual: noviembre coincide con el tablero del mes", async () => {
    const year: any = await reports.dashboardYear({ year: "2026" }, owner);
    expect(year.months[10].revenue).toBe(ownerNov.revenue);
    expect(year.months[10].profit).toBe(ownerNov.profit);
  });
  it("el conteo de la puesta en marcha (antes del 16-oct) es corrección, no merma", async () => {
    const oct = await dash(OCT);
    expect(oct.countCorrections).toBe(30);
    expect(oct.inventoryLoss).toBe(0);
  });
});

// ---------------------------------------------------------------------------
describe("Informe de ingresos por día (income-report)", () => {
  it("dinero recibido en noviembre = efectivo + tarjeta + transferencia + abono", async () => {
    const rows = await income(NOV);
    expect(sum(rows.map((r) => r.moneyIn))).toBe(
      r2(S1.total + S2.total + S3.total + 400),
    );
  });
  it("crédito generado en noviembre = la venta a crédito", async () => {
    const rows = await income(NOV);
    expect(sum(rows.map((r) => r.creditGenerated))).toBe(S4.total);
  });
  it("cobro de crédito con tarjeta en noviembre = el abono", async () => {
    const rows = await income(NOV);
    expect(sum(rows.map((r) => r.collectionCard))).toBe(400);
  });
  it("devoluciones de noviembre (por fecha de devolución) = R2", async () => {
    const rows = await income(NOV);
    expect(sum(rows.map((r) => r.returns))).toBe(-R2.total);
  });
  it("devoluciones de diciembre = R1, y su reembolso en efectivo resta del efectivo", async () => {
    const rows = await income(DEC);
    expect(sum(rows.map((r) => r.returns))).toBe(-R1.total);
    expect(sum(rows.map((r) => r.cash))).toBe(r2(S_DEC.total - R1.total));
  });
  it("la venta de GV no entra; con gv=only sale sola", async () => {
    const only = await income(NOV, "only");
    expect(sum(only.map((r) => r.sold))).toBe(GV_NOV);
  });
  it("la venta anulada no entra", async () => {
    const rows = await income(NOV);
    expect(sum(rows.map((r) => r.sold))).not.toBe(
      r2(novGrossSales - R2.total + VOIDED_NOV),
    );
  });

  // HALLAZGO M2 (resuelto el 18-dic): el tablero descontaba cada devolución en
  // el mes de la VENTA («opción A»), pero el informe de ingresos la descuenta
  // en el mes en que se HIZO (income-report.ts, `r."createdAt"`). Con R1 (venta
  // de noviembre, devuelta en diciembre) los dos informes no cuadraban
  // (noviembre 4422.00 vs 5012.00; diciembre 800.00 vs 210.00). La dueña
  // decidió contar la devolución en el período de SU fecha (DECISIONES 13) y
  // todos los informes de ventas y dinero la siguen: el tablero, el año, el
  // desglose, el informe formal, por vendedor y por forma de pago, los grupos
  // Ventas, Margen y Dinero (net-lines.ts).
  it("M2: noviembre vendido neto es igual en el tablero y en ingresos por día", async () => {
    expect(await incomeSold(NOV)).toBe(ownerNov.revenue);
  });
  it("M2: diciembre vendido neto es igual en el tablero y en ingresos por día", async () => {
    const dec = await dash(DEC);
    expect(await incomeSold(DEC)).toBe(dec.revenue);
  });
  it("M2 (detalle): la devolución de otro mes (R1) baja diciembre, no noviembre", async () => {
    const dec = await dash(DEC);
    expect(ownerNov.revenue).toBe(r2(novGrossSales - R2.total));
    expect(ownerNov.revenue).toBe(5012);
    expect(await incomeSold(NOV)).toBe(5012);
    expect(dec.revenue).toBe(r2(S_DEC.total - R1.total));
    expect(dec.revenue).toBe(210);
    expect(await incomeSold(DEC)).toBe(210);
    // El día de diciembre en que se hizo R1 lleva la resta.
    expect(dec.daily.find((d: any) => d.day === "2026-12-05")?.total).toBe(
      -R1.total,
    );
    expect(
      ownerNov.daily.find((d: any) => d.day === "2026-11-05")?.total,
    ).toBe(S1.total);
  });
  it("M2: sumando octubre a diciembre los dos informes sí coinciden", async () => {
    const q = { from: "2026-10-01", to: "2026-12-31" };
    const all = await dash(q);
    expect(await incomeSold(q)).toBe(all.revenue);
  });
  it("M2: una devolución en el mismo mes de la venta no descuadra (R2)", async () => {
    const rows = await income(NOV);
    const day20 = rows.find((r) => r.day === "2026-11-20");
    expect(day20?.returns).toBe(-R2.total);
  });
});

// ---------------------------------------------------------------------------
// DECISIONES 13 (18-dic): R1 (venta S1 del 5-nov, cajera «Cajera Reportes»,
// categoría «Suplementos reportes», reembolso en efectivo) se devolvió el
// 5-dic. Baja diciembre en cada informe y dimensión (día de la devolución,
// cajera y categoría de la venta original, forma del reembolso) y no toca
// noviembre.
describe("Devolución de un mes anterior: cuenta en el mes de la devolución", () => {
  let dec: any;
  const decNet = r2(S_DEC.total - R1.total);
  const formal = async (date: string) => {
    const res = fakeRes();
    await new FormalReportController(db as any).get(
      owner,
      { period: "month", date },
      res,
    );
    return res.body;
  };
  beforeAll(async () => {
    dec = await dash(DEC);
  });
  it("tablero: ventas, ITBIS y costo de diciembre bajan con R1", () => {
    expect(dec.revenue).toBe(decNet);
    expect(dec.tax).toBe(r2(S_DEC.tax - R1.tax));
    expect(dec.costTotal).toBe(r2(S_DEC.cost - R1.cost));
    expect(dec.profit).toBe(r2(decNet - (S_DEC.cost - R1.cost)));
    expect(dec.invoices).toBe(1);
  });
  it("tablero: noviembre no la descuenta (sigue con su venta S1 entera)", () => {
    expect(ownerNov.revenue).toBe(r2(novGrossSales - R2.total));
    expect(ownerNov.costTotal).toBe(r2(sum(NOV_SALES.map((x) => x.cost)) - R2.cost));
  });
  it("tablero: la resta va al día de la devolución (5-dic)", () => {
    expect(dec.daily.find((d: any) => d.day === "2026-12-05")?.total).toBe(
      -R1.total,
    );
    expect(sum(dec.daily.map((d: any) => d.total))).toBe(decNet);
  });
  it("tablero: vendedora y categoría son las de la venta original", () => {
    expect(dec.sellers).toEqual([{ name: seller.name, total: decNet }]);
    expect(
      dec.category.find((c: any) => c.name === "Suplementos reportes")?.total,
    ).toBe(decNet);
  });
  it("tablero: el reembolso en efectivo resta del efectivo de diciembre", () => {
    expect(dec.payments.find((p: any) => p.name === "cash")?.amount).toBe(
      decNet,
    );
    expect(sum(dec.payments.map((p: any) => p.amount))).toBe(decNet);
  });
  it("tablero anual: R1 baja diciembre (venta y costo), no noviembre", async () => {
    const year: any = await reports.dashboardYear({ year: "2026" }, owner);
    expect(year.months[10].revenue).toBe(ownerNov.revenue);
    expect(year.months[11].revenue).toBe(decNet);
    expect(year.months[11].cost).toBe(r2(S_DEC.cost - R1.cost));
    expect(year.months[11].profit).toBe(dec.profit);
  });
  it("desglose del mes: la categoría de la venta original baja en diciembre", async () => {
    const nov: any = await reports.dashboardBreakdown(NOV, owner);
    const d: any = await reports.dashboardBreakdown(DEC, owner);
    expect(nov.revenue).toBe(ownerNov.revenue);
    expect(d.revenue).toBe(decNet);
    expect(d.cost).toBe(r2(S_DEC.cost - R1.cost));
    expect(
      d.categories.find((c: any) => c.name === "Suplementos reportes")?.revenue,
    ).toBe(decNet);
    expect(
      sum(
        d.payments
          .filter((p: any) => p.method === "cash")
          .map((p: any) => p.amount),
      ),
    ).toBe(decNet);
  });
  it("informes por vendedor y por forma de pago: R1 en diciembre", async () => {
    expect(await reportRows("by-seller", DEC)).toEqual([
      { Vendedor: seller.name, Ventas: decNet },
    ]);
    expect(
      (await reportRows("by-seller", NOV)).find(
        (r) => r.Vendedor === seller.name,
      )?.Ventas,
    ).toBe(ownerNov.revenue);
    const pay = await reportRows("by-payment", DEC);
    expect(pay.find((r) => r.Método === "cash")?.Ventas).toBe(decNet);
  });
  it("estado de resultados de diciembre = tablero de diciembre", async () => {
    const rows = await reportRows("income-statement", DEC);
    expect(rows.find((r) => /^Ventas sin ITBIS/.test(r.Concepto))?.Monto).toBe(
      dec.netSales,
    );
    expect(dec.netSales).toBe(r2(decNet - (S_DEC.tax - R1.tax)));
  });
  it("informe formal: R1 resta en diciembre (total y categoría), no en noviembre", async () => {
    const [nov, d] = [await formal("2026-11"), await formal("2026-12")];
    expect(nov.totals.sold).toBe(ownerNov.revenue);
    expect(nov.totals.returns).toBe(1);
    expect(d.totals.sold).toBe(decNet);
    expect(d.totals.cost).toBe(r2(S_DEC.cost - R1.cost));
    expect(d.totals.returns).toBe(1);
    expect(
      d.categories.find((c: any) => c.name === "Suplementos reportes")?.sold,
    ).toBe(decNet);
    // El formal y el informe de ingresos por día ya cuentan lo mismo.
    expect(await incomeSold(DEC)).toBe(d.totals.sold);
  });
  it("grupo Ventas: cajera y categoría de diciembre netas de R1, una factura", async () => {
    const ranking = await reportRows("ranking-cajeras", DEC);
    expect(ranking).toHaveLength(1);
    expect(ranking[0]["Ventas netas"]).toBe(decNet);
    expect(ranking[0].Facturas).toBe(1);
    const cat = await reportRows("ventas-categoria-mes", DEC);
    expect(
      cat.find((r) => r.Categoría === "Suplementos reportes")?.["Ventas netas"],
    ).toBe(decNet);
    const hours = await reportRows("ventas-por-hora", DEC);
    expect(sum(hours.map((r) => r["Ventas netas"]))).toBe(decNet);
    expect(sum(hours.map((r) => r.Facturas))).toBe(1);
  });
  it("grupo Margen y Dinero: R1 resta en diciembre", async () => {
    const margin = await reportRows("margen-por-categoria", DEC);
    expect(
      margin.find((r) => r.Categoría === "Suplementos reportes")?.Venta,
    ).toBe(decNet);
    const months = await reportRows("formas-pago-mes", {
      from: "2026-11-01",
      to: "2026-12-31",
    });
    expect(months.find((r) => r.Mes === "2026-11")?.Total).toBe(
      ownerNov.revenue,
    );
    expect(months.find((r) => r.Mes === "2026-12")?.Total).toBe(decNet);
    expect(months.find((r) => r.Mes === "2026-12")?.Efectivo).toBe(decNet);
    const byCategory = await reportRows("formas-pago-categoria", DEC);
    expect(
      byCategory.find((r) => r.Categoría === "Suplementos reportes")?.Total,
    ).toBe(decNet);
  });
});

// ---------------------------------------------------------------------------
describe("Merma: clasificación por el texto del motivo (A2)", () => {
  it("la merma (waste) cuenta como pérdida", async () => {
    const q = { from: "2026-11-06", to: "2026-11-06" };
    expect((await dash(q)).inventoryLoss).toBe(LOSS_WASTE);
  });
  it("la devolución a proveedor cuenta como pérdida y aparte", async () => {
    const d = await dash({ from: "2026-11-07", to: "2026-11-07" });
    expect(d.inventoryLoss).toBe(LOSS_SUPPLIER);
    expect(d.supplierReturns).toBe(LOSS_SUPPLIER);
  });
  it("un conteo físico posterior al 16-oct es merma", async () => {
    const d = await dash({ from: "2026-11-25", to: "2026-11-25" });
    expect(d.inventoryLoss).toBe(LOSS_COUNT);
    expect(d.countCorrections).toBe(0);
  });
  it("un ajuste positivo no es merma ni corrección", async () => {
    const d = await dash({ from: "2026-11-27", to: "2026-11-27" });
    expect(d.inventoryLoss).toBe(CORRECTION_WITHOUT_WORD);
  });

  // HALLAZGO A2: COUNT_CORRECTION_SQL (inventory.ts) decide si un ajuste
  // negativo es «corrección del conteo» (no resta de la ganancia) por
  // palabras sueltas en el motivo (conteo|teddy|auditor|reversa|…). Un robo
  // real cuyo motivo dice «conteo» desaparece de la merma. Visto el 26-nov:
  // inventoryLoss 0.00 y countCorrections 80.00.
  it.fails(
    "A2: un robo descubierto «durante el conteo» cuenta como merma",
    async () => {
      const d = await dash({ from: "2026-11-26", to: "2026-11-26" });
      expect(d.inventoryLoss).toBe(THEFT_WITH_WORD_COUNT);
    },
  );
  // HALLAZGO A2 (al revés): una corrección de un error de captura sin
  // ninguna de esas palabras cuenta como merma y baja la ganancia neta.
  // Visto el 27-nov: inventoryLoss 60.00 y countCorrections 0.00.
  it.fails(
    "A2: una corrección de captura («se cargó doble») no cuenta como merma",
    async () => {
      const d = await dash({ from: "2026-11-27", to: "2026-11-27" });
      expect(d.countCorrections).toBe(CORRECTION_WITHOUT_WORD);
      expect(d.inventoryLoss).toBe(0);
    },
  );
  it("A2 (detalle): cifras observadas en noviembre", () => {
    expect(ownerNov.inventoryLoss).toBe(300);
    expect(ownerNov.countCorrections).toBe(80);
  });
  it.fails(
    "A2: la merma de noviembre incluye el robo y excluye la corrección de captura",
    () => {
      expect(ownerNov.inventoryLoss).toBe(
        r2(LOSS_WASTE + LOSS_SUPPLIER + LOSS_COUNT + THEFT_WITH_WORD_COUNT),
      );
    },
  );
});

// ---------------------------------------------------------------------------
describe("M3 · lo que ve cada rol del mismo período", () => {
  let mgr: any, acc: any, view: any;
  beforeAll(async () => {
    mgr = await dash(NOV, manager);
    acc = await dash(NOV, accountant);
    view = await dash(NOV, viewer);
  });
  const fields = [
    "revenue",
    "tax",
    "netSales",
    "costTotal",
    "grossProfit",
    "profit",
    "expenses",
    "fees",
    "inventoryLoss",
    "netProfit",
    "margin",
  ];
  // M3 NO se reproduce entre gerente y dueña: el rol de gerente
  // (permissions.manager) tiene sale:manage y profit:read, así que
  // canViewCashExpected es verdadero y no se le ocultan los pagos de cajas
  // abiertas. Pruebas normales.
  it.each(fields)("gerente y dueña ven el mismo %s", (field) => {
    expect(mgr[field]).toBe(ownerNov[field]);
  });
  it.each(["revenue", "fees", "netProfit"])(
    "quien sólo tiene reports:read + profit:read ve el mismo %s que la dueña",
    (field) => {
      expect(acc[field]).toBe(ownerNov[field]);
    },
  );
  it("el gerente puede ver el esperado de caja (por eso no se le oculta nada)", () => {
    expect(canViewCashExpected(manager)).toBe(true);
    expect(canViewCashExpected(viewer)).toBe(false);
  });
  it("quien no puede ver el esperado no recibe ganancia neta ni comisiones (no ve otra cifra)", () => {
    expect(view.netProfit).toBeUndefined();
    expect(view.fees).toBeUndefined();
  });
  it("a quien no ve el esperado se le oculta el cobro con tarjeta de la caja abierta", () => {
    expect(view.payments.find((p: any) => p.name === "card")).toBeUndefined();
    expect(ownerNov.payments.find((p: any) => p.name === "card")?.amount).toBe(
      S2.total,
    );
  });
});

// ---------------------------------------------------------------------------
describe("Estado de resultados (income-statement) y etiquetas", () => {
  let rows: any[];
  const monto = (label: RegExp) =>
    rows.find((r) => label.test(r.Concepto))?.Monto;
  beforeAll(async () => {
    rows = await reportRows("income-statement", NOV);
  });
  it("trae las 7 filas del estado", () => {
    expect(rows).toHaveLength(7);
  });
  it("ventas sin ITBIS del estado = netSales del tablero", () => {
    expect(monto(/^Ventas sin ITBIS/)).toBe(ownerNov.netSales);
  });
  it("ganancia neta del estado = netProfit del tablero", () => {
    expect(monto(/^Ganancia neta/)).toBe(ownerNov.netProfit);
  });
  it("las filas cuadran: ventas sin ITBIS − costo − gastos − comisiones − merma = neta", () => {
    expect(
      r2(
        monto(/^Ventas sin ITBIS/) -
          monto(/^Costo/) -
          monto(/^Gastos/) -
          monto(/^Comisiones/) -
          monto(/^Mermas/),
      ),
    ).toBe(monto(/^Ganancia neta/));
  });
  // HALLAZGO etiqueta (corregido; reports.ts, income-statement): la fila se
  // llamaba «Ganancia bruta (ventas con ITBIS − costo)» pero mostraba
  // grossProfit, que es ventas SIN ITBIS − costo (2187.46; con ITBIS sería
  // 2952.00; cifras con R1 en diciembre, DECISIONES 13). Se corrigió el rótulo, no la cifra: ahora dice «sin ITBIS» y
  // bruta − gastos − comisiones − merma = la neta mostrada.
  it("la fila «Ganancia bruta» dice lo que muestra: ventas sin ITBIS − costo", () => {
    const row = rows.find((r) => /^Ganancia bruta/.test(r.Concepto));
    expect(row.Concepto).toBe("Ganancia bruta (ventas sin ITBIS − costo)");
    expect(row.Monto).toBe(r2(ownerNov.netSales - ownerNov.costTotal));
    expect(
      r2(
        row.Monto - monto(/^Gastos/) - monto(/^Comisiones/) - monto(/^Mermas/),
      ),
    ).toBe(monto(/^Ganancia neta/));
  });
  it("detalle: la fila de ganancia bruta muestra ventas SIN ITBIS − costo", () => {
    expect(monto(/^Ganancia bruta/)).toBe(ownerNov.grossProfit);
    expect(monto(/^Ganancia bruta/)).toBe(2187.46);
    expect(r2(ownerNov.revenue - ownerNov.costTotal)).toBe(2952);
  });
  it("el informe de gastos suma lo mismo que el tablero", async () => {
    const expenses = await reportRows("expenses", NOV);
    expect(sum(expenses.map((e) => e.Monto))).toBe(ownerNov.expenses);
  });
  it("quien no tiene profit:read no puede pedir el estado de resultados", async () => {
    await expect(reportRows("income-statement", NOV, viewer)).rejects.toThrow();
  });
});
