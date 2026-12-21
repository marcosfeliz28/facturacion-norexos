// N1-018 (21-dic-2026): decisiones D1–D6 y C7 de Marcos, contra PostgreSQL real
// y la app Nest, con DOS empresas en el mismo entorno (las dos con sucursal
// «main»). Todos los datos son inventados.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import { inflateSync } from "node:zlib";
import { startProductApp } from "./setup/product-pg-app";

const A = "00000000-0000-0000-0000-000000000001";
const B = "00000000-0000-0000-0000-0000000000b2";
const CARD_FEE = 2.5;
let t: Awaited<ReturnType<typeof startProductApp>>;

type Person = { id: string; name: string; tenant: string; token: string };
type Company = {
  tenant: string;
  owner: Person;
  customer: string;
  category: string;
  variant: string;
};
let a: Company, b: Company;
let seq = 0;
const n = (v: unknown) => Number(v);

async function person(
  tenant: string,
  name: string,
  permissions: string[],
  withTerminal = true,
): Promise<Person> {
  const [role, user, terminal, session] = [0, 0, 0, 0].map(() => randomUUID());
  const full = `${name} ${++seq}`;
  await t.q(
    `INSERT INTO "Role" ("tenantId",id,name,permissions,"updatedAt") VALUES ($1::uuid,$2::uuid,$3,$4::text[],now())`,
    tenant, role, "Rol " + full, permissions,
  );
  await t.q(
    `INSERT INTO "User" ("tenantId",id,name,email,"passwordHash","pinHash","roleId","branchId","updatedAt")
     VALUES ($1::uuid,$2::uuid,$3,$4,'x','x',$5::uuid,'main',now())`,
    tenant, user, full, `qa-${user}@example.invalid`, role,
  );
  if (withTerminal)
    await t.q(
      `INSERT INTO "Terminal" ("tenantId",id,name,"branchId","approvedAt","secretHash") VALUES ($1::uuid,$2::uuid,$3,'main',now(),'x')`,
      tenant, terminal, "Equipo " + full,
    );
  await t.q(
    `INSERT INTO "AuthSession" ("tenantId",id,"userId","terminalId") VALUES ($1::uuid,$2::uuid,$3::uuid,$4::uuid)`,
    tenant, session, user, withTerminal ? terminal : null,
  );
  return { id: user, name: full, tenant, token: t.sign(user, session, tenant) };
}
const cashier = (c: Company) =>
  person(c.tenant, "Cajera", ["catalog:read", "sale:write", "cash:write"]);

async function item(tenant: string, category: string, cost: number, price: number) {
  const [product, variant] = [randomUUID(), randomUUID()];
  await t.q(
    `INSERT INTO "Product" ("tenantId",id,name,sku,"categoryId","updatedAt") VALUES ($1::uuid,$2::uuid,$3,$4,$5::uuid,now())`,
    tenant, product, "Producto " + product.slice(0, 6), "P-" + product, category,
  );
  await t.q(
    `INSERT INTO "Variant" ("tenantId",id,"productId",sku,barcode,"costAvg",price,stock,"updatedAt") VALUES ($1::uuid,$2::uuid,$3::uuid,$4,$5,$6,$7,1000,now())`,
    tenant, variant, product, "V-" + variant, "B-" + variant, cost, price,
  );
  return variant;
}
async function newCategory(tenant: string, name: string) {
  const id = randomUUID();
  await t.q(
    `INSERT INTO "Category" ("tenantId",id,name,"updatedAt") VALUES ($1::uuid,$2::uuid,$3,now())`,
    tenant, id, name,
  );
  return id;
}
async function newCustomer(tenant: string, name: string) {
  const id = randomUUID();
  await t.q(
    `INSERT INTO "Customer" ("tenantId",id,name,"updatedAt") VALUES ($1::uuid,$2::uuid,$3,now())`,
    tenant, id, name,
  );
  return id;
}
async function company(tenant: string, label: string): Promise<Company> {
  await t.q(
    `INSERT INTO "Settings" ("tenantId",id,data,"updatedAt") VALUES ($1::uuid,'main',$2::jsonb,now())
     ON CONFLICT ("tenantId",id) DO UPDATE SET data=EXCLUDED.data`,
    tenant,
    JSON.stringify({
      name: "Negocio " + label,
      currency: "DOP",
      cardFeePercent: CARD_FEE,
      allowCreditSales: true,
      cashDifferenceLimit: 100,
    }),
  );
  const category = await newCategory(tenant, "Suplementos");
  return {
    tenant,
    owner: await person(tenant, "Dueña " + label, ["*"]),
    customer: await newCustomer(tenant, "Clienta " + label),
    category,
    variant: await item(tenant, category, 40, 100),
  };
}

const call = async (
  who: Person,
  method: "get" | "post",
  path: string,
  body?: object,
  status = method === "get" ? 200 : 201,
) => {
  const r = await t.http[method]("/api" + path)
    .set("Authorization", who.token)
    .send(body);
  expect(r.status, `${path} ${JSON.stringify(r.body)}`).toBe(status);
  return r.body;
};
const openCash = async (who: Person, openingAmount = 0) =>
  (
    await call(who, "post", "/cash-sessions/open", {
      openingAmount,
      openingNote: "Apertura de prueba",
    })
  ).id as string;
const cash = (amount: number) => ({ method: "cash", amount, tendered: amount });
const card = (amount: number) => ({
  method: "card",
  amount,
  tendered: amount,
  cardLast4: "4242",
  approvalCode: "AP" + ++seq,
});
const transfer = (amount: number, reference = "REF-" + ++seq) => ({
  method: "transfer",
  amount,
  tendered: amount,
  bank: "Banco de prueba",
  reference,
});
const sell = (
  c: Company,
  who: Person,
  cashSessionId: string,
  payments: object[],
  extra: { variant?: string; qty?: number; customer?: string } = {},
) =>
  call(who, "post", "/sales", {
    offlineUuid: randomUUID(),
    customerId: extra.customer ?? c.customer,
    cashSessionId,
    items: [
      {
        variantId: extra.variant ?? c.variant,
        qty:
          extra.qty ??
          payments.reduce((s, p: any) => s + p.amount, 0) / 100,
      },
    ],
    payments,
  });
const closeCash = (who: Person, id: string, body: object) =>
  call(who, "post", `/cash-sessions/${id}/close`, {
    countedCash: 0,
    countedCard: 0,
    countedTransfer: 0,
    batchNumber: "L-" + ++seq,
    ...body,
  });
const session = async (id: string) =>
  (await t.q(`SELECT * FROM "CashSession" WHERE id=$1::uuid`, id))[0];
const payments = (saleId: string) =>
  t.q(
    `SELECT * FROM "Payment" WHERE "saleId"=$1::uuid ORDER BY "createdAt", id`,
    saleId,
  );
const audits = (entityId: string, action: string) =>
  t.q(
    `SELECT * FROM "AuditLog" WHERE "entityId"=$1 AND action=$2 ORDER BY "createdAt"`,
    entityId, action,
  );

function pdfText(pdf: Buffer) {
  const raw = pdf.toString("latin1");
  let text = "";
  for (const m of raw.matchAll(/stream\r?\n([\s\S]*?)\nendstream/g)) {
    let content = Buffer.from(m[1], "latin1");
    try {
      content = inflateSync(content);
    } catch {
      // Sin comprimir.
    }
    for (const hex of content.toString("latin1").matchAll(/<([0-9a-f]+)>/gi))
      text += Buffer.from(hex[1], "hex").toString("latin1");
  }
  return text;
}

beforeAll(async () => {
  t = await startProductApp("nexora_dinero_d1_d6");
  await t.q(
    `INSERT INTO "Tenant" (id,slug,name,"updatedAt") VALUES ($1::uuid,'d1-d6-b','Empresa B',now())`,
    B,
  );
  await t.q(`UPDATE "Tenant" SET plan='pro'`);
  a = await company(A, "A");
  b = await company(B, "B");
}, 240_000);
afterAll(() => t?.stop(), 120_000);

describe("D1 · tarjeta anulada después del cierre", () => {
  const closeWithCard = async (sold: number[], counted: number) => {
    const who = await cashier(a);
    const cashId = await openCash(who);
    const sales = [];
    for (const amount of sold)
      sales.push(await sell(a, who, cashId, [card(amount)]));
    await closeCash(a.owner, cashId, {
      countedCard: counted,
      differenceReason: "El verifón no trae todos los cobros",
      notes: "El verifón no trae todos los cobros",
    });
    return { cashId, sales };
  };
  const voidSale = (id: string) =>
    call(a.owner, "post", `/sales/${id}/void`, { reason: "Anulación de prueba" });

  it("lo contado menor que el cobro anulado no queda negativo y la diferencia no cambia", async () => {
    const { cashId, sales } = await closeWithCard([500], 100);
    expect(n((await session(cashId)).differenceCard)).toBe(-400);
    await voidSale(sales[0].id);
    const row = await session(cashId);
    expect(n(row.countedCard)).toBe(100);
    expect(n(row.expectedCard)).toBe(0);
    expect(n(row.differenceCard)).toBe(-400);
    expect(row.closeDetails.cardVoidedAfterClose).toEqual([
      { saleId: sales[0].id, number: sales[0].number, amount: 500 },
    ]);
  });

  it("dos anulaciones en la misma caja suman su ajuste aparte", async () => {
    const { cashId, sales } = await closeWithCard([300, 200], 500);
    await voidSale(sales[0].id);
    await voidSale(sales[1].id);
    const row = await session(cashId);
    expect(n(row.countedCard)).toBe(500);
    expect(n(row.expectedCard)).toBe(0);
    expect(n(row.differenceCard)).toBe(0);
    expect(
      row.closeDetails.cardVoidedAfterClose.map((v: any) => v.amount),
    ).toEqual([300, 200]);
  });

  it("informe formal y su PDF: contado al cierre y anulado después, sin cifras contadas negativas", async () => {
    const { cashId, sales } = await closeWithCard([700], 100);
    await voidSale(sales[0].id);
    const today = new Intl.DateTimeFormat("en-CA", {
      timeZone: "America/Santo_Domingo",
    }).format(new Date());
    const report = await call(
      a.owner, "get", `/reports/formal?period=day&date=${today}`,
    );
    const row = report.cash.find((c: any) => c.id === cashId);
    expect(row).toMatchObject({
      countedCard: 100,
      cardVoidedAfterClose: 700,
      expectedCard: 0,
      differenceCard: -600,
    });
    for (const c of report.cash) expect(c.countedCard ?? 0).toBeGreaterThanOrEqual(0);
    const pdf = await t.http
      .get(`/api/reports/formal?period=day&date=${today}&format=pdf`)
      .set("Authorization", a.owner.token)
      .buffer(true)
      .parse((res: any, done: any) => {
        const parts: Buffer[] = [];
        res.on("data", (p: Buffer) => parts.push(p));
        res.on("end", () => done(null, Buffer.concat(parts)));
      });
    expect(pdf.status).toBe(200);
    expect(pdfText(pdf.body as Buffer)).toContain("Anulada despu");
  });

  it("dos empresas: B no anula la venta de A y su caja no se mueve", async () => {
    const { cashId, sales } = await closeWithCard([400], 400);
    const other = await cashier(b);
    const otherCash = await openCash(other);
    await sell(b, other, otherCash, [card(400)]);
    await closeCash(b.owner, otherCash, { countedCard: 400 });
    const before = await session(otherCash);
    await call(b.owner, "post", `/sales/${sales[0].id}/void`, { reason: "Ajena de prueba" }, 404);
    await voidSale(sales[0].id);
    expect(await session(otherCash)).toEqual(before);
    expect(n((await session(cashId)).differenceCard)).toBe(0);
  });
});

describe("D2 · corregir el método en la caja abierta de otra persona", () => {
  const alerts = (cashId: string) =>
    t.q(`SELECT * FROM "Alert" WHERE type='cash_open_corrected' AND "entityId"=$1`, cashId);
  const correct = (saleId: string, paymentId: string, body: object) =>
    call(a.owner, "post", `/sales/${saleId}/payments/${paymentId}/correct-method`, {
      reason: "Se marcó mal al cobrar",
      ...body,
    });

  it("a efectivo: avisa a gerencia, sin ninguna cifra", async () => {
    const who = await cashier(a);
    const cashId = await openCash(who, 0);
    const sale = await sell(a, who, cashId, [card(700)]);
    await correct(sale.id, sale.payments[0].id, { method: "cash" });
    const [alert, ...rest] = await alerts(cashId);
    expect(rest).toEqual([]);
    expect(alert).toMatchObject({ severity: "high", status: "new", branchId: "main" });
    expect(alert.message).toContain(sale.number);
    expect(alert.message).toContain(who.name);
    // Caja ciega: ni el importe ni el esperado.
    expect(alert.message).not.toMatch(/RD\$|700/);
    const manager = await person(A, "Gerente", ["sale:manage", "alerts:write"]);
    const seen = await call(manager, "get", "/alerts?type=cash_open_corrected");
    expect(seen.map((x: any) => x.id)).toContain(alert.id);
    // La cajera no lee alertas y la otra empresa no la ve.
    await call(who, "get", "/alerts?type=cash_open_corrected", undefined, 403);
    expect(await call(b.owner, "get", "/alerts?type=cash_open_corrected")).toEqual([]);
  });

  it("efectivo que sale de la caja abierta ajena: también avisa", async () => {
    const who = await cashier(a);
    const cashId = await openCash(who, 0);
    const sale = await sell(a, who, cashId, [cash(300)]);
    await correct(sale.id, sale.payments[0].id, { method: "card" });
    expect(await alerts(cashId)).toHaveLength(1);
  });

  it("caja propia abierta o sin efectivo de por medio: no avisa", async () => {
    const own = (await t.q(
      `SELECT id FROM "CashSession" WHERE "userId"=$1 AND "closedAt" IS NULL`, a.owner.id,
    ))[0]?.id ?? (await openCash(a.owner, 0));
    const mine = await sell(a, a.owner, own, [card(200)]);
    await correct(mine.id, mine.payments[0].id, { method: "cash" });
    expect(await alerts(own)).toEqual([]);
    const who = await cashier(a);
    const cashId = await openCash(who, 0);
    const sale = await sell(a, who, cashId, [card(200)]);
    await correct(sale.id, sale.payments[0].id, {
      method: "transfer", bank: "Banco de prueba", reference: "R-D2",
    });
    expect(await alerts(cashId)).toEqual([]);
  });
});
