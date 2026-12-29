// N1-018 (21-dic-2026): decisiones D1–D6 y C7 de Marcos, contra PostgreSQL real
// y la app Nest, con DOS empresas en el mismo entorno (las dos con sucursal
// «main»). Todos los datos son inventados.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import { inflateSync } from "node:zlib";
import { Database } from "../apps/api/src/common";
import { SalesController } from "../apps/api/src/sales";
import { tenantScope } from "../apps/api/src/tenant-context";
import { processTenantObjectDeletions } from "../apps/api/src/tenant-object-deletion";
import { objectReferenceForRow } from "../apps/api/src/tenant-object-portability";
import { parsePaymentObjectReference, tenantObjectStore } from "../apps/api/src/tenant-object-store";
import { planTenantPurge } from "../apps/api/src/tenant-purge";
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

describe("D2 · corregir la forma de pago en la caja abierta de otra persona", () => {
  let who: Person, cashId: string;
  beforeAll(async () => {
    who = await cashier(a);
    cashId = await openCash(who, 0);
  });
  const alerts = (paymentId: string) =>
    t.q(`SELECT * FROM "Alert" WHERE type='cash_open_corrected' AND key=$1`, "cash-open-corrected:" + paymentId);
  const correct = (saleId: string, paymentId: string, body: object, by = a.owner, status = 201) =>
    call(by, "post", `/sales/${saleId}/payments/${paymentId}/correct-method`, {
      reason: "Se marcó mal al cobrar",
      ...body,
    }, status);
  const change = async (from: object, body: object) => {
    const sale = await sell(a, who, cashId, [from]);
    await correct(sale.id, sale.payments[0].id, body);
    return { sale, paymentId: sale.payments[0].id as string };
  };

  it("a efectivo: avisa a gerencia, sin ninguna cifra", async () => {
    const { sale, paymentId } = await change(card(700), { method: "cash" });
    const [alert, ...rest] = await alerts(paymentId);
    expect(rest).toEqual([]);
    expect(alert).toMatchObject({ severity: "high", status: "new", branchId: "main", entityId: cashId });
    expect(alert.message).toContain(sale.number);
    expect(alert.message).toContain(who.name);
    expect(alert.message).toContain("de tarjeta a efectivo");
    // Caja ciega: ni el importe ni el esperado.
    expect(alert.message).not.toMatch(/RD\$|700/);
    const manager = await person(A, "Gerente", ["sale:manage", "alerts:write"]);
    const seen = await call(manager, "get", "/alerts?type=cash_open_corrected");
    expect(seen.map((x: any) => x.id)).toContain(alert.id);
    // La cajera no lee alertas y la otra empresa no la ve.
    await call(who, "get", "/alerts?type=cash_open_corrected", undefined, 403);
    expect(await call(b.owner, "get", "/alerts?type=cash_open_corrected")).toEqual([]);
  });

  it("todo cambio avisa, aunque no toque efectivo (decisión de Marcos, 21-dic)", async () => {
    for (const [from, body, text] of [
      [cash(300), { method: "card" }, "de efectivo a tarjeta"],
      [card(200), { method: "transfer", bank: "Banco de prueba", reference: "R-D2" }, "de tarjeta a transferencia"],
      [transfer(200), { method: "card" }, "de transferencia a tarjeta"],
      [card(200), { method: "credit" }, "de tarjeta a crédito"],
      [card(200), { method: "cod" }, "de tarjeta a contraentrega"],
    ] as const) {
      const { paymentId } = await change(from, body);
      const found = await alerts(paymentId);
      expect(found.map((x) => x.message), text).toEqual([expect.stringContaining(text)]);
      expect(found[0].message).not.toMatch(/RD\$|[23]00/);
    }
  });

  it("sin duplicados: el reintento no avisa y dos cambios dejan un solo aviso al día", async () => {
    const { sale, paymentId } = await change(card(200), { method: "cash" });
    await t.q(`UPDATE "Alert" SET status='resolved' WHERE key=$1`, "cash-open-corrected:" + paymentId);
    // Mismo medio: no cambia nada y no reabre el aviso.
    await correct(sale.id, paymentId, { method: "cash" });
    expect((await alerts(paymentId)).map((x) => x.status)).toEqual(["resolved"]);
    await correct(sale.id, paymentId, { method: "card" });
    expect(await alerts(paymentId)).toMatchObject([
      { status: "new", message: expect.stringContaining("de efectivo a tarjeta") },
    ]);
  });

  it("la caja propia no avisa y la otra empresa no puede corregir", async () => {
    const own = await openCash(a.owner, 0);
    const mine = await sell(a, a.owner, own, [card(200)]);
    await correct(mine.id, mine.payments[0].id, { method: "cash" });
    expect(await alerts(mine.payments[0].id)).toEqual([]);
    const sale = await sell(a, who, cashId, [card(200)]);
    const r = await t.http
      .post(`/api/sales/${sale.id}/payments/${sale.payments[0].id}/correct-method`)
      .set("Authorization", b.owner.token)
      .send({ method: "cash", reason: "Ajena de prueba" });
    expect([400, 404]).toContain(r.status);
    expect(await alerts(sale.payments[0].id)).toEqual([]);
  });
});

describe("D3 · comisión, receptor y comprobante al corregir pagos", () => {
  const PROOF = "object:v1:payment/";
  const setFee = async (c: Company, cardFeePercent: number) => {
    // Como la pantalla de Ajustes: la bitácora guarda el antes y el después.
    const [row] = await t.q(
      `SELECT data FROM "Settings" WHERE "tenantId"=$1::uuid AND id='main'`, c.tenant,
    );
    const data = { ...row.data, cardFeePercent };
    await t.q(
      `UPDATE "Settings" SET data=$2::jsonb WHERE "tenantId"=$1::uuid AND id='main'`,
      c.tenant, JSON.stringify(data),
    );
    await t.q(
      `INSERT INTO "AuditLog" ("tenantId",id,"userId",action,entity,"entityId","branchId",before,after,"createdAt")
       VALUES ($1::uuid,gen_random_uuid(),$2,'settings','settings','main','main',$3::jsonb,$4::jsonb,clock_timestamp())`,
      c.tenant, c.owner.id, JSON.stringify(row.data), JSON.stringify(data),
    );
  };
  const attachProof = async (paymentId: string) => {
    const url = `${PROOF}${randomUUID()}:image/png:68`;
    await t.q(`UPDATE "Payment" SET "proofUrl"=$2 WHERE id=$1::uuid`, paymentId, url);
    return url;
  };
  const pendingDeletion = (url: string) =>
    t.q(
      `SELECT "tenantId"::text AS tenant FROM "TenantObjectDeletion" WHERE "objectKey"=$1`,
      url.split(":")[2],
    );
  const ownCash = async (c: Company) =>
    ((await t.q(
      `SELECT id FROM "CashSession" WHERE "userId"=$1 AND "closedAt" IS NULL`, c.owner.id,
    ))[0]?.id as string) ?? (await openCash(c.owner, 0));
  const replace = (c: Company, saleId: string, rows: object[], status = 201) =>
    call(c.owner, "post", `/sales/${saleId}/payments/replace`, {
      payments: rows, reason: "Se cobró de otra forma", ownerConfirmed: true, allowTransfer: true,
    }, status);

  it("la comisión usa el porcentaje vigente en la venta, no el de hoy", async () => {
    const s = await ownCash(a);
    const one = await sell(a, a.owner, s, [cash(1000)]);
    const two = await sell(a, a.owner, s, [cash(1000)]);
    const other = await sell(b, b.owner, await ownCash(b), [cash(1000)]);
    await setFee(a, 4);
    await setFee(a, 6);
    try {
      await call(a.owner, "post", `/sales/${one.id}/payments/${one.payments[0].id}/correct-method`, {
        method: "card", reason: "Fue con tarjeta",
      });
      await replace(a, two.id, [cash(400), card(600)]);
      expect(n((await payments(one.id))[0].feeAmount)).toBe(25);
      const fees = (await payments(two.id)).map((p) => [p.method, n(p.feeAmount)]);
      expect(fees).toContainEqual(["card", 15]);
      expect(fees).toContainEqual(["cash", 0]);
      // La otra empresa no hereda el historial de A.
      await replace(b, other.id, [card(1000)]);
      expect(n((await payments(other.id))[0].feeAmount)).toBe(25);
      // Una venta de hoy usa el de hoy.
      const now = await sell(a, a.owner, s, [cash(1000)]);
      await replace(a, now.id, [card(1000)]);
      expect(n((await payments(now.id))[0].feeAmount)).toBe(60);
    } finally {
      await setFee(a, CARD_FEE);
    }
  });

  // PNG de 1×1: la foto se sube por la API, como en la pantalla.
  const PNG = Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==",
    "base64",
  );
  const upload = async (who: Person, paymentId: string) => {
    const r = await t.http
      .post(`/api/payments/${paymentId}/proof`)
      .set("Authorization", who.token)
      .attach("file", PNG, "comprobante.png");
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    return (await t.q(`SELECT "proofUrl" FROM "Payment" WHERE id=$1::uuid`, paymentId))[0]
      .proofUrl as string;
  };
  const evidence = (paymentId: string) =>
    t.q(`SELECT * FROM "PaymentProofEvidence" WHERE "paymentId"=$1::uuid`, paymentId);
  const correct = (c: Company, saleId: string, paymentId: string, method: string) =>
    t.http
      .post(`/api/sales/${saleId}/payments/${paymentId}/correct-method`)
      .set("Authorization", c.owner.token)
      .send({ method, reason: "No fue transferencia" });
  const view = (who: Person | null, id: string) => {
    const r = t.http.get(`/api/audit-log/proofs/${id}`);
    return who ? r.set("Authorization", who.token) : r;
  };
  // El limpiador de archivos, como si hubieran pasado 60 días.
  const cleanFiles = (tenant: string) =>
    tenantScope.run({ tenantId: tenant }, () =>
      processTenantObjectDeletions(t.app.get(Database), tenant, new Date(Date.now() + 60 * 86_400_000)),
    );
  // Con sesión válida y sin permiso de bitácora; se crean una sola vez.
  let denied: Promise<Person[]> | undefined;
  const expectKept = async (c: Company, saleId: string, paymentId: string, action: string) => {
    const [row, ...more] = await evidence(paymentId);
    expect(more).toEqual([]);
    expect(row).toMatchObject({ saleId, branchId: "main", tenantId: c.tenant });
    const [entry] = await audits(saleId, action);
    expect(entry.before.proofEvidenceIds).toEqual([row.id]);
    expect(JSON.stringify(entry)).not.toContain("base64");
    await cleanFiles(c.tenant);
    const r = await view(c.owner, row.id).buffer(true);
    expect(r.status).toBe(200);
    expect(r.headers["content-type"]).toContain("image/png");
    expect(r.headers["cache-control"]).toBe("private, no-store");
    expect(Buffer.compare(r.body as Buffer, PNG)).toBe(0);
    // Después de la limpieza: el pago activo sigue sin foto y nadie más la abre.
    const active = await t.http.get(`/api/payments/${paymentId}/proof`).set("Authorization", c.owner.token);
    expect([400, 404]).toContain(active.status);
    expect((await payments(saleId)).filter((p) => p.proofUrl)).toEqual([]);
    denied ??= Promise.all([
      cashier(a),
      person(A, "Gerente", ["sale:manage", "alerts:write", "reports:read"]),
    ]);
    for (const who of await denied) expect((await view(who, row.id)).status).toBe(403);
    expect((await view(b.owner, row.id)).status).toBe(404);
    return row;
  };

  it("externo: a cualquier otro medio la foto sale del pago y se conserva, aunque ya esté verificada", async () => {
    const s = await ownCash(a);
    for (const method of ["cash", "card", "credit", "cod"]) {
      const sale = await sell(a, a.owner, s, [transfer(100)]);
      const id = sale.payments[0].id;
      const url = await upload(a.owner, id);
      expect(url).toMatch(/^object:v1:payment/);
      await t.q(`UPDATE "Payment" SET status='ok' WHERE id=$1::uuid`, id);
      expect((await correct(a, sale.id, id, method)).status, method).toBe(201);
      expect((await payments(sale.id))[0]).toMatchObject({ method, proofUrl: null });
      expect(await pendingDeletion(url), "archivo mandado a borrar").toEqual([]);
      const row = await expectKept(a, sale.id, id, "payment_method_corrected");
      expect(row.proofUrl).toBe(url);
    }
  });

  it("externo, reemplazando pagos: la que cambia de medio y la que sobra", async () => {
    const s = await ownCash(a);
    const one = await sell(a, a.owner, s, [transfer(500)]);
    await upload(a.owner, one.payments[0].id);
    await replace(a, one.id, [card(500)]);
    expect((await payments(one.id))[0].proofUrl).toBeNull();
    await expectKept(a, one.id, one.payments[0].id, "sale_payments_replaced");
    const two = await sell(a, a.owner, s, [transfer(300), cash(700)]);
    const id = two.payments.find((p: any) => p.method === "transfer").id;
    await upload(a.owner, id);
    await replace(a, two.id, [cash(1000)]);
    expect((await payments(two.id)).map((p) => p.id)).not.toContain(id);
    await expectKept(a, two.id, id, "sale_payments_replaced");
  });

  it("embebido (foto dentro de la base): también se conserva y no sale en la bitácora", async () => {
    const s = await ownCash(a);
    const sale = await sell(a, a.owner, s, [transfer(100)]);
    const id = sale.payments[0].id;
    const url = "data:image/png;base64," + PNG.toString("base64");
    await t.q(`UPDATE "Payment" SET "proofUrl"=$2 WHERE id=$1::uuid`, id, url);
    expect((await correct(a, sale.id, id, "card")).status).toBe(201);
    const row = await expectKept(a, sale.id, id, "payment_method_corrected");
    expect(row.proofUrl).toBe(url);
  });

  it("embebido, reemplazando pagos: la que cambia de medio y la que sobra", async () => {
    const s = await ownCash(a);
    const url = "data:image/png;base64," + PNG.toString("base64");
    for (const [from, to] of [
      [[transfer(500)], [card(500)]],
      [[transfer(300), cash(700)], [cash(1000)]],
    ]) {
      const sale = await sell(a, a.owner, s, from);
      const id = sale.payments.find((p: any) => p.method === "transfer").id;
      await t.q(`UPDATE "Payment" SET "proofUrl"=$2 WHERE id=$1::uuid`, id, url);
      await replace(a, sale.id, to);
      const row = await expectKept(a, sale.id, id, "sale_payments_replaced");
      expect(row.proofUrl).toBe(url);
    }
  });

  it("solo la ve quien ve la bitácora de esa empresa", async () => {
    const s = await ownCash(a);
    const sale = await sell(a, a.owner, s, [transfer(100)]);
    const id = sale.payments[0].id;
    await upload(a.owner, id);
    expect((await correct(a, sale.id, id, "card")).status).toBe(201);
    const row = (await evidence(id))[0];
    const manager = await person(A, "Gerente", ["sale:manage", "alerts:write", "reports:read"]);
    // Sin sesión: el producto no sabe de qué empresa es y rechaza.
    expect([400, 401]).toContain((await view(null, row.id)).status);
    expect((await view(await cashier(a), row.id)).status).toBe(403);
    expect((await view(manager, row.id)).status).toBe(403);
    expect((await view(b.owner, row.id)).status).toBe(404);
    // Ya no cuelga del pago activo, ni la lista lleva la foto.
    expect(
      (await t.http.get(`/api/payments/${id}/proof`).set("Authorization", a.owner.token)).status,
    ).not.toBe(200);
    const log = await call(a.owner, "get", "/audit-log");
    const entry = log.find((x: any) => x.entityId === sale.id && x.action === "payment_method_corrected");
    expect(entry.before.proofEvidenceIds).toEqual([row.id]);
  });

  it("si la corrección falla no queda nada a medias, y el reintento conserva una sola", async () => {
    const s = await ownCash(a);
    const sale = await sell(a, a.owner, s, [transfer(100)]);
    const id = sale.payments[0].id;
    const url = await upload(a.owner, id);
    // Falla provocada en el último paso de la transacción: la bitácora.
    await t.q(`CREATE FUNCTION qa_falla() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
      IF NEW.action = 'payment_method_corrected' THEN RAISE EXCEPTION 'falla de prueba'; END IF; RETURN NEW; END $$`);
    await t.q(`CREATE TRIGGER qa_falla BEFORE INSERT ON "AuditLog" FOR EACH ROW EXECUTE FUNCTION qa_falla()`);
    try {
      expect((await correct(a, sale.id, id, "cash")).status).toBeGreaterThanOrEqual(400);
    } finally {
      await t.q(`DROP TRIGGER qa_falla ON "AuditLog"`);
      await t.q(`DROP FUNCTION qa_falla()`);
    }
    expect((await payments(sale.id))[0]).toMatchObject({ method: "transfer", proofUrl: url });
    expect(await evidence(id)).toEqual([]);
    expect(await pendingDeletion(url)).toEqual([]);
    // Dos envíos a la vez del mismo cambio.
    const both = await Promise.all([1, 2].map(() => correct(a, sale.id, id, "cash")));
    expect(both.some((r) => r.status === 201)).toBe(true);
    expect((await correct(a, sale.id, id, "cash")).status).toBe(201);
    await expectKept(a, sale.id, id, "payment_method_corrected");
    expect(await audits(sale.id, "payment_method_corrected")).toHaveLength(1);
  });

  it("anonimizar a la clienta borra también la foto conservada", async () => {
    const s = await ownCash(a);
    const customer = await newCustomer(A, "Clienta Por Borrar");
    const sale = await sell(a, a.owner, s, [transfer(100)], { customer });
    const id = sale.payments[0].id;
    const url = await upload(a.owner, id);
    expect((await correct(a, sale.id, id, "card")).status).toBe(201);
    const row = (await evidence(id))[0];
    await call(a.owner, "post", `/customers/${customer}/anonymize`, {
      reason: "Solicitud de prueba", requestRef: "QA-1",
    });
    expect(await evidence(id)).toEqual([]);
    expect(await pendingDeletion(url)).toEqual([{ tenant: A }]);
    expect((await view(a.owner, row.id)).status).toBe(404);
    // Control: la limpieza de estas pruebas sí borra archivos de verdad.
    const { key } = parsePaymentObjectReference(url)!;
    expect(await tenantObjectStore().get(A, key)).toEqual(PNG);
    await cleanFiles(A);
    await expect(tenantObjectStore().get(A, key)).rejects.toThrow();
  });

  // Defensa en profundidad: con una conexión que se salta RLS (superusuario),
  // el controlador mismo separa las empresas. Por HTTP ya lo impide RLS.
  it("sin RLS, el controlador no entrega la foto de otra empresa", async () => {
    const direct = new SalesController(t.db);
    const as = (c: Company) =>
      ({ id: c.owner.id, tenantId: c.tenant, branchId: "main", permissions: ["*"] }) as any;
    const open = async (run: (res: any) => Promise<unknown>) => {
      let sent: Buffer | undefined;
      const res: any = { setHeader: () => res, type: () => res, send: (x: Buffer) => (sent = x) };
      await run(res);
      return sent;
    };
    const url = "data:image/png;base64," + PNG.toString("base64");
    const s = await ownCash(b);
    const kept = await sell(b, b.owner, s, [transfer(100)]);
    const live = await sell(b, b.owner, s, [transfer(100)]);
    const [keptId, liveId] = [kept, live].map((x) => x.payments[0].id as string);
    await t.q(`UPDATE "Payment" SET "proofUrl"=$1, status='pending_verification' WHERE id IN ($2::uuid,$3::uuid)`, url, keptId, liveId);
    expect((await correct(b, kept.id, keptId, "card")).status).toBe(201);
    const row = (await evidence(keptId))[0];
    // Control: la misma conexión sí se la entrega a su dueña.
    expect(await open((r) => direct.auditProof(row.id, as(b), r))).toEqual(PNG);
    expect(await open((r) => direct.getPaymentProof(liveId, as(b), r))).toEqual(PNG);
    await expect(open((r) => direct.auditProof(row.id, as(a), r)), "conservada").rejects.toThrow();
    await expect(open((r) => direct.getPaymentProof(liveId, as(a), r)), "del pago").rejects.toThrow();
  });

  it("borrar y reponer la fila (restaurar) no pierde la foto; borrarla de verdad sí la elimina", async () => {
    const s = await ownCash(a);
    const sale = await sell(a, a.owner, s, [transfer(100)]);
    const id = sale.payments[0].id;
    const url = await upload(a.owner, id);
    const { key } = parsePaymentObjectReference(url)!;
    expect((await correct(a, sale.id, id, "card")).status).toBe(201);
    const row = (await evidence(id))[0];
    await t.q(`DELETE FROM "PaymentProofEvidence" WHERE id=$1::uuid`, row.id);
    await t.q(
      `INSERT INTO "PaymentProofEvidence" ("tenantId",id,"branchId","saleId","paymentId","proofUrl") VALUES ($1::uuid,$2::uuid,'main',$3::uuid,$4::uuid,$5)`,
      A, row.id, sale.id, id, url,
    );
    expect(await pendingDeletion(url), "la escena: quedó en cola").toEqual([{ tenant: A }]);
    await expectKept(a, sale.id, id, "payment_method_corrected");
    expect(await pendingDeletion(url), "la clave en uso sale de la cola").toEqual([]);
    // Lo mismo con una foto viva colgada del pago.
    const live = await sell(a, a.owner, s, [transfer(100)]);
    const liveUrl = await upload(a.owner, live.payments[0].id);
    await t.q(`INSERT INTO "TenantObjectDeletion" ("tenantId","objectKey") VALUES ($1::uuid,$2)`, A, liveUrl.split(":")[2]);
    await cleanFiles(A);
    expect(await tenantObjectStore().get(A, liveUrl.split(":")[2])).toEqual(PNG);
    // Borrado intencional: vuelve a la cola y el archivo sí desaparece.
    await t.q(`DELETE FROM "PaymentProofEvidence" WHERE id=$1::uuid`, row.id);
    expect(await pendingDeletion(url)).toEqual([{ tenant: A }]);
    await cleanFiles(A);
    await expect(tenantObjectStore().get(A, key)).rejects.toThrow();
    expect(await pendingDeletion(url)).toEqual([]);
  });

  it("subir otra foto mientras se corrige el pago no borra la conservada", async () => {
    const s = await ownCash(a);
    const sale = await sell(a, a.owner, s, [transfer(100)]);
    const id = sale.payments[0].id;
    await upload(a.owner, id);
    // La corrección entra justo cuando la segunda foto ya se está guardando.
    const store = Object.getPrototypeOf(tenantObjectStore());
    const put = store.put;
    store.put = async function (...args: unknown[]) {
      store.put = put;
      expect((await correct(a, sale.id, id, "card")).status).toBe(201);
      return put.apply(this, args);
    };
    let second;
    try {
      second = await t.http.post(`/api/payments/${id}/proof`)
        .set("Authorization", a.owner.token).attach("file", PNG, "otra.png");
    } finally {
      store.put = put;
    }
    await expectKept(a, sale.id, id, "payment_method_corrected");
    expect(second.status).toBe(409);
  });

  it("las fotos viejas se encuentran aunque la bitácora ya no las muestre", async () => {
    const s = await ownCash(a);
    const url = "data:image/png;base64," + PNG.toString("base64");
    const keep = async (c: Company, session: string) => {
      const sale = await sell(c, c.owner, session, [transfer(100)]);
      const id = sale.payments[0].id;
      await t.q(`UPDATE "Payment" SET "proofUrl"=$2 WHERE id=$1::uuid`, id, url);
      expect((await correct(c, sale.id, id, "card")).status).toBe(201);
      return { sale, row: (await evidence(id))[0] };
    };
    const old = await keep(a, s);
    const theirs = await keep(b, await ownCash(b));
    await t.q(`UPDATE "PaymentProofEvidence" SET "createdAt"='2025-01-01' WHERE id=$1::uuid`, old.row.id);
    await t.q(`UPDATE "AuditLog" SET "createdAt"='2025-01-01' WHERE "entityId"=$1`, old.sale.id);
    // 300 movimientos más nuevos y 45 fotos más nuevas (inventados).
    await t.q(
      `INSERT INTO "AuditLog" ("tenantId",id,"userId",action,entity,"entityId","branchId")
       SELECT $1::uuid, gen_random_uuid(), $2, 'qa', 'qa', 'qa', 'main' FROM generate_series(1,300)`, A, a.owner.id);
    await t.q(
      `INSERT INTO "PaymentProofEvidence" ("tenantId",id,"branchId","saleId","paymentId","proofUrl")
       SELECT $1::uuid, gen_random_uuid(), 'main', $2::uuid, gen_random_uuid(), $3 FROM generate_series(1,45)`,
      A, old.sale.id, url);
    // Otra sucursal de la misma empresa: no sale en esta.
    const other = randomUUID();
    await t.q(
      `INSERT INTO "PaymentProofEvidence" ("tenantId",id,"branchId","saleId","paymentId","proofUrl")
       VALUES ($1::uuid,$2::uuid,'otra',$3::uuid,gen_random_uuid(),$4)`, A, other, old.sale.id, url);
    const log = await call(a.owner, "get", "/audit-log");
    expect(log.some((x: any) => x.entityId === old.sale.id), "la escena: fuera de las 300").toBe(false);

    const list = (query: string, who = a.owner, status = 200) =>
      call(who, "get", "/audit-log/proofs" + query, undefined, status);
    const total = n((await t.q(
      `SELECT count(*) AS c FROM "PaymentProofEvidence" WHERE "tenantId"=$1::uuid AND "branchId"='main'`, A))[0].c);
    const seen: any[] = [];
    for (let page = 1, more = true; more; page++) {
      const r = await list("?page=" + page);
      expect(r.rows.length).toBeLessThanOrEqual(20);
      seen.push(...r.rows);
      more = r.hasMore;
    }
    // Todas una sola vez, la más vieja al final, sin las ajenas ni la imagen dentro.
    expect(seen).toHaveLength(total);
    expect(new Set(seen.map((x) => x.id)).size).toBe(total);
    expect(seen.at(-1)).toEqual({ id: old.row.id, createdAt: "2025-01-01T00:00:00.000Z", number: old.sale.number });
    expect(seen.map((x) => x.id)).not.toContain(theirs.row.id);
    expect(seen.map((x) => x.id)).not.toContain(other);
    // Y desde ahí se abre.
    const photo = await view(a.owner, seen.at(-1).id).buffer(true);
    expect(Buffer.compare(photo.body as Buffer, PNG)).toBe(0);

    // Por número de factura.
    const second = await keep(a, s);
    expect((await list("?search=" + encodeURIComponent(second.sale.number))).rows).toEqual([
      expect.objectContaining({ id: second.row.id }),
    ]);
    expect((await list("?search=no-existe")).rows).toEqual([]);

    // Mismos permisos que la bitácora, y B solo ve las suyas.
    await list("", await cashier(a), 403);
    await list("", await person(A, "Gerente", ["sale:manage", "alerts:write", "reports:read"]), 403);
    const mine = await list("?page=1", b.owner);
    expect(mine.rows.map((x: any) => x.id)).toContain(theirs.row.id);
    expect(mine.rows.map((x: any) => x.id)).not.toContain(old.row.id);
    // Sin RLS también.
    const direct = await new SalesController(t.db).auditProofs(
      { id: b.owner.id, tenantId: B, branchId: "main", permissions: ["*"] } as any);
    expect(direct.rows.map((x: any) => x.id).sort()).toEqual(mine.rows.map((x: any) => x.id).sort());
  });

  // Subidas a la vez que otra operación. `before` corre cuando la subida ya leyó
  // el pago y todavía no lo ha cambiado.
  const OTHER = Buffer.concat([PNG, Buffer.from([0])]);
  const send = (id: string, bytes: Buffer) =>
    t.http.post(`/api/payments/${id}/proof`)
      .set("Authorization", a.owner.token).attach("file", bytes, "foto.png");
  const withPut = async <T>(before: () => Promise<unknown>, run: () => Promise<T>) => {
    const store = Object.getPrototypeOf(tenantObjectStore());
    const put = store.put;
    store.put = async function (...args: unknown[]) {
      await before();
      return put.apply(this, args);
    };
    try {
      return await run();
    } finally {
      store.put = put;
    }
  };
  // Instalado: la foto va dentro de la base y no hay almacén. Controlador directo.
  const embeddedUpload = async (id: string, bytes: Buffer, before: () => Promise<unknown>) => {
    const db = new Proxy(t.db, {
      get: (target, key) =>
        key === "$transaction"
          ? async (...args: any[]) => {
              process.env.PRODUCT_TENANCY = "required";
              await before();
              return target.$transaction(...args);
            }
          : target[key],
    });
    delete process.env.PRODUCT_TENANCY;
    try {
      return await tenantScope.run({ tenantId: A }, () =>
        new SalesController(db).paymentProof(
          id, { buffer: bytes, size: bytes.length },
          { id: a.owner.id, tenantId: A, branchId: "main", permissions: ["*"] } as any,
        ));
    } finally {
      process.env.PRODUCT_TENANCY = "required";
    }
  };
  const together = (size: number) => {
    let release!: () => void;
    const all = new Promise<void>((done) => (release = done));
    return async () => {
      if (--size === 0) release();
      await all;
    };
  };
  const dataUrl = (bytes: Buffer) => "data:image/png;base64," + bytes.toString("base64");
  const newTransfer = async () => {
    const sale = await sell(a, a.owner, await ownCash(a), [transfer(100)]);
    return { sale, id: sale.payments[0].id as string };
  };
  const proofOf = async (id: string) =>
    (await t.q(`SELECT "proofUrl" FROM "Payment" WHERE id=$1::uuid`, id))[0].proofUrl as string;
  const roundTrip = async (sale: any, id: string) => {
    for (const method of ["card", "transfer"]) {
      await call(a.owner, "post", `/sales/${sale.id}/payments/${id}/correct-method`, {
        method, reason: "Ida y vuelta", bank: "BHD", reference: "QA" + ++seq,
      });
    }
  };

  it("ABA externa: ida y vuelta a transferencia durante la subida no borra la conservada", async () => {
    const { sale, id } = await newTransfer();
    const url = await upload(a.owner, id);
    const { key } = parsePaymentObjectReference(url)!;
    const r = await withPut(() => roundTrip(sale, id), () => send(id, OTHER));
    expect(await tenantObjectStore().get(A, key), "foto conservada").toEqual(PNG);
    expect(r.status).toBe(409);
    expect(r.body.message).toContain("cambió");
    expect((await payments(sale.id))[0]).toMatchObject({ method: "transfer", proofUrl: null });
    const [row, ...more] = await evidence(id);
    expect([row.proofUrl, more]).toEqual([url, []]);
    await cleanFiles(A);
    expect(Buffer.compare((await view(a.owner, row.id).buffer(true)).body, PNG)).toBe(0);
    // El borrado intencional sigue eliminando el archivo.
    await t.q(`DELETE FROM "PaymentProofEvidence" WHERE id=$1::uuid`, row.id);
    await cleanFiles(A);
    await expect(tenantObjectStore().get(A, key)).rejects.toThrow();
  });

  it("ABA embebida: la conservada queda igual y la subida atrasada no entra", async () => {
    const { sale, id } = await newTransfer();
    await t.q(`UPDATE "Payment" SET "proofUrl"=$2 WHERE id=$1::uuid`, id, dataUrl(PNG));
    await expect(embeddedUpload(id, OTHER, () => roundTrip(sale, id))).rejects.toMatchObject({ status: 409 });
    expect((await evidence(id)).map((x) => x.proofUrl)).toEqual([dataUrl(PNG)]);
    expect(await proofOf(id)).toBeNull();
  });

  // Cotejo D1–D6 (ChatGPT, 26-dic): la subida vuelve a comprobar el pago, el
  // cliente y el permiso al guardar.
  const sendAs = (who: Person, id: string) =>
    t.http.post(`/api/payments/${id}/proof`)
      .set("Authorization", who.token).attach("file", OTHER, "foto.png");
  const expectRejected = async (id: string, r: any, status = 409) => {
    expect(r.status, JSON.stringify(r.body)).toBe(status);
    expect(await proofOf(id)).toBeNull();
    expect(await evidence(id)).toEqual([]);
  };

  it("H03: anonimizar a la clienta durante la subida no le devuelve un comprobante", async () => {
    const customer = await newCustomer(A, "Clienta En Subida");
    const sale = await sell(a, a.owner, await ownCash(a), [transfer(100)], { customer });
    const id = sale.payments[0].id;
    const r = await withPut(
      () => call(a.owner, "post", `/customers/${customer}/anonymize`, { reason: "Solicitud de prueba", requestRef: "QA-2" }),
      () => send(id, OTHER));
    await expectRejected(id, r);
    expect(r.body.message).toContain("anonimizado");
  });

  it("H04: ida y vuelta durante la primera subida, sin foto previa, también la descarta", async () => {
    const { sale, id } = await newTransfer();
    await expectRejected(id, await withPut(() => roundTrip(sale, id), () => send(id, OTHER)));
  });

  it("H05: la foto atrasada no entra si el pago ya es de otro importe", async () => {
    const { sale, id } = await newTransfer();
    const r = await withPut(
      () => replace(a, sale.id, [transfer(60, "OTRA"), cash(40)]), () => send(id, OTHER));
    expect((await payments(sale.id)).find((p) => p.id === id)).toMatchObject({ method: "transfer", reference: "OTRA" });
    await expectRejected(id, r);
  });

  it("H05: tampoco entra si el pago cambió antes de llegar el archivo o la pantalla era vieja", async () => {
    const { sale, id } = await newTransfer();
    const seen = (await payments(sale.id))[0];
    const sendSeen = () =>
      t.http.post(`/api/payments/${id}/proof`).set("Authorization", a.owner.token)
        .field("expectedAmount", String(seen.amount)).field("expectedReference", seen.reference)
        .attach("file", OTHER, "foto.png");
    await replace(a, sale.id, [transfer(60, "OTRA"), cash(40)]);
    await expectRejected(id, await sendSeen());
    // Mismo importe y otra referencia: también.
    await replace(a, sale.id, [transfer(100, "TERCERA")]);
    await expectRejected(id, await sendSeen());
    // Vuelve a ser el que se vio: entra.
    await call(a.owner, "post", `/payments/${id}/correct-transfer`, {
      bank: seen.bank, reference: seen.reference,
      expectedBank: seen.bank, expectedReference: "TERCERA", reason: "Referencia corregida",
    });
    expect((await sendSeen()).status).toBe(201);
  });

  it("H06: la foto atrasada no entra si la transferencia ya se verificó", async () => {
    const { id } = await newTransfer();
    const r = await withPut(() => call(a.owner, "post", `/payments/${id}/verify`, {}), () => send(id, OTHER));
    await expectRejected(id, r);
  });

  it("H08: pierde el permiso durante la subida: ni la caja que ya no es suya ni el rol retirado", async () => {
    const who = await cashier(a);
    const sale = await sell(a, who, await openCash(who), [transfer(100)]);
    const id = sale.payments[0].id;
    const other = await ownCash(a);
    const moved = await withPut(
      () => call(a.owner, "post", `/payments/${id}/move-cash-session`, { cashSessionId: other, reason: "Era de la otra caja" }),
      () => sendAs(who, id));
    await expectRejected(id, moved);
    expect((await sendAs(who, id)).status).toBe(403);

    const manager = await person(A, "Gerente", ["sale:manage"]);
    const next = await newTransfer();
    const revoked = await withPut(
      () => t.q(`UPDATE "Role" SET permissions='{}' WHERE id=(SELECT "roleId" FROM "User" WHERE id=$1::uuid)`, manager.id),
      () => sendAs(manager, next.id));
    await expectRejected(next.id, revoked, 403);
  });

  // El limpiador, detenido justo después de una de sus consultas de uso.
  const cleanPaused = (key: string, models: string[], between: () => Promise<unknown>) => {
    const real = t.app.get(Database);
    const wrap = (tx: any) => new Proxy(tx, {
      get: (target: any, name) =>
        !models.includes(name as string) ? target[name] : {
          findFirst: async (args: any) => {
            const row = await target[name].findFirst(args);
            await between();
            return row;
          },
        },
    });
    const db = new Proxy(wrap(real), {
      get: (target: any, name) =>
        name === "$transaction"
          ? (work: any, options: any) => real.$transaction((tx: any) => work(wrap(tx)), options)
          : target[name],
    });
    return processTenantObjectDeletions(db, A, new Date(), key);
  };
  const enqueue = (key: string) =>
    t.q(`INSERT INTO "TenantObjectDeletion"("tenantId","objectKey") VALUES ($1::uuid,$2)`, A, key);

  it("H01: el limpiador no borra la foto que pasa a evidencia entre sus dos consultas", async () => {
    const { sale, id } = await newTransfer();
    const { key } = parsePaymentObjectReference(await upload(a.owner, id))!;
    await enqueue(key);
    let once = false;
    const correctOnce = async () => {
      if (once) return;
      once = true;
      expect((await correct(a, sale.id, id, "card")).status).toBe(201);
    };
    // Sea cual sea el orden de sus consultas, se detiene tras la primera.
    await cleanPaused(key, ["payment", "paymentProofEvidence"], correctOnce);
    expect(once).toBe(true);
    await cleanFiles(A);
    expect(await tenantObjectStore().get(A, key)).toEqual(PNG);
    const [row] = await evidence(id);
    expect(Buffer.compare((await view(a.owner, row.id).buffer(true)).body, PNG)).toBe(0);
  });

  it("H02: soltar la foto mientras el limpiador la ve en uso no deja el archivo suelto", async () => {
    const { id } = await newTransfer();
    const { key } = parsePaymentObjectReference(await upload(a.owner, id))!;
    await enqueue(key);
    let drop: Promise<unknown> | undefined;
    await cleanPaused(key, ["payment"], async () => {
      drop = t.q(`UPDATE "Payment" SET "proofUrl"=NULL WHERE id=$1::uuid`, id);
      // Termina (sin candado) o queda esperando al limpiador.
      await Promise.race([drop, new Promise((r) => setTimeout(r, 500))]);
    });
    await drop;
    await cleanFiles(A);
    await expect(tenantObjectStore().get(A, key)).rejects.toThrow();
  });

  it("H09: si la reserva venció y el limpiador pasó, la subida se rechaza y no deja archivos", async () => {
    const { id } = await newTransfer();
    let key = "";
    const store = Object.getPrototypeOf(tenantObjectStore());
    const put = store.put;
    store.put = async function (...args: any[]) {
      key = args[1];
      await put.apply(this, args);
      await cleanFiles(A);
    };
    let r;
    try {
      r = await send(id, OTHER);
    } finally {
      store.put = put;
    }
    await expectRejected(id, r);
    expect(r.body.message).toContain("tardó demasiado");
    await expect(tenantObjectStore().get(A, key)).rejects.toThrow();
    expect(await t.q(`SELECT 1 FROM "TenantObjectDeletion" WHERE "objectKey"=$1`, key)).toEqual([]);
  });

  it("dos subidas a la vez, externas: gana una y la otra no la pisa ni deja archivos", async () => {
    for (const first of [false, true]) {
      const { id } = await newTransfer();
      const old = first ? await upload(a.owner, id) : null;
      const keys: string[] = [];
      const wait = together(2);
      const store = Object.getPrototypeOf(tenantObjectStore());
      const put = store.put;
      store.put = async function (...args: any[]) {
        keys.push(args[1]);
        await wait();
        return put.apply(this, args);
      };
      let both;
      try {
        both = await Promise.all([send(id, PNG), send(id, OTHER)]);
      } finally {
        store.put = put;
      }
      expect(both.map((r) => r.status).sort()).toEqual([201, 409]);
      const winner = parsePaymentObjectReference(await proofOf(id))!.key;
      expect(await tenantObjectStore().get(A, winner)).toEqual(both[0].status === 201 ? PNG : OTHER);
      expect(keys).toHaveLength(2);
      for (const key of keys.filter((k) => k !== winner))
        await expect(tenantObjectStore().get(A, key)).rejects.toThrow();
      // La previa queda como evidencia una sola vez (26-dic); la perdedora, no.
      expect((await evidence(id)).map((row) => row.proofUrl)).toEqual(old ? [old] : []);
      if (old) expect(await tenantObjectStore().get(A, old.split(":")[2])).toEqual(PNG);
    }
  });

  it("dos subidas a la vez, embebidas: gana una y la otra no la pisa", async () => {
    const { id } = await newTransfer();
    // Las dos ya leyeron el pago; la segunda confirma antes que la primera.
    await expect(
      embeddedUpload(id, OTHER, () => embeddedUpload(id, PNG, async () => undefined)),
    ).rejects.toMatchObject({ status: 409 });
    expect(await proofOf(id)).toBe(dataUrl(PNG));
  });

  // Marcos, 26-dic: la foto previa que respaldó una operación se conserva
  // también al reemplazarla (antes se eliminaba en el momento).
  it("reemplazar la foto conserva cada anterior, externa: tres cambios seguidos", async () => {
    const { id } = await newTransfer();
    await upload(a.owner, id);
    const THIRD = Buffer.concat([PNG, Buffer.from("tercera")]);
    for (const bytes of [OTHER, THIRD, PNG]) expect((await send(id, bytes)).status).toBe(201);
    await cleanFiles(A);
    const kept = await evidence(id);
    const bytes = await Promise.all(
      kept.map(async (row) => (await view(a.owner, row.id).buffer(true)).body as Buffer));
    expect(bytes).toHaveLength(3);
    for (const expected of [PNG, OTHER, THIRD])
      expect(bytes.some((got) => Buffer.compare(got, expected) === 0)).toBe(true);
    const url = await proofOf(id);
    expect(await tenantObjectStore().get(A, url.split(":")[2])).toEqual(PNG);
    expect(await pendingDeletion(url)).toEqual([]);
    expect((await view(await cashier(a), kept[0].id)).status).toBe(403);
    expect((await view(b.owner, kept[0].id)).status).toBe(404);
    const [log] = await t.q(
      `SELECT before FROM "AuditLog" WHERE action='payment_proof' AND after->>'paymentId'=$1 ORDER BY "createdAt" DESC LIMIT 1`, id);
    expect(kept.map((row) => row.id)).toContain(log.before.proofEvidenceIds[0]);
  });

  it("reemplazar la foto conserva la anterior, embebida; la primera subida no crea evidencia", async () => {
    const { id } = await newTransfer();
    await embeddedUpload(id, PNG, async () => undefined);
    expect(await evidence(id)).toEqual([]);
    await embeddedUpload(id, OTHER, async () => undefined);
    expect((await evidence(id)).map((row) => row.proofUrl)).toEqual([dataUrl(PNG)]);
    expect(await proofOf(id)).toBe(dataUrl(OTHER));
  });

  it("reemplazar la foto no cambia monto, estado ni caja", async () => {
    const { id } = await newTransfer();
    await upload(a.owner, id);
    const read = () => t.q(
      `SELECT amount, method, status, "cashSessionId" FROM "Payment" WHERE id=$1::uuid`, id);
    const before = await read();
    expect((await send(id, OTHER)).status).toBe(201);
    expect(await read()).toEqual(before);
  });

  it("si la subida se revierte, el pago conserva su foto y la nueva no queda suelta", async () => {
    const { id } = await newTransfer();
    const url = await upload(a.owner, id);
    const keys: string[] = [];
    const store = Object.getPrototypeOf(tenantObjectStore());
    const put = store.put;
    store.put = function (...args: any[]) {
      keys.push(args[1]);
      return put.apply(this, args);
    };
    await t.q(`CREATE FUNCTION qa_falla_foto() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
      IF NEW.action = 'payment_proof' THEN RAISE EXCEPTION 'falla de prueba'; END IF; RETURN NEW; END $$`);
    await t.q(`CREATE TRIGGER qa_falla_foto BEFORE INSERT ON "AuditLog" FOR EACH ROW EXECUTE FUNCTION qa_falla_foto()`);
    try {
      expect((await send(id, OTHER)).status).toBeGreaterThanOrEqual(400);
    } finally {
      store.put = put;
      await t.q(`DROP TRIGGER qa_falla_foto ON "AuditLog"`);
      await t.q(`DROP FUNCTION qa_falla_foto()`);
    }
    expect(await proofOf(id)).toBe(url);
    expect(await tenantObjectStore().get(A, url.split(":")[2])).toEqual(PNG);
    expect(await pendingDeletion(url)).toEqual([]);
    expect(keys).toHaveLength(1);
    await expect(tenantObjectStore().get(A, keys[0])).rejects.toThrow();
    expect(await t.q(`SELECT 1 FROM "TenantObjectDeletion" WHERE "objectKey"=$1`, keys[0])).toEqual([]);
  });

  it("reemplazar la foto no borra un archivo que también es evidencia", async () => {
    // Datos repuestos: el pago volvió a apuntar a una foto que ya estaba conservada.
    const { sale, id } = await newTransfer();
    const url = await upload(a.owner, id);
    await roundTrip(sale, id);
    await t.q(`UPDATE "Payment" SET "proofUrl"=$2 WHERE id=$1::uuid`, id, url);
    expect((await send(id, OTHER)).status).toBe(201);
    await cleanFiles(A);
    expect(await tenantObjectStore().get(A, url.split(":")[2])).toEqual(PNG);
  });

  it("si la base confirmó pero la respuesta se perdió, la foto recién guardada no se borra", async () => {
    const { id } = await newTransfer();
    const real = t.app.get(Database);
    const db = new Proxy(real, {
      get: (target: any, key) =>
        key === "$transaction"
          ? async (...args: any[]) => {
              await target.$transaction(...args);
              throw new Error("conexión perdida después de confirmar");
            }
          : target[key],
    });
    await expect(
      tenantScope.run({ tenantId: A }, () =>
        new SalesController(db).paymentProof(
          id, { buffer: PNG, size: PNG.length },
          { id: a.owner.id, tenantId: A, branchId: "main", permissions: ["*"] } as any,
        )),
    ).rejects.toThrow("conexión perdida");
    const url = await proofOf(id);
    expect(await tenantObjectStore().get(A, url.split(":")[2])).toEqual(PNG);
  });

  // Carrera inversa (N1-029), sin depender de tiempos: un candado de la base
  // detiene a la primera operación antes de confirmar, y no se suelta hasta que
  // la segunda termina o queda esperando a la primera.
  const paused = async <F, S>(table: string, when: string, first: () => Promise<F>, second: () => Promise<S>) => {
    const until = async (ready: () => Promise<boolean>) => {
      for (let i = 0; i < 400; i++) {
        if (await ready()) return;
        await new Promise((r) => setTimeout(r, 20));
      }
      throw new Error("La escena no llegó a su punto.");
    };
    const waiting = async (types: string) =>
      n((await t.q(`SELECT count(*) AS c FROM pg_locks WHERE NOT granted AND locktype IN (${types})`))[0].c) > 0;
    await t.q(`CREATE FUNCTION qa_pausa() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
      IF ${when} THEN PERFORM pg_advisory_xact_lock(29); END IF; RETURN NEW; END $$`);
    await t.q(`CREATE TRIGGER qa_pausa BEFORE INSERT ON "${table}" FOR EACH ROW EXECUTE FUNCTION qa_pausa()`);
    let release!: () => void, held!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    const taken = new Promise<void>((r) => (held = r));
    const holder = t.db.$transaction(async (tx: any) => {
      await tx.$executeRawUnsafe(`SELECT pg_advisory_xact_lock(29)`);
      held();
      await gate;
    }, { timeout: 30_000 });
    try {
      await taken;
      const one = first();
      await until(() => waiting(`'advisory'`));
      let done = false;
      const two = second().finally(() => (done = true));
      two.catch(() => undefined);
      await until(async () => done || (await waiting(`'transactionid','tuple'`)));
      release();
      return await Promise.allSettled([one, two]);
    } finally {
      release();
      await holder;
      await t.q(`DROP TRIGGER qa_pausa ON "${table}"`);
      await t.q(`DROP FUNCTION qa_pausa()`);
    }
  };
  // Con `await`: supertest no envía la petición hasta que alguien la espera.
  const status = async (request: PromiseLike<{ status: number }>) => (await request).status;
  const change = {
    corregir: (sale: any, id: string) => status(correct(a, sale.id, id, "card")),
    reemplazar: (sale: any) => replace(a, sale.id, [card(100)]).then(() => 201),
  };

  for (const [name, run] of Object.entries(change)) {
    it(`${name} y subir foto a la vez: si la corrección va primero, la conservada no se pierde`, async () => {
      const { sale, id } = await newTransfer();
      const url = await upload(a.owner, id);
      const [corrected, uploaded] = await paused(
        "PaymentProofEvidence", "true", () => run(sale, id), () => status(send(id, OTHER)));
      const [row, ...more] = await evidence(id);
      expect([row.proofUrl, more]).toEqual([url, []]);
      expect(await tenantObjectStore().get(A, url.split(":")[2]), "foto conservada").toEqual(PNG);
      expect([corrected, uploaded]).toEqual([
        { status: "fulfilled", value: 201 }, { status: "fulfilled", value: 409 },
      ]);
      expect(await proofOf(id)).toBeNull();
      await cleanFiles(A);
      expect(Buffer.compare((await view(a.owner, row.id).buffer(true)).body, PNG)).toBe(0);
    });

    it(`${name} y subir foto a la vez: si la subida va primero, se conservan las dos`, async () => {
      const { sale, id } = await newTransfer();
      const old = await upload(a.owner, id);
      const [uploaded, corrected] = await paused(
        "AuditLog", "NEW.action = 'payment_proof'", () => status(send(id, OTHER)), () => run(sale, id));
      expect([uploaded, corrected]).toEqual([
        { status: "fulfilled", value: 201 }, { status: "fulfilled", value: 201 },
      ]);
      const kept = await evidence(id);
      expect(kept).toHaveLength(2);
      expect(await proofOf(id)).toBeNull();
      await cleanFiles(A);
      // Quedan las dos: la reemplazada (26-dic) y la que tenía al corregir (D3).
      for (const row of kept)
        expect(Buffer.compare(
          (await view(a.owner, row.id).buffer(true)).body, row.proofUrl === old ? PNG : OTHER)).toBe(0);
      expect(kept.some((row) => row.proofUrl === old)).toBe(true);
    });
  }

  it("corregir y subir foto a la vez, embebida: la conservada queda igual y la subida no entra", async () => {
    const { sale, id } = await newTransfer();
    await t.q(`UPDATE "Payment" SET "proofUrl"=$2 WHERE id=$1::uuid`, id, dataUrl(PNG));
    const [corrected, uploaded] = await paused(
      "PaymentProofEvidence", "true",
      () => change.corregir(sale, id), () => embeddedUpload(id, OTHER, async () => undefined));
    expect(corrected).toEqual({ status: "fulfilled", value: 201 });
    expect(uploaded).toMatchObject({ status: "rejected", reason: { status: 409 } });
    expect((await evidence(id)).map((x) => x.proofUrl)).toEqual([dataUrl(PNG)]);
    expect(await proofOf(id)).toBeNull();
  });

  it("la misma transferencia conserva su comprobante aunque cambie de lugar en la lista", async () => {
    const s = await ownCash(a);
    const sale = await sell(a, a.owner, s, [transfer(300, "FIJA"), cash(700)]);
    const id = sale.payments.find((p: any) => p.method === "transfer").id;
    const url = await attachProof(id);
    await replace(a, sale.id, [card(700), transfer(300, "FIJA")]);
    const rows = await payments(sale.id);
    expect(rows).toHaveLength(2);
    expect(rows.find((p) => p.method === "transfer")).toMatchObject({ id, proofUrl: url });
    expect(rows.find((p) => p.method === "card")!.proofUrl).toBeNull();
    expect(await pendingDeletion(url)).toEqual([]);
  });

  it("quien recibió se conserva; solo cambia si cambia la caja", async () => {
    const one = await cashier(a), two = await cashier(a);
    const receiver = await cashier(a);
    const s1 = await openCash(one), s2 = await openCash(two);
    const sale = await sell(a, one, s1, [cash(400), card(600)]);
    const byMethod = (m: string) => sale.payments.find((p: any) => p.method === m).id;
    await t.q(`UPDATE "Payment" SET "receivedById"=$2::uuid WHERE "saleId"=$1::uuid`, sale.id, receiver.id);
    // El cobro con tarjeta quedó en la caja de la segunda cajera.
    await t.q(`UPDATE "Payment" SET "cashSessionId"=$2::uuid WHERE id=$1::uuid`, byMethod("card"), s2);
    await closeCash(a.owner, s1, { countedCash: 400 });
    await closeCash(a.owner, s2, { countedCard: 600 });
    await replace(a, sale.id, [
      { ...cash(500), cashSessionId: s1 },
      { ...card(500), cashSessionId: s1 },
    ]);
    const rows = await payments(sale.id);
    expect(rows.find((p) => p.method === "cash")!.receivedById).toBe(receiver.id);
    expect(rows.find((p) => p.method === "card")!.receivedById).toBe(one.id);
  });

  it("dos empresas: B no reemplaza ni corrige los pagos de A", async () => {
    const s = await ownCash(a);
    const sale = await sell(a, a.owner, s, [cash(500)]);
    const before = await payments(sale.id);
    await replace(b, sale.id, [card(500)], 400);
    const r = await t.http
      .post(`/api/sales/${sale.id}/payments/${sale.payments[0].id}/correct-method`)
      .set("Authorization", b.owner.token)
      .send({ method: "card", reason: "Ajena de prueba" });
    expect([400, 404]).toContain(r.status);
    expect(await payments(sale.id)).toEqual(before);
  });
});

describe("D4 · corregir el lote solo desde un equipo registrado", () => {
  const closed = async (c: Company, batchNumber: string) => {
    const who = await cashier(c);
    const cashId = await openCash(who);
    await sell(c, who, cashId, [card(100)]);
    await closeCash(c.owner, cashId, { countedCard: 100, batchNumber });
    return cashId;
  };
  const body = (batchNumber: string) => ({
    batchNumber, reason: "El voucher del verifón dice otro número",
  });

  it("sin equipo se rechaza y nada cambia; con equipo se corrige", async () => {
    const cashId = await closed(a, "D4-1");
    const before = await session(cashId);
    const loose = await person(A, "Dueña sin equipo", ["*"], false);
    const r = await t.http
      .post(`/api/cash-sessions/${cashId}/correct-batch`)
      .set("Authorization", loose.token)
      .send(body("D4-2"));
    expect(r.status, JSON.stringify(r.body)).toBe(403);
    expect(await session(cashId)).toEqual(before);
    expect(await audits(cashId, "batch_corrected")).toEqual([]);
    await call(a.owner, "post", `/cash-sessions/${cashId}/correct-batch`, body("D4-2"));
    expect((await session(cashId)).closeDetails.batchNumber).toBe("D4-2");
  });

  it("dos empresas: el mismo lote no choca y la caja ajena no se toca", async () => {
    const mine = await closed(a, "D4-3");
    const theirs = await closed(b, "D4-IGUAL");
    const before = await session(theirs);
    await call(a.owner, "post", `/cash-sessions/${mine}/correct-batch`, body("D4-IGUAL"));
    await call(a.owner, "post", `/cash-sessions/${theirs}/correct-batch`, body("D4-9"), 404);
    expect(await session(theirs)).toEqual(before);
    // En la misma empresa sí choca.
    const again = await closed(a, "D4-4");
    await call(a.owner, "post", `/cash-sessions/${again}/correct-batch`, body("D4-IGUAL"), 400);
  });
});

// Venta en octubre y devolución en noviembre (fechas movidas en la base: la API
// siempre usa la de hoy).
const OCT = "?from=2026-10-01&to=2026-10-31";
const NOV = "?from=2026-11-01&to=2026-11-30";
const at = (table: string, id: string, date: string) =>
  t.q(`UPDATE "${table}" SET "createdAt"=$2::timestamp WHERE id=$1::uuid`, id, date);
const rowsOf = async (c: Company, name: string, range: string) =>
  (await call(c.owner, "get", `/reports/${name}${range}`)).rows as any[];
const till = new Map<string, { who: Person; cashId: string }>();
async function soldThenReturned(
  c: Company,
  o: {
    variant?: string; customer?: string; qty: number;
    parts: { qty: number; restock: boolean }[]; paid?: (total: number) => object[]; price?: number;
  },
) {
  // Caja propia con fondo para reembolsar, sin depender de las pruebas de antes.
  if (!till.has(c.tenant)) {
    const who = await person(c.tenant, "Encargada", ["*"]);
    till.set(c.tenant, { who, cashId: await openCash(who, 1000) });
  }
  const { who, cashId } = till.get(c.tenant)!;
  const total = o.qty * (o.price ?? 100);
  const sale = await sell(c, who, cashId, (o.paid ?? ((x) => [cash(x)]))(total), o);
  for (const part of o.parts) {
    const r = await call(who, "post", "/returns", {
      saleId: sale.id,
      operationId: randomUUID(),
      cashSessionId: cashId,
      refundMethod: "cash",
      reason: "Devolución de prueba",
      items: [{ saleItemId: sale.items[0].id, ...part }],
    });
    await at("SaleReturn", r.id, "2026-11-10 16:00:00");
  }
  // Al final: con la venta ya vieja, la API rechaza la devolución por plazo.
  await at("Sale", sale.id, "2026-10-15 16:00:00");
  await t.q(`UPDATE "Payment" SET "createdAt"='2026-10-15 16:00:00' WHERE "saleId"=$1::uuid`, sale.id);
  return sale;
}

describe("D5 · ventas por categoría y forma de pago, por la fecha de la devolución", () => {
  it("la venta queda entera en su mes y la devolución baja el suyo, con su forma de reembolso", async () => {
    const category = await newCategory(A, "Categoría D5");
    const variant = await item(A, category, 40, 100);
    await soldThenReturned(a, {
      variant, qty: 10, parts: [{ qty: 3, restock: true }], paid: (x) => [card(x)],
    });
    const mine = async (range: string) =>
      (await rowsOf(a, "ventas-categoria-forma-pago", range))
        .filter((r) => r.Categoría === "Categoría D5")
        .map((r) => [r["Forma de pago"], r.Monto]);
    expect(await mine(OCT)).toEqual([["Tarjeta", 1000]]);
    expect(await mine(NOV)).toEqual([["Efectivo", -300]]);
    expect(await mine("?from=2026-10-01&to=2026-11-30")).toEqual([
      ["Tarjeta", 1000], ["Efectivo", -300],
    ]);
    // Empresa B: nada de A.
    expect(await rowsOf(b, "ventas-categoria-forma-pago", OCT)).toEqual([]);
    expect(await rowsOf(b, "ventas-categoria-forma-pago", NOV)).toEqual([]);
  });

  it("cuadra con «Formas de pago por categoría» del grupo Dinero en cada mes", async () => {
    for (const range of [OCT, NOV]) {
      const total = (await rowsOf(a, "ventas-categoria-forma-pago", range))
        .filter((r) => r.Categoría === "TODAS")
        .reduce((s, r) => s + r.Monto, 0);
      const money = (await rowsOf(a, "formas-pago-categoria", range))
        .reduce((s, r) => s + Number(r.Total), 0);
      expect(total).not.toBe(0);
      expect(total).toBeCloseTo(money, 2);
    }
  });

  it("inventario y margen bajo siguen por la fecha de la venta y lo dicen en el título", async () => {
    const { reports } = await call(a.owner, "get", "/reportes").then((r: any) => ({
      reports: Array.isArray(r) ? r : (r.reports ?? r.rows),
    }));
    for (const name of [
      "rotacion-producto", "dias-inventario", "agotados-con-ventas", "ventas-margen-bajo",
    ]) {
      expect(
        reports.find((r: any) => r.name === name || r.id === name).title ??
          reports.find((r: any) => r.name === name || r.id === name).name,
        name,
      ).toContain("por fecha de la venta");
      const guide = await call(a.owner, "get", `/reportes/${name}/guia`);
      expect(guide.comoSeLee, name).toContain("fecha de la venta original");
    }
  });
});

describe("D6 · frecuencia de compra con clientes que solo devolvieron", () => {
  it("sale con 0 compras y neto negativo; quien compró en otro mes conserva su compra", async () => {
    const customer = await newCustomer(A, "Clienta Solo Devuelve");
    await soldThenReturned(a, { customer, qty: 5, parts: [{ qty: 2, restock: true }] });
    const mine = async (c: Company, range: string) =>
      (await rowsOf(c, "frecuencia-de-compra", range)).filter(
        (r) => r.Cliente === "Clienta Solo Devuelve",
      );
    expect(await mine(a, OCT)).toMatchObject([
      { Compras: 1, "Ventas netas": 500, "Última compra": "2026-10-15" },
    ]);
    expect(await mine(a, NOV)).toMatchObject([
      {
        Compras: 0,
        "Ventas netas": -200,
        "Promedio de días entre compras": null,
        "Última compra": null,
      },
    ]);
    expect(await mine(a, "?from=2026-10-01&to=2026-11-30")).toMatchObject([
      { Compras: 1, "Ventas netas": 300 },
    ]);
    // Sin compras ni devoluciones no aparece; y B no ve nada de A.
    expect(await mine(a, "?from=2026-09-01&to=2026-09-30")).toEqual([]);
    expect(await mine(b, NOV)).toEqual([]);
  });
});

describe("C7 · la merma se queda en el costo de los reportes de margen", () => {
  it("dañado y repuesto en el mismo mes: costo, utilidad y margen escritos a mano", async () => {
    const category = await newCategory(A, "Categoría C7");
    const variant = await item(A, category, 6, 100);
    const sale = await soldThenReturned(a, {
      variant, qty: 10,
      parts: [{ qty: 4, restock: false }, { qty: 2, restock: true }],
    });
    // Todo en noviembre: aquí se mira la merma, no la fecha.
    await at("Sale", sale.id, "2026-11-05 16:00:00");
    const [row] = (await rowsOf(a, "margen-por-categoria", NOV)).filter(
      (r) => r.Categoría === "Categoría C7",
    );
    // Venta 1000 − 600 devueltos. Costo 10×6 − 2×6 repuestos = 48: los 4
    // dañados (24) siguen siendo costo.
    expect(row).toMatchObject({
      Unidades: 4, Venta: 400, Costo: 48, Utilidad: 352, "Margen %": 88,
    });
  });
});

describe("Baja y exportación de una empresa con fotos conservadas", () => {
  it("el plan de baja y la exportación incluyen el archivo", async () => {
    const cashId = await openCash(b.owner, 0).catch(async () =>
      (await t.q(`SELECT id FROM "CashSession" WHERE "userId"=$1 AND "closedAt" IS NULL`, b.owner.id))[0].id);
    const sale = await sell(b, b.owner, cashId, [transfer(100)]);
    const id = sale.payments[0].id;
    const key = "payment/" + randomUUID();
    const proofUrl = `object:v1:${key}:image/png:68`;
    await t.q(`UPDATE "Payment" SET "proofUrl"=$2 WHERE id=$1::uuid`, id, proofUrl);
    await call(b.owner, "post", `/sales/${sale.id}/payments/${id}/correct-method`, {
      method: "card", reason: "No fue transferencia",
    });
    expect(objectReferenceForRow("PaymentProofEvidence", { proofUrl })).toMatchObject({ key, bytes: 68 });
    await t.q(`UPDATE "Tenant" SET status='suspended', "suspendedAt"=now()-interval '40 days' WHERE id=$1::uuid`, B);
    const plan = await planTenantPurge(t.db, "d1-d6-b");
    expect(plan.liveObjects).toContain(key);
    const [{ c }] = await t.q(`SELECT count(*) AS c FROM "PaymentProofEvidence" WHERE "tenantId"=$1::uuid`, B);
    expect(n(c)).toBeGreaterThan(0);
    expect(plan.counts.PaymentProofEvidence).toBe(n(c));
  });
});

describe("H07 · corregir el medio y verificar a la vez", () => {
  it.each([
    ["verify", "abierta", false],
    ["verify", "cerrada", true],
    ["unverify", "cerrada", true],
  ])("%s con caja %s: sin interbloqueo y el pago cambia una sola vez", async (action, _, closed) => {
    const who = await cashier(a);
    const cashId = await openCash(who);
    const sale = await sell(a, who, cashId, [transfer(500)]);
    if (closed) await closeCash(who, cashId, {});
    const [p] = await payments(sale.id);
    if (action === "unverify") await call(a.owner, "post", `/payments/${p.id}/verify`, {});
    const deadlocks = async () =>
      n((await t.q(`SELECT deadlocks AS c FROM pg_stat_database WHERE datname=current_database()`))[0].c);
    const before = await deadlocks();
    const waiting = async (count: number) => {
      for (let i = 0; i < 250; i++) {
        const [row] = await t.q(`SELECT count(DISTINCT pid) AS c FROM pg_locks WHERE NOT granted`);
        if (n(row.c) >= count) return;
        await new Promise((r) => setTimeout(r, 20));
      }
      throw new Error("La escena no llegó a su punto.");
    };
    const send = (path: string, body: object) =>
      t.http.post("/api" + path).set("Authorization", a.owner.token).send(body).then((r: any) => r);
    // Otra transacción retiene el pago: la corrección espera ahí y verificar, detrás.
    let release!: () => void, held!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    const taken = new Promise<void>((r) => (held = r));
    const holder = t.db.$transaction(async (tx: any) => {
      await tx.$queryRawUnsafe(`SELECT id FROM "Payment" WHERE id='${p.id}'::uuid FOR UPDATE`);
      held();
      await gate;
    }, { timeout: 30_000 });
    let correct: any, verify: any;
    try {
      await taken;
      const correcting = send(`/sales/${sale.id}/payments/${p.id}/correct-method`, {
        method: "card",
        reason: "Era tarjeta, no transferencia",
      });
      await waiting(1);
      const verifying = send(`/payments/${p.id}/${action}`, { reason: "Revisión de la transferencia" });
      await waiting(2);
      release();
      [correct, verify] = await Promise.all([correcting, verifying]);
    } finally {
      release();
      await holder;
    }
    expect(correct.status).toBe(201);
    expect(verify.status).toBe(409);
    expect(verify.body.message).toMatch(/ya no es una transferencia/);
    // PostgreSQL publica el contador con algo de retraso.
    await new Promise((r) => setTimeout(r, 1500));
    expect(await deadlocks()).toBe(before);
    expect((await payments(sale.id)).map((x: any) => [x.method, x.status])).toEqual([["card", "ok"]]);
    expect(await audits(sale.id, "payment_method_corrected")).toHaveLength(1);
    if (closed) {
      const row = await session(cashId);
      expect([n(row.expectedCard), n(row.expectedTransfer)]).toEqual([500, 0]);
    }
  });
});

describe("Mover un pago de caja mientras se verifica, se rechaza o se devuelve", () => {
  it.each(["verify", "unverify", "reject"])("%s: responde 409 y nada cambia", async (action) => {
    // El plan limita las cajas abiertas; las de las pruebas anteriores ya no hacen falta.
    await t.q(`UPDATE "CashSession" SET "closedAt"=now() WHERE "tenantId"=$1::uuid AND "closedAt" IS NULL`, A);
    const [one, two] = [await cashier(a), await cashier(a)];
    const [from, to] = [await openCash(one), await openCash(two)];
    const sale = await sell(a, one, from, [transfer(500)]);
    const [p] = await payments(sale.id);
    if (action === "unverify") await call(a.owner, "post", `/payments/${p.id}/verify`, {});
    let release!: () => void, held!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    const taken = new Promise<void>((r) => (held = r));
    // Otra transacción mueve el pago; la acción ya leyó la caja vieja y espera.
    const moving = t.db.$transaction(async (tx: any) => {
      await tx.$queryRawUnsafe(`SELECT id FROM "CashSession" WHERE id='${from}'::uuid FOR UPDATE`);
      await tx.$executeRawUnsafe(`UPDATE "Payment" SET "cashSessionId"='${to}'::uuid WHERE id='${p.id}'::uuid`);
      held();
      await gate;
    }, { timeout: 30_000 });
    let r: any;
    try {
      await taken;
      const acting = t.http.post(`/api/payments/${p.id}/${action}`).set("Authorization", a.owner.token)
        .send({ reason: "Revisión de la transferencia" }).then((x: any) => x);
      for (let i = 0; ; i++) {
        const [row] = await t.q(`SELECT count(*) AS c FROM pg_locks WHERE NOT granted`);
        if (n(row.c) > 0) break;
        if (i > 250) throw new Error("La escena no llegó a su punto.");
        await new Promise((x) => setTimeout(x, 20));
      }
      release();
      r = await acting;
    } finally {
      release();
      await moving;
    }
    expect(r.status, JSON.stringify(r.body)).toBe(409);
    expect((await payments(sale.id))[0]).toMatchObject({
      status: action === "unverify" ? "ok" : "pending_verification", cashSessionId: to,
    });
  });
});

describe("Resolver un descuadre a la vez que se anota una anulación (D1)", () => {
  it("la resolución no borra el ajuste de tarjeta anulada", async () => {
    await t.q(`UPDATE "CashSession" SET "closedAt"=now() WHERE "tenantId"=$1::uuid AND "closedAt" IS NULL`, A);
    const who = await cashier(a);
    const cashId = await openCash(who);
    await closeCash(who, cashId, {});
    let release!: () => void, held!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    const taken = new Promise<void>((r) => (held = r));
    // Como la anulación: bloquea la caja y añade su ajuste al mismo JSON.
    const voiding = t.db.$transaction(async (tx: any) => {
      await tx.$executeRawUnsafe(
        `UPDATE "CashSession" SET "closeDetails"=COALESCE("closeDetails",'{}')::jsonb || '{"cardVoidedAfterClose":[{"amount":700}]}'::jsonb WHERE id='${cashId}'::uuid`);
      held();
      await gate;
    }, { timeout: 30_000 });
    let r: any;
    try {
      await taken;
      const resolving = t.http.post(`/api/cash-sessions/${cashId}/descuadre`).set("Authorization", a.owner.token)
        .send({ resolution: "Se revisó con la cajera" }).then((x: any) => x);
      for (let i = 0; ; i++) {
        const [row] = await t.q(`SELECT count(*) AS c FROM pg_locks WHERE NOT granted`);
        if (n(row.c) > 0) break;
        if (i > 250) throw new Error("La escena no llegó a su punto.");
        await new Promise((x) => setTimeout(x, 20));
      }
      release();
      r = await resolving;
    } finally {
      release();
      await voiding;
    }
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    const { closeDetails } = await session(cashId);
    expect(closeDetails.cardVoidedAfterClose).toEqual([{ amount: 700 }]);
    expect(closeDetails.differenceResolution.note).toBe("Se revisó con la cajera");
  });
});
