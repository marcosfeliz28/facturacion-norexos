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

  it("transferencia a efectivo o tarjeta: se retira el comprobante y queda en la bitácora", async () => {
    const s = await ownCash(a);
    const one = await sell(a, a.owner, s, [transfer(500)]);
    const two = await sell(a, a.owner, s, [transfer(500)]);
    const [u1, u2] = [
      await attachProof(one.payments[0].id),
      await attachProof(two.payments[0].id),
    ];
    await call(a.owner, "post", `/sales/${one.id}/payments/${one.payments[0].id}/correct-method`, {
      method: "cash", reason: "Pagó en efectivo",
    });
    await replace(a, two.id, [card(500)]);
    expect((await payments(one.id))[0].proofUrl).toBeNull();
    expect((await payments(two.id))[0].proofUrl).toBeNull();
    const [corrected] = await audits(one.id, "payment_method_corrected");
    expect(corrected.before.proofUrl).toBe(u1);
    const [replaced] = await audits(two.id, "sale_payments_replaced");
    expect(replaced.before.payments[0].proofUrl).toBe(u2);
    // El archivo no queda huérfano: entra en la cola de borrado de SU empresa.
    expect(await pendingDeletion(u1)).toEqual([{ tenant: A }]);
    expect(await pendingDeletion(u2)).toEqual([{ tenant: A }]);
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

  it("un pago que sobra se borra con su comprobante en la bitácora", async () => {
    const s = await ownCash(a);
    const sale = await sell(a, a.owner, s, [transfer(300), cash(700)]);
    const url = await attachProof(
      sale.payments.find((p: any) => p.method === "transfer").id,
    );
    await replace(a, sale.id, [cash(1000)]);
    expect(await payments(sale.id)).toHaveLength(1);
    const [entry] = await audits(sale.id, "sale_payments_replaced");
    expect(entry.before.payments.map((p: any) => p.proofUrl)).toContain(url);
    expect(await pendingDeletion(url)).toEqual([{ tenant: A }]);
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
