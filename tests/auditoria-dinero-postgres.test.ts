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
import { lineTotals, saleSchema } from "../packages/shared/src/index";
import { SalesController } from "../apps/api/src/sales";
import {
  CashController,
  cashCloseRequiresNote,
  cashExpected,
} from "../apps/api/src/cash";

// Auditoría de dinero (18-dic-2026) con PostgreSQL real: ventas, caja,
// anulaciones y devoluciones de punta a punta por los controladores reales.
// Todos los datos son inventados. Los hallazgos que se reproducen quedan con
// it.fails(...) y la expectativa CORRECTA, para que la suite siga en verde y
// la prueba avise (fallando) el día que se corrijan.
const root = resolve(fileURLToPath(new URL("..", import.meta.url)));
const requireApi = createRequire(join(root, "apps/api/package.json"));
const PrismaClient = requireApi("@prisma/client").PrismaClient;
const bcrypt = requireApi("bcryptjs");
requireApi("reflect-metadata");
const prismaCli = requireApi.resolve("prisma/build/index.js");
const run = promisify(execFile);
const DB_NAME = "nexora_auditoria_dinero";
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
let sales: SalesController, cash: CashController;
let owner: any;
let customerId: string;
let category: string;
const MANAGER_PIN = "246813";
const BRANCH = "main";

const n = (v: unknown) => Number(v);
const cents = (v: unknown) => Math.round(Number(v) * 100);
const errorOf = async (p: Promise<unknown>) => {
  try {
    await p;
    return null;
  } catch (e: any) {
    return e;
  }
};
const messageOf = async (p: Promise<unknown>) => {
  const e = await errorOf(p);
  return e ? String(e?.response?.message ?? e?.message ?? e) : "";
};

async function person(
  name: string,
  permissions: string[],
  pin = "135791",
  branchId = BRANCH,
) {
  const role = await db.role.create({
    data: { name: name + " " + randomUUID(), permissions },
  });
  const user = await db.user.create({
    data: {
      name,
      email: `qa-${randomUUID()}@example.invalid`,
      passwordHash: "x",
      pinHash: await bcrypt.hash(pin, 4),
      roleId: role.id,
      branchId,
    },
  });
  return {
    id: user.id,
    name,
    email: user.email,
    role: permissions.includes("*") ? "admin" : "test",
    permissions,
    branchId,
  };
}
const cajera = (name: string) =>
  person(name, ["sale:write", "cash:write", "customers:write"]);

async function setSettings(data: Record<string, unknown>, branch = BRANCH) {
  const current = await db.settings.findUnique({ where: { id: branch } });
  const merged = { ...((current?.data as any) ?? {}), ...data };
  await db.settings.upsert({
    where: { id: branch },
    create: { id: branch, data: merged },
    update: { data: merged },
  });
}
type V = { id: string; price: number; cost: number; taxRate: number };
async function variant(
  cost: number,
  price: number,
  stock = 100,
  opts: { taxRate?: number; branchId?: string; categoryId?: string } = {},
): Promise<V> {
  const product = await db.product.create({
    data: {
      name: "Producto prueba " + randomUUID().slice(0, 6),
      sku: "P-" + randomUUID(),
      categoryId: opts.categoryId ?? category,
      taxRate: opts.taxRate ?? 18,
      branchId: opts.branchId ?? BRANCH,
    },
  });
  const v = await db.variant.create({
    data: {
      productId: product.id,
      sku: "V-" + randomUUID(),
      barcode: "B-" + randomUUID(),
      costAvg: cost,
      price,
      stock,
      branchId: opts.branchId ?? BRANCH,
    },
  });
  return { id: v.id, price, cost, taxRate: opts.taxRate ?? 18 };
}
const stockOf = async (v: V) =>
  n((await db.variant.findUniqueOrThrow({ where: { id: v.id } })).stock);

type Line = { v: V; qty?: number; discountPercent?: number };
// Total que debería cobrar la caja, con la misma fórmula compartida.
const expectedTotal = (lines: Line[], globalDiscount = 0) =>
  lines.reduce(
    (sum, l) =>
      sum +
      cents(
        lineTotals(
          l.qty ?? 1,
          l.v.price,
          100 -
            ((100 - (l.discountPercent ?? 0)) * (100 - globalDiscount)) / 100,
          l.v.taxRate,
          true,
        ).total,
      ),
    0,
  ) / 100;

async function openCash(actor: any, openingAmount = 0) {
  return (
    await cash.open(
      { openingAmount, openingNote: "Apertura de prueba de auditoría" },
      actor,
    )
  ).id as string;
}
const buildSale = (
  actor: any,
  cashSessionId: string,
  lines: Line[],
  payments?: any[],
  extra: Record<string, unknown> = {},
) => {
  const total = expectedTotal(lines, Number(extra.globalDiscount ?? 0));
  const discounted =
    Number(extra.globalDiscount ?? 0) > 0 ||
    lines.some((l) => (l.discountPercent ?? 0) > 0);
  return saleSchema.parse({
    offlineUuid: randomUUID(),
    customerId,
    cashSessionId,
    items: lines.map((l) => ({
      variantId: l.v.id,
      qty: l.qty ?? 1,
      discountPercent: l.discountPercent ?? 0,
    })),
    payments: payments ?? [{ method: "cash", amount: total, tendered: total }],
    ...(discounted ? { discountReason: "Descuento de prueba" } : {}),
    ...extra,
  });
};
const sell = (
  actor: any,
  cashSessionId: string,
  lines: Line[],
  payments?: any[],
  extra: Record<string, unknown> = {},
) =>
  sales.complete(
    actor,
    buildSale(actor, cashSessionId, lines, payments, extra),
  ) as Promise<any>;
const saleRow = (id: string) =>
  db.sale.findUniqueOrThrow({
    where: { id },
    include: { items: true, payments: true, returns: true },
  });
const expectedOf = async (sessionId: string) =>
  cashExpected(
    db,
    await db.cashSession.findUniqueOrThrow({ where: { id: sessionId } }),
  );
const card = (amount: number) => ({
  method: "card",
  amount,
  tendered: amount,
  cardLast4: "4242",
  approvalCode: "AP" + Math.floor(Math.random() * 1e6),
});
const transfer = (amount: number) => ({
  method: "transfer",
  amount,
  tendered: amount,
  bank: "Banco de prueba",
  reference: "REF-" + randomUUID().slice(0, 8),
});
// Cierre exacto (lo contado = lo esperado) hecho por la dueña.
async function closeExact(sessionId: string, actor = owner) {
  const exp = await expectedOf(sessionId);
  return cash.close(
    sessionId,
    {
      countedCash: n(exp.cash),
      countedCard: n(exp.card),
      countedTransfer: n(exp.transfer),
      batchNumber: "LOTE-4081",
    },
    actor,
  ) as Promise<any>;
}
const sessionRow = (id: string) =>
  db.cashSession.findUniqueOrThrow({ where: { id } });
// Diferencia de efectivo/tarjeta recalculada desde cero (contado − esperado).
async function liveDifference(sessionId: string) {
  const s = await sessionRow(sessionId);
  const exp = await expectedOf(sessionId);
  const vouchers = n((s.closeDetails as any)?.vouchers ?? 0);
  return {
    cash: (cents(s.countedCash) + cents(vouchers) - cents(exp.cash)) / 100,
    card: (cents(s.countedCard) - cents(exp.card)) / 100,
  };
}
const voidIt = (id: string, actor = owner) =>
  sales.voidSale(id, { reason: "Anulación de prueba" }, actor);
const futureDate = () => new Date(Date.now() + 15 * 86400000).toISOString();

beforeAll(async () => {
  dataDir = await mkdtemp(join(tmpdir(), "nexora-auditoria-dinero-"));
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
  db = new PrismaClient({
    datasources: { db: { url: url + "?connection_limit=30" } },
  });
  owner = await person("Dueña Prueba", ["*"]);
  await person(
    "Gerente Prueba",
    ["sale:write", "sale:manage", "cash:write", "profit:read", "reports:read"],
    MANAGER_PIN,
  );
  await setSettings({
    taxIncluded: true,
    allowCreditSales: true,
    creditApprovalThreshold: 1000000,
    receivableShiftLimit: 1000000,
    cardFeePercent: 2.5,
  });
  customerId = (await db.customer.create({ data: { name: "Clienta Prueba" } }))
    .id;
  category = (
    await db.category.create({ data: { name: "Suplementos " + randomUUID() } })
  ).id;
  sales = new SalesController(db as any);
  cash = new CashController(db as any);
}, 240_000);
afterAll(async () => {
  await db?.$disconnect();
  await database?.stop();
  await rm(dataDir, { recursive: true, force: true });
});

// ---------------------------------------------------------------------------
describe("L3 · primera venta sin fila de contador, en paralelo", () => {
  // Base recién migrada: la fila "sale:main" del contador no existe. Diez
  // cajeras hacen la primera venta de la tienda a la vez; el upsert del
  // contador (sales.ts, `tx.counter.upsert`) la crea.
  const PARALLEL = 10;
  const outcome = { rejected: [] as string[], numbers: [] as string[] };
  beforeAll(async () => {
    expect(
      await db.counter.findUnique({ where: { key: "sale:" + BRANCH } }),
    ).toBeNull();
    const v = await variant(50, 100, 1000);
    const actors = [];
    for (let i = 0; i < PARALLEL; i++) {
      const a = await cajera("Cajera L3 " + i);
      actors.push({ a, s: await openCash(a, 0) });
    }
    const results = await Promise.allSettled(
      actors.map(({ a, s }) => sell(a, s, [{ v }])),
    );
    for (const res of results)
      if (res.status === "rejected")
        outcome.rejected.push(
          String((res.reason as any)?.code ?? (res.reason as any)?.message) +
            " " +
            JSON.stringify((res.reason as any)?.meta ?? null),
        );
      else outcome.numbers.push(res.value.number);
  }, 120_000);

  // L3 NO se reproduce: Prisma 6.19 hace el upsert del contador con
  // INSERT … ON CONFLICT DO UPDATE (atómico), así que la primera venta en
  // paralelo no choca con la restricción única del contador. Prueba normal.
  it("ninguna de las 10 primeras ventas simultáneas falla por clave única", () => {
    expect(outcome.rejected).toEqual([]);
  });
  it("las primeras ventas quedan FS-0000001…FS-0000010, sin huecos ni repetidos", () => {
    expect([...outcome.numbers].sort()).toEqual(
      Array.from(
        { length: PARALLEL },
        (_, i) => "FS-" + String(i + 1).padStart(7, "0"),
      ),
    );
  });
  it("el contador queda en 10", async () => {
    expect(
      (await db.counter.findUniqueOrThrow({ where: { key: "sale:" + BRANCH } }))
        .value,
    ).toBe(PARALLEL);
  });
});

// ---------------------------------------------------------------------------
describe("Invariantes de la venta: total, líneas, ITBIS, costo y pagos", () => {
  let actor: any, session: string;
  const v: Record<string, V> = {};
  beforeAll(async () => {
    actor = await cajera("Cajera Invariantes");
    session = await openCash(actor, 1000);
    v.a = await variant(350, 590);
    v.b = await variant(120.37, 249.99);
    v.c = await variant(10, 33.33);
    v.d = await variant(800, 1450, 100, { taxRate: 0 });
    v.e = await variant(0.5, 1.01);
  });

  const carts: [string, () => Line[], number][] = [
    ["un artículo", () => [{ v: v.a }], 0],
    ["dos unidades del mismo", () => [{ v: v.a, qty: 2 }], 0],
    ["tres productos distintos", () => [{ v: v.a }, { v: v.b }, { v: v.c }], 0],
    ["precio con centavos y cantidad 7", () => [{ v: v.b, qty: 7 }], 0],
    ["descuento de línea del 10 %", () => [{ v: v.a, discountPercent: 10 }], 0],
    [
      "descuentos de línea distintos",
      () => [
        { v: v.a, discountPercent: 5 },
        { v: v.b, qty: 3, discountPercent: 8 },
      ],
      0,
    ],
    ["descuento global del 7 %", () => [{ v: v.a }, { v: v.c, qty: 3 }], 7],
    [
      "descuento de línea y global combinados",
      () => [{ v: v.b, qty: 2, discountPercent: 4 }, { v: v.c }],
      5,
    ],
    ["producto exento de ITBIS", () => [{ v: v.d }], 0],
    ["mezcla con y sin ITBIS", () => [{ v: v.d }, { v: v.a, qty: 2 }], 0],
    ["importe pequeño con redondeo", () => [{ v: v.e, qty: 3 }], 0],
    ["cantidad fraccionaria", () => [{ v: v.c, qty: 1.5 }], 0],
  ];

  it.each(carts)(
    "%s: total = Σ líneas y subtotal − descuento = total",
    async (_label, lines, global) => {
      const sale = await sell(actor, session, lines(), undefined, {
        globalDiscount: global,
      });
      const row = await saleRow(sale.id);
      const lineSum = row.items.reduce(
        (s: number, i: any) => s + cents(i.lineTotal),
        0,
      );
      expect(cents(row.total)).toBe(lineSum);
      expect(cents(row.subtotal) - cents(row.discountTotal)).toBe(
        cents(row.total),
      );
      expect(n(row.total)).toBe(expectedTotal(lines(), global));
    },
  );

  it.each(carts)(
    "%s: ITBIS = Σ ITBIS de líneas, costo = Σ cantidad × costo y Σ pagos = total",
    async (_label, lines, global) => {
      const sale = await sell(actor, session, lines(), undefined, {
        globalDiscount: global,
      });
      const row = await saleRow(sale.id);
      expect(cents(row.taxTotal)).toBe(
        row.items.reduce((s: number, i: any) => s + cents(i.tax), 0),
      );
      const costCents = row.items.reduce(
        (s: number, i: any) => s + Math.round(n(i.qty) * n(i.unitCost) * 100),
        0,
      );
      expect(Math.abs(cents(row.costTotal) - costCents)).toBeLessThanOrEqual(
        row.items.length,
      );
      expect(
        row.payments.reduce((s: number, p: any) => s + cents(p.amount), 0),
      ).toBe(cents(row.total));
    },
  );

  it("efectivo con vuelto: el pago guarda lo cobrado y el vuelto aparte", async () => {
    const sale = await sell(
      actor,
      session,
      [{ v: v.a }],
      [{ method: "cash", amount: 1000, tendered: 1000 }],
    );
    const row = await saleRow(sale.id);
    expect(n(row.payments[0].amount)).toBe(590);
    expect(n(row.payments[0].change)).toBe(410);
    expect(n(row.payments[0].tendered)).toBe(1000);
  });

  it("efectivo + tarjeta: Σ pagos = total y la comisión de tarjeta es 2.5 %", async () => {
    const sale = await sell(
      actor,
      session,
      [{ v: v.a, qty: 2 }],
      [{ method: "cash", amount: 180, tendered: 180 }, card(1000)],
    );
    const row = await saleRow(sale.id);
    expect(
      row.payments.reduce((s: number, p: any) => s + cents(p.amount), 0),
    ).toBe(cents(row.total));
    const cardPay = row.payments.find((p: any) => p.method === "card");
    expect(n(cardPay.feeAmount)).toBe(25);
  });

  it("transferencia: entra pendiente de verificar y suma al total", async () => {
    const sale = await sell(actor, session, [{ v: v.a }], [transfer(590)]);
    const row = await saleRow(sale.id);
    expect(row.payments[0].status).toBe("pending_verification");
    expect(n(row.payments[0].amount)).toBe(n(row.total));
  });

  it("pago incompleto se rechaza y no crea venta", async () => {
    const before = await db.sale.count();
    expect(
      await messageOf(
        sell(
          actor,
          session,
          [{ v: v.a }],
          [{ method: "cash", amount: 500, tendered: 500 }],
        ),
      ),
    ).toMatch(/Falta completar el pago/);
    expect(await db.sale.count()).toBe(before);
  });

  it("tarjeta por encima del total (generaría vuelto) se rechaza", async () => {
    expect(
      await messageOf(sell(actor, session, [{ v: v.a }], [card(600)])),
    ).toMatch(/no pueden generar cambio/);
  });

  it("tarjeta sin últimos 4 dígitos ni aprobación se rechaza", async () => {
    expect(
      await messageOf(
        sell(
          actor,
          session,
          [{ v: v.a }],
          [{ method: "card", amount: 590, tendered: 590 }],
        ),
      ),
    ).toMatch(/4 dígitos/);
  });

  it("transferencia sin banco ni referencia se rechaza", async () => {
    expect(
      await messageOf(
        sell(
          actor,
          session,
          [{ v: v.a }],
          [{ method: "transfer", amount: 590, tendered: 590 }],
        ),
      ),
    ).toMatch(/banco y referencia/);
  });

  it("total esperado distinto del calculado se rechaza", async () => {
    expect(
      await messageOf(
        sell(actor, session, [{ v: v.a }], undefined, { expectedTotal: 580 }),
      ),
    ).toMatch(/Revisa el total/);
  });

  it("descuento del 100 % (total 0) se rechaza", async () => {
    expect(
      await messageOf(
        sales.complete(
          owner,
          buildSale(
            owner,
            session,
            [{ v: v.a, discountPercent: 100 }],
            [{ method: "cash", amount: 0.01, tendered: 0.01 }],
          ),
        ),
      ),
    ).not.toBe("");
  });

  it("descuento sin motivo se rechaza", async () => {
    const input = buildSale(actor, session, [{ v: v.a, discountPercent: 5 }]);
    delete (input as any).discountReason;
    expect(await messageOf(sales.complete(actor, input))).toMatch(
      /motivo del descuento/,
    );
  });

  it("sin cliente no se vende", async () => {
    const input = buildSale(actor, session, [{ v: v.a }]);
    delete (input as any).customerId;
    expect(await messageOf(sales.complete(actor, input))).toMatch(/cliente/);
  });
});

// ---------------------------------------------------------------------------
describe("Ventas por cobrar: crédito y contraentrega", () => {
  let session: string, v: V;
  beforeAll(async () => {
    session = await openCash(owner, 0);
    v = await variant(200, 500);
  });

  it("crédito total: Σ pagos (incluido el crédito) = total y el saldo es la parte a crédito", async () => {
    const sale = await sell(
      owner,
      session,
      [{ v, qty: 2 }],
      [{ method: "credit", amount: 1000, tendered: 1000 }],
      { creditDueDate: futureDate() },
    );
    const row = await saleRow(sale.id);
    expect(n(row.creditBalance)).toBe(1000);
    expect(
      row.payments.reduce((s: number, p: any) => s + cents(p.amount), 0),
    ).toBe(cents(row.total));
    expect(row.payments[0].status).toBe("pending");
  });

  it("mixto efectivo + crédito: el saldo por cobrar es sólo la parte a crédito", async () => {
    const sale = await sell(
      owner,
      session,
      [{ v }],
      [
        { method: "cash", amount: 200, tendered: 200 },
        { method: "credit", amount: 300, tendered: 300 },
      ],
      { creditDueDate: futureDate() },
    );
    const row = await saleRow(sale.id);
    expect(n(row.creditBalance)).toBe(300);
    expect(n(row.total)).toBe(500);
  });

  it("contraentrega: el saldo por cobrar = monto contraentrega", async () => {
    const sale = await sell(
      owner,
      session,
      [{ v }],
      [{ method: "cod", amount: 500, tendered: 500 }],
      { receivableKind: "cod" },
    );
    const row = await saleRow(sale.id);
    expect(n(row.creditBalance)).toBe(500);
  });

  it("el crédito no suma al efectivo esperado de la caja", async () => {
    const before = await expectedOf(session);
    await sell(
      owner,
      session,
      [{ v }],
      [{ method: "credit", amount: 500, tendered: 500 }],
      { creditDueDate: futureDate() },
    );
    const after = await expectedOf(session);
    expect(n(after.cash)).toBe(n(before.cash));
    expect(n(after.card)).toBe(n(before.card));
  });

  it("un abono en efectivo entra al esperado de la caja donde se cobra y baja el saldo", async () => {
    const sale = await sell(
      owner,
      session,
      [{ v }],
      [{ method: "credit", amount: 500, tendered: 500 }],
      { creditDueDate: futureDate() },
    );
    const before = await expectedOf(session);
    await sales.installment(
      sale.id,
      {
        offlineUuid: randomUUID(),
        cashSessionId: session,
        amount: 150,
        method: "cash",
      },
      owner,
    );
    const after = await expectedOf(session);
    expect(n(after.cash) - n(before.cash)).toBe(150);
    expect(n((await saleRow(sale.id)).creditBalance)).toBe(350);
  });

  it("A1 (vía abono en otra caja): la venta con abonos no se puede anular, se exige devolución", async () => {
    // A1 por la vía «cuenta por cobrar pagada después en otra caja» NO se
    // reproduce: voidSaleTx rechaza toda venta con abonos («Usa una
    // devolución»), así que nunca revierte dinero contra la caja equivocada.
    const sale = await sell(
      owner,
      session,
      [{ v }],
      [{ method: "credit", amount: 500, tendered: 500 }],
      { creditDueDate: futureDate() },
    );
    const other = await cajera("Cajera Abono");
    const otherSession = await openCash(other, 0);
    await db.payment.create({
      data: {
        saleId: sale.id,
        cashSessionId: otherSession,
        entryType: "installment",
        method: "cash",
        amount: 100,
        tendered: 100,
        status: "ok",
      },
    });
    expect(await messageOf(voidIt(sale.id))).toMatch(/abonos/);
    expect((await saleRow(sale.id)).status).toBe("completed");
  });
});

// ---------------------------------------------------------------------------
describe("Numeración FS-xxxxxxx", () => {
  let v: V;
  const actors: { a: any; s: string }[] = [];
  beforeAll(async () => {
    v = await variant(10, 100, 10000);
    for (let i = 0; i < 5; i++) {
      const a = await cajera("Cajera Numeración " + i);
      actors.push({ a, s: await openCash(a, 0) });
    }
  });
  const num = (number: string) => Number(number.slice(3));

  it("el número tiene el formato FS- y 7 dígitos", async () => {
    const sale = await sell(actors[0].a, actors[0].s, [{ v }]);
    expect(sale.number).toMatch(/^FS-\d{7}$/);
  });

  it("dos ventas seguidas tienen números consecutivos", async () => {
    const a = await sell(actors[0].a, actors[0].s, [{ v }]);
    const b = await sell(actors[1].a, actors[1].s, [{ v }]);
    expect(num(b.number)).toBe(num(a.number) + 1);
  });

  it("una venta rechazada no consume número (sin huecos)", async () => {
    const a = await sell(actors[0].a, actors[0].s, [{ v }]);
    const scarce = await variant(10, 100, 0);
    expect(
      await messageOf(sell(actors[0].a, actors[0].s, [{ v: scarce }])),
    ).toMatch(/Stock insuficiente/);
    const b = await sell(actors[0].a, actors[0].s, [{ v }]);
    expect(num(b.number)).toBe(num(a.number) + 1);
  });

  it("10 ventas simultáneas: números únicos y consecutivos, sin huecos", async () => {
    const before = await db.counter.findUniqueOrThrow({
      where: { key: "sale:" + BRANCH },
    });
    const results = await Promise.all(
      Array.from({ length: 10 }, (_, i) =>
        sell(actors[i % 5].a, actors[i % 5].s, [{ v }]),
      ),
    );
    const numbers = results.map((r) => num(r.number)).sort((x, y) => x - y);
    expect(new Set(numbers).size).toBe(10);
    expect(numbers).toEqual(
      Array.from({ length: 10 }, (_, i) => before.value + 1 + i),
    );
  });

  it("10 ventas simultáneas con algunas rechazadas: los números siguen sin huecos", async () => {
    const scarce = await variant(10, 100, 0);
    const before = await db.counter.findUniqueOrThrow({
      where: { key: "sale:" + BRANCH },
    });
    const results = await Promise.allSettled(
      Array.from({ length: 10 }, (_, i) =>
        sell(actors[i % 5].a, actors[i % 5].s, [
          { v: i % 3 === 0 ? scarce : v },
        ]),
      ),
    );
    const ok = results.filter((r) => r.status === "fulfilled") as any[];
    expect(ok).toHaveLength(6);
    const numbers = ok.map((r) => num(r.value.number)).sort((x, y) => x - y);
    expect(numbers).toEqual(
      Array.from({ length: 6 }, (_, i) => before.value + 1 + i),
    );
  });

  it("en toda la base no hay números de factura repetidos ni huecos", async () => {
    const rows = await db.sale.findMany({
      where: { branchId: BRANCH, number: { startsWith: "FS-" } },
      select: { number: true },
    });
    const numbers = rows
      .map((r: any) => num(r.number))
      .sort((x: number, y: number) => x - y);
    expect(new Set(numbers).size).toBe(numbers.length);
    expect(numbers[numbers.length - 1] - numbers[0] + 1).toBe(numbers.length);
    const counter = await db.counter.findUniqueOrThrow({
      where: { key: "sale:" + BRANCH },
    });
    expect(counter.value).toBe(numbers[numbers.length - 1]);
  });
});

// ---------------------------------------------------------------------------
describe("Idempotencia por offlineUuid", () => {
  let actor: any, session: string, v: V;
  beforeAll(async () => {
    actor = await cajera("Cajera Idempotencia");
    session = await openCash(actor, 0);
    v = await variant(10, 100, 50);
  });

  it("mismo UUID y mismo cuerpo devuelve la misma venta", async () => {
    const input = buildSale(actor, session, [{ v }]);
    const a = await sales.complete(actor, input);
    const b = await sales.complete(actor, { ...input });
    expect(b.id).toBe(a.id);
    expect(b.number).toBe(a.number);
    expect(
      await db.sale.count({ where: { offlineUuid: input.offlineUuid } }),
    ).toBe(1);
  });

  it("el reintento no descuenta el inventario dos veces", async () => {
    const start = await stockOf(v);
    const input = buildSale(actor, session, [{ v, qty: 2 }]);
    await sales.complete(actor, input);
    await sales.complete(actor, { ...input });
    expect(await stockOf(v)).toBe(start - 2);
  });

  it("el reintento no suma el efectivo dos veces a la caja", async () => {
    const before = await expectedOf(session);
    const input = buildSale(actor, session, [{ v }]);
    await sales.complete(actor, input);
    await sales.complete(actor, { ...input });
    expect(n((await expectedOf(session)).cash) - n(before.cash)).toBe(100);
  });

  it("5 envíos simultáneos del mismo UUID crean una sola venta", async () => {
    const input = buildSale(actor, session, [{ v }]);
    const results = await Promise.all(
      Array.from({ length: 5 }, () => sales.complete(actor, { ...input })),
    );
    expect(new Set(results.map((r: any) => r.id)).size).toBe(1);
    expect(
      await db.sale.count({ where: { offlineUuid: input.offlineUuid } }),
    ).toBe(1);
  });

  it("mismo UUID con otro cuerpo se rechaza", async () => {
    const input = buildSale(actor, session, [{ v }]);
    await sales.complete(actor, input);
    const changed = { ...input, items: [{ ...input.items[0], qty: 2 }] };
    changed.payments = [{ ...input.payments[0], amount: 200, tendered: 200 }];
    expect(await messageOf(sales.complete(actor, changed as any))).toMatch(
      /UUID ya corresponde a otra venta/,
    );
  });

  it("mismo UUID desde otra cajera se deniega", async () => {
    const input = buildSale(actor, session, [{ v }]);
    await sales.complete(actor, input);
    const other = await cajera("Cajera Ajena");
    const e: any = await errorOf(sales.complete(other, { ...input }));
    expect(e?.status).toBe(403);
  });
});

// ---------------------------------------------------------------------------
describe("Inventario: la venta descuenta y la anulación/devolución reponen", () => {
  let actor: any, session: string, ownerSession: string;
  beforeAll(async () => {
    actor = await cajera("Cajera Inventario");
    session = await openCash(actor, 500);
    ownerSession = await openCash(owner, 0).catch(
      async () =>
        (
          await db.cashSession.findFirstOrThrow({
            where: { userId: owner.id, closedAt: null },
          })
        ).id,
    );
  });

  it("la venta baja la existencia en la cantidad vendida", async () => {
    const v = await variant(10, 100, 20);
    await sell(actor, session, [{ v, qty: 3 }]);
    expect(await stockOf(v)).toBe(17);
  });

  it("la venta deja un movimiento de inventario «sale» con la cantidad negativa", async () => {
    const v = await variant(10, 100, 20);
    const sale = await sell(actor, session, [{ v, qty: 4 }]);
    const moves = await db.inventoryMovement.findMany({
      where: { variantId: v.id, refId: sale.id, type: "sale" },
    });
    expect(moves.reduce((s: number, m: any) => s + n(m.qty), 0)).toBe(-4);
    expect(n(moves[moves.length - 1].balanceAfter)).toBe(16);
  });

  it("no se vende más de lo que hay (stock negativo apagado)", async () => {
    const v = await variant(10, 100, 2);
    expect(await messageOf(sell(actor, session, [{ v, qty: 3 }]))).toMatch(
      /Stock insuficiente/,
    );
    expect(await stockOf(v)).toBe(2);
  });

  it("con allowNegativeStock encendido sí se vende sin existencia", async () => {
    await setSettings({ allowNegativeStock: true });
    try {
      const v = await variant(10, 100, 1);
      await sell(actor, session, [{ v, qty: 3 }]);
      expect(await stockOf(v)).toBe(-2);
    } finally {
      await setSettings({ allowNegativeStock: false });
    }
  });

  it("5 ventas simultáneas sobre las últimas 3 unidades: sólo 3 pasan y nunca queda negativo", async () => {
    const v = await variant(10, 100, 3);
    const others = [];
    for (let i = 0; i < 5; i++) {
      const a = await cajera("Cajera Carrera " + i);
      others.push({ a, s: await openCash(a, 0) });
    }
    const results = await Promise.allSettled(
      others.map(({ a, s }) => sell(a, s, [{ v }])),
    );
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(3);
    expect(await stockOf(v)).toBe(0);
  });

  it("anular repone la existencia vendida", async () => {
    const v = await variant(10, 100, 10);
    const sale = await sell(actor, session, [{ v, qty: 4 }]);
    expect(await stockOf(v)).toBe(6);
    await voidIt(sale.id);
    expect(await stockOf(v)).toBe(10);
  });

  it("anular deja un movimiento «void» que compensa el de la venta", async () => {
    const v = await variant(10, 100, 10);
    const sale = await sell(actor, session, [{ v, qty: 2 }]);
    await voidIt(sale.id);
    const moves = await db.inventoryMovement.findMany({
      where: { variantId: v.id, refId: sale.id },
    });
    expect(moves.reduce((s: number, m: any) => s + n(m.qty), 0)).toBe(0);
  });

  it("anular repone el lote de donde salió", async () => {
    const v = await variant(10, 100, 5);
    const lotNumber = "L" + randomUUID().slice(0, 6);
    const lot = await db.lot.create({
      data: {
        variantId: v.id,
        lotNumber,
        lotNumberNormalized: lotNumber.toLowerCase(),
        qty: 5,
        cost: 10,
      },
    });
    const sale = await sell(actor, session, [{ v, qty: 2 }]);
    expect(
      n((await db.lot.findUniqueOrThrow({ where: { id: lot.id } })).qty),
    ).toBe(3);
    await voidIt(sale.id);
    expect(
      n((await db.lot.findUniqueOrThrow({ where: { id: lot.id } })).qty),
    ).toBe(5);
  });

  it("la devolución con reingreso repone la existencia y marca lo devuelto", async () => {
    const v = await variant(10, 100, 10);
    const sale = await sell(actor, session, [{ v, qty: 3 }]);
    const row = await saleRow(sale.id);
    await sales.returnSale(
      {
        operationId: randomUUID(),
        saleId: sale.id,
        cashSessionId: ownerSession,
        reason: "Devolución de prueba",
        refundMethod: "credit_note",
        items: [{ saleItemId: row.items[0].id, qty: 2, restock: true }],
      },
      owner,
    );
    expect(await stockOf(v)).toBe(9);
    expect(
      n(
        (
          await db.saleItem.findUniqueOrThrow({
            where: { id: row.items[0].id },
          })
        ).returnedQty,
      ),
    ).toBe(2);
  });

  it("la devolución sin reingreso (dañado) no repone la existencia vendible", async () => {
    const v = await variant(10, 100, 10);
    const sale = await sell(actor, session, [{ v, qty: 2 }]);
    const row = await saleRow(sale.id);
    await sales.returnSale(
      {
        operationId: randomUUID(),
        saleId: sale.id,
        cashSessionId: ownerSession,
        reason: "Producto dañado",
        refundMethod: "credit_note",
        items: [
          {
            saleItemId: row.items[0].id,
            qty: 1,
            restock: false,
            damaged: true,
          },
        ],
      },
      owner,
    );
    expect(await stockOf(v)).toBe(8);
  });

  it("no se devuelve más de lo vendido", async () => {
    const v = await variant(10, 100, 10);
    const sale = await sell(actor, session, [{ v, qty: 1 }]);
    const row = await saleRow(sale.id);
    expect(
      await messageOf(
        sales.returnSale(
          {
            operationId: randomUUID(),
            saleId: sale.id,
            cashSessionId: ownerSession,
            reason: "Devolución excesiva",
            refundMethod: "credit_note",
            items: [{ saleItemId: row.items[0].id, qty: 2, restock: true }],
          },
          owner,
        ),
      ),
    ).toMatch(/inválida/);
  });

  it("la devolución con la misma clave no duplica el reingreso", async () => {
    const v = await variant(10, 100, 10);
    const sale = await sell(actor, session, [{ v, qty: 2 }]);
    const row = await saleRow(sale.id);
    const body = {
      operationId: randomUUID(),
      saleId: sale.id,
      cashSessionId: ownerSession,
      reason: "Devolución repetida",
      refundMethod: "credit_note",
      items: [{ saleItemId: row.items[0].id, qty: 1, restock: true }],
    };
    const a: any = await sales.returnSale(body, owner);
    const b: any = await sales.returnSale({ ...body }, owner);
    expect(b.id).toBe(a.id);
    expect(await stockOf(v)).toBe(9);
    expect(await db.saleReturn.count({ where: { saleId: sale.id } })).toBe(1);
  });

  it("una venta con devolución ya no se puede anular", async () => {
    const v = await variant(10, 100, 10);
    const sale = await sell(actor, session, [{ v, qty: 2 }]);
    const row = await saleRow(sale.id);
    await sales.returnSale(
      {
        operationId: randomUUID(),
        saleId: sale.id,
        cashSessionId: ownerSession,
        reason: "Devolución previa",
        refundMethod: "credit_note",
        items: [{ saleItemId: row.items[0].id, qty: 1, restock: true }],
      },
      owner,
    );
    expect(await messageOf(voidIt(sale.id))).toMatch(/devoluciones/);
  });
});

// ---------------------------------------------------------------------------
describe("Caja: apertura, esperado, movimientos y cierre", () => {
  it("una sola caja abierta por usuario: abrir dos veces devuelve la misma", async () => {
    const a = await cajera("Cajera Apertura");
    const first = await openCash(a, 0);
    const second = await openCash(a, 0);
    expect(second).toBe(first);
    expect(
      await db.cashSession.count({ where: { userId: a.id, closedAt: null } }),
    ).toBe(1);
  });

  it("5 aperturas simultáneas de la misma persona dejan una sola caja abierta", async () => {
    const a = await cajera("Cajera Doble Clic");
    const ids = await Promise.all(
      Array.from({ length: 5 }, () => openCash(a, 0)),
    );
    expect(new Set(ids).size).toBe(1);
    expect(
      await db.cashSession.count({ where: { userId: a.id, closedAt: null } }),
    ).toBe(1);
  });

  it("la base impide dos cajas abiertas del mismo usuario aunque se salte la API", async () => {
    const a = await cajera("Cajera Índice");
    await openCash(a, 0);
    const e = await errorOf(
      db.cashSession.create({ data: { userId: a.id, openingAmount: 0 } }),
    );
    expect(e).not.toBeNull();
  });

  it("dos personas distintas tienen cada una su caja", async () => {
    const a = await cajera("Cajera A");
    const b = await cajera("Cajera B");
    expect(await openCash(a, 0)).not.toBe(await openCash(b, 0));
  });

  it("no se vende en la caja de otra persona", async () => {
    const a = await cajera("Cajera Dueña de caja");
    const b = await cajera("Cajera Intrusa");
    const sa = await openCash(a, 0);
    await openCash(b, 0);
    const v = await variant(10, 100);
    const e: any = await errorOf(sell(b, sa, [{ v }]));
    expect(e?.status).toBe(403);
  });

  it("no se vende en una caja cerrada", async () => {
    const a = await cajera("Cajera Cerrada");
    const s = await openCash(a, 0);
    await closeExact(s);
    const v = await variant(10, 100);
    expect(await messageOf(sell(a, s, [{ v }]))).toMatch(/cerrada|cerró/);
  });

  it("esperado de efectivo = fondo + ventas en efectivo (sin el vuelto) + entradas − salidas", async () => {
    const a = await cajera("Cajera Esperado");
    const s = await openCash(a, 1000);
    const v = await variant(10, 590);
    await sell(
      a,
      s,
      [{ v }],
      [{ method: "cash", amount: 1000, tendered: 1000 }],
    );
    await sell(a, s, [{ v }], [card(590)]);
    await cash.movement(
      s,
      { operationId: randomUUID(), type: "in", amount: 200, reason: "Cambio" },
      a,
    );
    await cash.movement(
      s,
      { operationId: randomUUID(), type: "out", amount: 300, reason: "Retiro" },
      a,
    );
    const exp = await expectedOf(s);
    expect(n(exp.cash)).toBe(1000 + 590 + 200 - 300);
    expect(n(exp.card)).toBe(590);
  });

  it("una salida mayor que el efectivo esperado se rechaza sin decir cifras", async () => {
    const a = await cajera("Cajera Salida");
    const s = await openCash(a, 100);
    const msg = await messageOf(
      cash.movement(
        s,
        {
          operationId: randomUUID(),
          type: "out",
          amount: 150,
          reason: "Retiro",
        },
        a,
      ),
    );
    expect(msg).toMatch(/No hay suficiente efectivo/);
    expect(msg).not.toMatch(/\d/);
  });

  it("un movimiento con la misma clave no se duplica", async () => {
    const a = await cajera("Cajera Movimiento");
    const s = await openCash(a, 500);
    const body = {
      operationId: randomUUID(),
      type: "out",
      amount: 100,
      reason: "Retiro",
    };
    const m1: any = await cash.movement(s, body, a);
    const m2: any = await cash.movement(s, { ...body }, a);
    expect(m2.id).toBe(m1.id);
    expect(n((await expectedOf(s)).cash)).toBe(400);
  });

  it("cierre exacto: diferencias en cero y esperado guardado", async () => {
    const a = await cajera("Cajera Cierre exacto");
    const s = await openCash(a, 300);
    const v = await variant(10, 250);
    await sell(a, s, [{ v }]);
    await sell(a, s, [{ v }], [card(250)]);
    await closeExact(s);
    const row = await sessionRow(s);
    expect(n(row.expectedCash)).toBe(550);
    expect(n(row.expectedCard)).toBe(250);
    expect(n(row.differenceCash)).toBe(0);
    expect(n(row.differenceCard)).toBe(0);
    expect(n(row.difference)).toBe(0);
  });

  it("cierre con diferencia sin justificación se rechaza", async () => {
    const a = await cajera("Cajera Sin justificación");
    const s = await openCash(a, 300);
    expect(
      await messageOf(
        cash.close(
          s,
          { countedCash: 250, countedCard: 0, countedTransfer: 0 },
          owner,
        ),
      ),
    ).toMatch(/justificación/);
    expect((await sessionRow(s)).closedAt).toBeNull();
  });

  it("cierre con diferencia sobre el umbral pide además la nota", async () => {
    const a = await cajera("Cajera Sin nota");
    const s = await openCash(a, 300);
    expect(
      await messageOf(
        cash.close(
          s,
          {
            countedCash: 100,
            countedCard: 0,
            countedTransfer: 0,
            differenceReason: "Faltante detectado al contar",
          },
          owner,
        ),
      ),
    ).toMatch(/nota/);
  });

  it("cierre con diferencia, justificación y nota guarda la diferencia exacta", async () => {
    const a = await cajera("Cajera Faltante");
    const s = await openCash(a, 300);
    await cash.close(
      s,
      {
        countedCash: 100,
        countedCard: 0,
        countedTransfer: 0,
        differenceReason: "Faltante detectado al contar",
        notes: "Se revisará con la cajera",
      },
      owner,
    );
    const row = await sessionRow(s);
    expect(n(row.differenceCash)).toBe(-200);
    expect(row.closedAt).not.toBeNull();
  });

  it("la cajera no cierra su propio descuadre sin PIN de gerente", async () => {
    const a = await cajera("Cajera Descuadre propio");
    const s = await openCash(a, 300);
    expect(
      await messageOf(
        cash.close(
          s,
          {
            countedCash: 299,
            countedCard: 0,
            countedTransfer: 0,
            differenceReason: "Faltante detectado al contar",
            notes: "Nota",
          },
          a,
        ),
      ),
    ).toMatch(/PIN/);
  });

  it("la cajera cierra su descuadre con PIN de gerente, justificación y nota", async () => {
    const a = await cajera("Cajera Con PIN");
    const s = await openCash(a, 300);
    await cash.close(
      s,
      {
        countedCash: 290,
        countedCard: 0,
        countedTransfer: 0,
        differenceReason: "Faltante detectado al contar",
        notes: "Faltan 10",
        managerPin: MANAGER_PIN,
      },
      a,
    );
    expect(n((await sessionRow(s)).differenceCash)).toBe(-10);
  });

  it("caja ciega: para la cajera cualquier diferencia exige nota; para gerencia sólo sobre el umbral", () => {
    const cashier = { permissions: ["sale:write"] } as any;
    const boss = { permissions: ["sale:manage"] } as any;
    const tiny = { cash: 0.01, card: 0, transfer: 0 };
    expect(cashCloseRequiresNote(cashier, tiny, 100)).toBe(true);
    expect(cashCloseRequiresNote(boss, tiny, 100)).toBe(false);
    expect(
      cashCloseRequiresNote(boss, { cash: 101, card: 0, transfer: 0 }, 100),
    ).toBe(true);
  });

  it("con ventas con tarjeta el cierre exige el número de lote", async () => {
    const a = await cajera("Cajera Lote");
    const s = await openCash(a, 0);
    const v = await variant(10, 100);
    await sell(a, s, [{ v }], [card(100)]);
    expect(
      await messageOf(
        cash.close(
          s,
          { countedCash: 0, countedCard: 100, countedTransfer: 0 },
          owner,
        ),
      ),
    ).toMatch(/lote/);
  });

  it("las transferencias las cuenta el sistema: no generan diferencia al cerrar", async () => {
    const a = await cajera("Cajera Transferencia");
    const s = await openCash(a, 0);
    const v = await variant(10, 100);
    await sell(a, s, [{ v }], [transfer(100)]);
    await cash.close(
      s,
      { countedCash: 0, countedCard: 0, countedTransfer: 0 },
      owner,
    );
    const row = await sessionRow(s);
    expect(n(row.countedTransfer)).toBe(100);
    expect(n(row.differenceTransfer)).toBe(0);
  });
});

// ---------------------------------------------------------------------------
describe("Anulación: inventario y dinero vuelven a la caja correcta", () => {
  let ownerSession: string;
  beforeAll(async () => {
    const open = await db.cashSession.findFirst({
      where: { userId: owner.id, closedAt: null },
    });
    ownerSession = open?.id ?? (await openCash(owner, 0));
    // Fondo para poder reembolsar anulaciones después del cierre.
    await cash.movement(
      ownerSession,
      {
        operationId: randomUUID(),
        type: "in",
        amount: 50000,
        reason: "Fondo de reembolsos",
      },
      owner,
    );
  });

  it("anular una venta en efectivo con la caja abierta la saca del esperado de ESA caja", async () => {
    const a = await cajera("Cajera Anula abierta");
    const s = await openCash(a, 100);
    const v = await variant(10, 300);
    const sale = await sell(a, s, [{ v }]);
    expect(n((await expectedOf(s)).cash)).toBe(400);
    await voidIt(sale.id);
    expect(n((await expectedOf(s)).cash)).toBe(100);
    expect((await saleRow(sale.id)).status).toBe("voided");
  });

  it("anular una venta con tarjeta con la caja abierta la saca del esperado de tarjeta", async () => {
    const a = await cajera("Cajera Anula tarjeta");
    const s = await openCash(a, 0);
    const v = await variant(10, 300);
    const sale = await sell(a, s, [{ v }], [card(300)]);
    await voidIt(sale.id);
    expect(n((await expectedOf(s)).card)).toBe(0);
  });

  it("anular dos veces se rechaza", async () => {
    const a = await cajera("Cajera Doble anulación");
    const s = await openCash(a, 0);
    const v = await variant(10, 300);
    const sale = await sell(a, s, [{ v }]);
    await voidIt(sale.id);
    expect(await messageOf(voidIt(sale.id))).toMatch(/ya está anulada/);
  });

  it("anulaciones simultáneas de la misma venta: sólo una pasa y el stock se repone una vez", async () => {
    const a = await cajera("Cajera Anulación paralela");
    const s = await openCash(a, 0);
    const v = await variant(10, 300, 10);
    const sale = await sell(a, s, [{ v, qty: 2 }]);
    const results = await Promise.allSettled([
      voidIt(sale.id),
      voidIt(sale.id),
      voidIt(sale.id),
    ]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect(await stockOf(v)).toBe(10);
  });

  it("no se anula si el efectivo de esa venta ya salió de la caja abierta", async () => {
    const a = await cajera("Cajera Retiro previo");
    const s = await openCash(a, 0);
    const v = await variant(10, 300);
    const sale = await sell(a, s, [{ v }]);
    await cash.movement(
      s,
      { operationId: randomUUID(), type: "out", amount: 300, reason: "Retiro" },
      a,
    );
    expect(await messageOf(voidIt(sale.id))).toMatch(/ya entregó ese efectivo/);
    expect((await saleRow(sale.id)).status).toBe("completed");
  });

  it("anular en efectivo después del cierre: la caja cerrada no cambia y el reembolso sale de la caja abierta de quien anula", async () => {
    const a = await cajera("Cajera Anula cerrada");
    const s = await openCash(a, 0);
    const v = await variant(10, 300);
    const sale = await sell(a, s, [{ v }]);
    await closeExact(s);
    const ownerBefore = n((await expectedOf(ownerSession)).cash);
    await voidIt(sale.id);
    const closed = await sessionRow(s);
    expect(n(closed.differenceCash)).toBe(0);
    expect((await liveDifference(s)).cash).toBe(0);
    expect(n((await expectedOf(ownerSession)).cash)).toBe(ownerBefore - 300);
  });

  it("anular después del cierre sin caja propia abierta se rechaza", async () => {
    const a = await cajera("Cajera Sin caja para reembolso");
    const s = await openCash(a, 0);
    const v = await variant(10, 300);
    const sale = await sell(a, s, [{ v }]);
    await closeExact(s);
    const admin2 = await person("Administradora Sin caja", ["*"]);
    expect(await messageOf(voidIt(sale.id, admin2))).toMatch(/Abre tu caja/);
  });

  it("anular una venta mixta después del cierre sólo reembolsa la parte en efectivo", async () => {
    const a = await cajera("Cajera Mixta cerrada");
    const s = await openCash(a, 0);
    const v = await variant(10, 500);
    const sale = await sell(
      a,
      s,
      [{ v }],
      [{ method: "cash", amount: 200, tendered: 200 }, transfer(300)],
    );
    await closeExact(s);
    const ownerBefore = n((await expectedOf(ownerSession)).cash);
    await voidIt(sale.id);
    expect(n((await expectedOf(ownerSession)).cash)).toBe(ownerBefore - 200);
    expect((await liveDifference(s)).cash).toBe(0);
  });

  // HALLAZGO M1 (corregido): anular una venta con tarjeta después del cierre
  // recalculaba la caja cerrada con el esperado de tarjeta sin esa venta,
  // pero lo contado en el verifón quedaba igual: aparecía un «sobrante» de
  // tarjeta que nunca existió (differenceCard 0 → +450). Ahora voidSaleTx
  // (sales.ts) descuenta ese cobro también de lo contado y guarda lo contado
  // al cierre en closeDetails.
  it("M1: anular con tarjeta después del cierre no inventa un sobrante de tarjeta", async () => {
    const a = await cajera("Cajera M1");
    const s = await openCash(a, 0);
    const v = await variant(10, 450);
    const sale = await sell(a, s, [{ v }], [card(450)]);
    await closeExact(s);
    expect(n((await sessionRow(s)).differenceCard)).toBe(0);
    await voidIt(sale.id);
    expect(n((await sessionRow(s)).differenceCard)).toBe(0);
  });

  it("M1 (detalle): tras anular con tarjeta la caja cerrada conserva su diferencia y lo contado al cierre", async () => {
    const a = await cajera("Cajera M1 detalle");
    const s = await openCash(a, 0);
    const v = await variant(10, 450);
    const sale = await sell(a, s, [{ v }], [card(450)]);
    await closeExact(s);
    await voidIt(sale.id);
    const row = await sessionRow(s);
    // El cobro deja de contar en lo esperado y en lo contado; el verifón
    // contado al cierre queda en closeDetails (ver HALLAZGO M1).
    expect(n(row.expectedCard)).toBe(0);
    expect(n(row.countedCard)).toBe(0);
    expect(n(row.differenceCard)).toBe(0);
    expect((await liveDifference(s)).card).toBe(0);
    expect((row.closeDetails as any).countedCardAtClose).toBe(450);
    expect((row.closeDetails as any).cardVoidedAfterClose).toEqual([
      expect.objectContaining({ saleId: sale.id, amount: 450 }),
    ]);
  });

  // HALLAZGO A1 (corregido; caja de la venta cerrada, cobro movido a otra
  // caja abierta): voidSaleTx decidía el reembolso con la caja de la VENTA.
  // Si el cobro en efectivo se movió con move-cash-session a otra caja, la
  // caja de la venta recibía una entrada compensatoria de un efectivo que
  // nunca tuvo (faltante fantasma, 0 → −300) y la caja que sí tenía el cobro
  // lo perdía del esperado además del reembolso de quien anula. Ahora cada
  // cobro se revierte en la caja donde quedó registrado.
  it("A1: con el cobro movido a otra caja, la caja de la venta no queda con faltante fantasma", async () => {
    const a = await cajera("Cajera A1 venta");
    const b = await cajera("Cajera A1 cobro");
    const sa = await openCash(a, 0);
    const sb = await openCash(b, 0);
    const v = await variant(10, 300);
    const sale = await sell(a, sa, [{ v }]);
    const pay = (await saleRow(sale.id)).payments[0];
    await sales.moveCashSession(
      pay.id,
      { cashSessionId: sb, reason: "El efectivo lo recibió la otra caja" },
      owner,
    );
    await closeExact(sa);
    expect(n((await sessionRow(sa)).differenceCash)).toBe(0);
    await voidIt(sale.id);
    expect(n((await sessionRow(sa)).differenceCash)).toBe(0);
  });

  it("A1: con el cobro movido a otra caja, el efectivo no se revierte dos veces", async () => {
    const a = await cajera("Cajera A1 doble venta");
    const b = await cajera("Cajera A1 doble cobro");
    const sa = await openCash(a, 0);
    const sb = await openCash(b, 0);
    const v = await variant(10, 300);
    const sale = await sell(a, sa, [{ v }]);
    const pay = (await saleRow(sale.id)).payments[0];
    await sales.moveCashSession(
      pay.id,
      { cashSessionId: sb, reason: "El efectivo lo recibió la otra caja" },
      owner,
    );
    await closeExact(sa);
    const bBefore = n((await expectedOf(sb)).cash);
    const ownerBefore = n((await expectedOf(ownerSession)).cash);
    await voidIt(sale.id);
    const bAfter = n((await expectedOf(sb)).cash);
    const ownerAfter = n((await expectedOf(ownerSession)).cash);
    // Entre todas las cajas abiertas sólo deben salir 300 (un reembolso).
    expect(bBefore - bAfter + (ownerBefore - ownerAfter)).toBe(300);
  });

  it("A1 (detalle): con el cobro movido a una caja abierta, sólo esa caja lo revierte", async () => {
    const a = await cajera("Cajera A1 cifras venta");
    const b = await cajera("Cajera A1 cifras cobro");
    const sa = await openCash(a, 0);
    const sb = await openCash(b, 0);
    const v = await variant(10, 300);
    const sale = await sell(a, sa, [{ v }]);
    const pay = (await saleRow(sale.id)).payments[0];
    await sales.moveCashSession(
      pay.id,
      { cashSessionId: sb, reason: "El efectivo lo recibió la otra caja" },
      owner,
    );
    await closeExact(sa);
    const bBefore = n((await expectedOf(sb)).cash);
    const ownerBefore = n((await expectedOf(ownerSession)).cash);
    await voidIt(sale.id);
    expect(n((await sessionRow(sa)).differenceCash)).toBe(0);
    expect(bBefore - n((await expectedOf(sb)).cash)).toBe(300);
    expect(ownerBefore - n((await expectedOf(ownerSession)).cash)).toBe(0);
  });

  // HALLAZGO A1 (corregido; caja de la venta abierta, cobro movido a una caja
  // ya cerrada): la anulación sólo bloqueaba y recalculaba la caja de la
  // venta; la caja cerrada que tenía el cobro quedaba, recalculada desde
  // cero, con sobrante de 300. Ahora esa caja recibe la entrada
  // compensatoria y el reembolso sale de la caja abierta de quien anula.
  it("A1: con el cobro en una caja ya cerrada, esa caja no queda descuadrada al anular", async () => {
    const a = await cajera("Cajera A1 abierta venta");
    const b = await cajera("Cajera A1 cerrada cobro");
    const sa = await openCash(a, 0);
    const sb = await openCash(b, 0);
    const v = await variant(10, 300);
    const sale = await sell(a, sa, [{ v }]);
    const pay = (await saleRow(sale.id)).payments[0];
    await sales.moveCashSession(
      pay.id,
      { cashSessionId: sb, reason: "El efectivo lo recibió la otra caja" },
      owner,
    );
    await closeExact(sb);
    const ownerBefore = n((await expectedOf(ownerSession)).cash);
    await voidIt(sale.id);
    expect((await liveDifference(sb)).cash).toBe(0);
    expect(n((await sessionRow(sb)).differenceCash)).toBe(0);
    // El reembolso sale una sola vez, de la caja abierta de quien anula.
    expect(ownerBefore - n((await expectedOf(ownerSession)).cash)).toBe(300);
    expect(n((await expectedOf(sa)).cash)).toBe(0);
  });

  it("mover un cobro entre cajas abiertas no cambia el total esperado entre ambas", async () => {
    const a = await cajera("Cajera Mover origen");
    const b = await cajera("Cajera Mover destino");
    const sa = await openCash(a, 0);
    const sb = await openCash(b, 0);
    const v = await variant(10, 300);
    const sale = await sell(a, sa, [{ v }]);
    const pay = (await saleRow(sale.id)).payments[0];
    await sales.moveCashSession(
      pay.id,
      { cashSessionId: sb, reason: "Cobro registrado en otra caja" },
      owner,
    );
    expect(n((await expectedOf(sa)).cash)).toBe(0);
    expect(n((await expectedOf(sb)).cash)).toBe(300);
  });

  it("anular repone la nota de crédito usada como pago", async () => {
    const a = await cajera("Cajera Nota");
    const s = await openCash(a, 0);
    const v = await variant(10, 200, 10);
    // Una devolución a nota de crédito genera la nota (de la clienta).
    const first = await sell(a, s, [{ v }]);
    const ret: any = await sales.returnSale(
      {
        operationId: randomUUID(),
        saleId: first.id,
        cashSessionId: ownerSession,
        reason: "Cambio por nota",
        refundMethod: "credit_note",
        items: [
          {
            saleItemId: (await saleRow(first.id)).items[0].id,
            qty: 1,
            restock: true,
          },
        ],
      },
      owner,
    );
    const note = await db.creditNote.findFirstOrThrow({
      where: { returnId: ret.id },
    });
    const sale = await sell(
      owner,
      ownerSession,
      [{ v }],
      [
        {
          method: "credit_note",
          amount: 200,
          tendered: 200,
          creditNoteId: note.id,
          creditNoteCode: note.redemptionCode,
        },
      ],
    );
    expect(
      n(
        (await db.creditNote.findUniqueOrThrow({ where: { id: note.id } }))
          .balance,
      ),
    ).toBe(0);
    await voidIt(sale.id);
    expect(
      n(
        (await db.creditNote.findUniqueOrThrow({ where: { id: note.id } }))
          .balance,
      ),
    ).toBe(200);
  });
});

// ---------------------------------------------------------------------------
describe("Devoluciones y dinero de la caja", () => {
  let ownerSession: string;
  beforeAll(async () => {
    ownerSession = (
      await db.cashSession.findFirstOrThrow({
        where: { userId: owner.id, closedAt: null },
      })
    ).id;
  });

  it("devolución en efectivo resta del esperado de la caja que reembolsa", async () => {
    const a = await cajera("Cajera Devolución efectivo");
    const s = await openCash(a, 0);
    const v = await variant(10, 236, 10);
    const sale = await sell(a, s, [{ v, qty: 2 }]);
    const before = n((await expectedOf(ownerSession)).cash);
    await sales.returnSale(
      {
        operationId: randomUUID(),
        saleId: sale.id,
        cashSessionId: ownerSession,
        reason: "Talla equivocada",
        refundMethod: "cash",
        items: [
          {
            saleItemId: (await saleRow(sale.id)).items[0].id,
            qty: 1,
            restock: true,
          },
        ],
      },
      owner,
    );
    expect(before - n((await expectedOf(ownerSession)).cash)).toBe(236);
    // La caja de la venta no cambia: el reembolso salió de otra.
    expect(n((await expectedOf(s)).cash)).toBe(472);
  });

  it("la devolución parcial devuelve la parte proporcional del total y del ITBIS", async () => {
    const a = await cajera("Cajera Devolución parcial");
    const s = await openCash(a, 0);
    const v = await variant(10, 118, 10);
    const sale = await sell(a, s, [{ v, qty: 3 }]);
    const ret: any = await sales.returnSale(
      {
        operationId: randomUUID(),
        saleId: sale.id,
        cashSessionId: ownerSession,
        reason: "Sobraba una",
        refundMethod: "credit_note",
        items: [
          {
            saleItemId: (await saleRow(sale.id)).items[0].id,
            qty: 1,
            restock: true,
          },
        ],
      },
      owner,
    );
    const row = await db.saleReturn.findUniqueOrThrow({
      where: { id: ret.id },
    });
    expect(n(row.total)).toBe(118);
    expect(n(row.taxTotal)).toBe(18);
    expect(n(row.costTotal)).toBe(10);
  });

  it("devolver todo deja el neto de la venta (total − devoluciones) en cero", async () => {
    const a = await cajera("Cajera Devolución total");
    const s = await openCash(a, 0);
    const v = await variant(33.33, 99.99, 10);
    const sale = await sell(a, s, [{ v, qty: 3 }]);
    const row = await saleRow(sale.id);
    await sales.returnSale(
      {
        operationId: randomUUID(),
        saleId: sale.id,
        cashSessionId: ownerSession,
        reason: "Devolución completa",
        refundMethod: "credit_note",
        items: [{ saleItemId: row.items[0].id, qty: 3, restock: true }],
      },
      owner,
    );
    const after = await saleRow(sale.id);
    const returned = after.returns.reduce(
      (s: number, r: any) => s + cents(r.total),
      0,
    );
    const returnedCost = after.returns.reduce(
      (s: number, r: any) => s + cents(r.costTotal),
      0,
    );
    expect(cents(after.total) - returned).toBe(0);
    expect(cents(after.costTotal) - returnedCost).toBe(0);
  });
});

// ---------------------------------------------------------------------------
describe("Numeración con más de una sucursal", () => {
  // HALLAZGO extra (multi-sucursal): el contador es por sucursal
  // ("sale:<branchId>") pero Sale.number es único en toda la base. La primera
  // venta de una segunda sucursal intenta FS-0000001, que ya existe en
  // "main": P2002 en Sale.number y la venta no se registra. Sólo importa si
  // se usa más de una sucursal en la misma base.
  it.fails("la primera venta de una segunda sucursal se registra", async () => {
    const branch = "suc2-" + randomUUID().slice(0, 6);
    await setSettings({ taxIncluded: true }, branch);
    const cust = (
      await db.customer.create({
        data: { name: "Clienta Sucursal 2", branchId: branch },
      })
    ).id;
    const v = await variant(50, 100, 10, { branchId: branch });
    const a = await person(
      "Cajera Sucursal 2",
      ["sale:write", "cash:write"],
      "135791",
      branch,
    );
    const s = await db.cashSession.create({
      data: { userId: a.id, openingAmount: 0, branchId: branch },
    });
    const sale: any = await sales.complete(
      a,
      saleSchema.parse({
        offlineUuid: randomUUID(),
        customerId: cust,
        cashSessionId: s.id,
        items: [{ variantId: v.id, qty: 1 }],
        payments: [{ method: "cash", amount: 100, tendered: 100 }],
      }),
    );
    expect(sale.number).toBeTruthy();
  });
});

// H07 (ChatGPT, 26-dic): con la caja cerrada, corregir tomaba venta → caja y
// verificar caja → venta; PostgreSQL cortaba una de las dos.
describe("Corregir el medio de un pago y verificarlo a la vez", () => {
  it.each([
    ["verify", false],
    ["verify", true],
    ["unverify", true],
  ] as const)(
    "%s (caja cerrada: %s): sin interbloqueo y el pago cambia una sola vez",
    async (action, closed) => {
      const seller = await cajera("Cajera H07");
      const cashId = await openCash(seller);
      const v = await variant(40, 100);
      const total = expectedTotal([{ v }]);
      const sale = await sell(seller, cashId, [{ v }], [transfer(total)]);
      if (closed) await closeExact(cashId);
      const [p] = (await saleRow(sale.id)).payments;
      if (action === "unverify") await sales.verify(p.id, owner);
      const deadlocks = async () =>
        n(
          (
            await db.$queryRaw`SELECT deadlocks FROM pg_stat_database WHERE datname=current_database()`
          )[0].deadlocks,
        );
      const before = await deadlocks();
      const waiting = async (count: number) => {
        for (let i = 0; i < 250; i++) {
          const [row] =
            await db.$queryRaw`SELECT count(DISTINCT pid)::int AS c FROM pg_locks WHERE NOT granted`;
          if (row.c >= count) return;
          await new Promise((r) => setTimeout(r, 20));
        }
        throw new Error("La escena no llegó a su punto.");
      };
      // Otra transacción retiene el pago: la corrección espera ahí y la otra, detrás.
      let release!: () => void, held!: () => void;
      const gate = new Promise<void>((r) => (release = r));
      const taken = new Promise<void>((r) => (held = r));
      const holder = db.$transaction(
        async (tx: any) => {
          await tx.$queryRaw`SELECT id FROM "Payment" WHERE id=${p.id}::uuid FOR UPDATE`;
          held();
          await gate;
        },
        { timeout: 30_000 },
      );
      let correct: any, other: any;
      try {
        await taken;
        const correcting = errorOf(
          sales.correctPaymentMethod(
            sale.id,
            p.id,
            { method: "card", reason: "Era tarjeta, no transferencia" },
            owner,
          ),
        );
        await waiting(1);
        const changing = errorOf(
          action === "verify"
            ? sales.verify(p.id, owner)
            : sales.unverify(p.id, { reason: "Revisión del pago" }, owner),
        );
        await waiting(2);
        release();
        [correct, other] = await Promise.all([correcting, changing]);
      } finally {
        release();
        await holder;
      }
      // PostgreSQL publica el contador con algo de retraso.
      await new Promise((r) => setTimeout(r, 1500));
      expect(await deadlocks()).toBe(before);
      expect(correct).toBeNull();
      expect(other?.getStatus?.()).toBe(409);
      expect(other.message).toMatch(/ya no es una transferencia/);
      expect(
        (await saleRow(sale.id)).payments.map((x: any) => [x.method, x.status]),
      ).toEqual([["card", "ok"]]);
      if (closed) {
        const row = await sessionRow(cashId);
        expect([n(row.expectedCard), n(row.expectedTransfer)]).toEqual([
          total,
          0,
        ]);
      }
    },
  );
});
