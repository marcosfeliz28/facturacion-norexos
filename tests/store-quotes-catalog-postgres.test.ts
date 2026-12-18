// Solo productos y cuentas ficticios en una base desechable del arnés de tienda.
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, beforeEach, expect, it, vi } from "vitest";
import { resetAccountLimits } from "../apps/api/src/store-accounts";
import { startTiendaApp } from "./setup/tienda-pg-app";

let t: Awaited<ReturnType<typeof startTiendaApp>>;
let auth: string;
let accountId: string;
const root = "/api/public/accounts";
const productId = randomUUID();
const variantId = randomUUID();
const unavailable = randomUUID();
const inactive = randomUUID();
const foreign = randomUUID();
const area = "maquillaje";
const line = {
  productId,
  variantId,
  name: "Muestra sintética",
  variantLabel: "Azul",
  quantity: 2,
  unitPrice: 13.25,
};
const quote = { area, lines: [line], total: 26.5 };
const post = (path: string, body: unknown) =>
  t.http
    .post(root + path)
    .set("Authorization", auth)
    .send(body ?? {});
const save = () => post("/quotes", quote);
const repeat = (id: string, body = {}) =>
  post("/quotes/" + id + "/repeat", body);
const count = () => t.db.storeQuote.count({ where: { accountId } });

beforeAll(async () => {
  const origin = "https://tienda.example.test";
  for (const [name, value] of Object.entries({
    PUBLIC_CATALOG_ORIGINS: origin,
    STORE_PUBLIC_URL: origin,
    STORE_ACCOUNTS_ENABLED: "true",
    ACCOUNTS_LOGIN_MODE: "phone",
    STORE_QUOTES_ENABLED: "true",
    STORE_ACCOUNT_PRIVACY_ENABLED: "true",
    PUBLIC_CATALOG_BRANCH: "main",
  }))
    vi.stubEnv(name, value);
  t = await startTiendaApp("nexora_qa_store_quotes_catalog");
  resetAccountLimits();
  const credentials = { phone: "8095550142", password: randomUUID() };
  const registration = await t.http
    .post(root + "/register")
    .send({ ...credentials, name: "Cuenta sintética", consent: true });
  expect(registration.status).toBe(202);
  const login = await t.http.post(root + "/login").send(credentials);
  expect(login.status).toBe(200);
  auth = "Bearer " + login.body.token;
  accountId = (
    await t.db.storeAccount.findFirstOrThrow({
      where: { phoneKey: credentials.phone },
    })
  ).id;
  const cat = await t.db.category.upsert({
    where: { name: "Maquillaje" },
    update: {},
    create: { name: "Maquillaje" },
  });
  const variant = (id: string, branchId = "main") => ({
    id,
    sku: randomUUID(),
    barcode: randomUUID(),
    attributes: { color: "Azul" },
    price: line.unitPrice,
    costAvg: 2,
    stock: 12,
    branchId,
  });
  await t.db.product.create({
    data: {
      id: productId,
      sku: randomUUID(),
      name: line.name,
      categoryId: cat.id,
      branchId: "main",
      variants: {
        create: [
          variant(variantId),
          { ...variant(unavailable), stock: 0 },
          { ...variant(inactive), active: false },
        ],
      },
    },
  });
  await t.db.product.create({
    data: {
      sku: randomUUID(),
      name: "Otro catálogo",
      categoryId: cat.id,
      branchId: "otra",
      variants: { create: [variant(foreign, "otra")] },
    },
  });
}, 240_000);

afterAll(async () => {
  try {
    await t?.stop();
  } finally {
    vi.unstubAllEnvs();
  }
});
beforeEach(async () => {
  resetAccountLimits();
  await t.db.storeQuote.deleteMany({ where: { accountId } });
});

async function history(n: number, ageHours: number) {
  const createdAt = new Date(Date.now() - ageHours * 3600000);
  await t.db.storeQuote.createMany({
    data: Array.from({ length: n }, (_, i) => ({
      accountId,
      area,
      createdAt,
      number: "QA-" + i,
      total: quote.total,
    })),
  });
}
async function pos() {
  const db = t.db;
  return Promise.all([
    db.customer.count(),
    db.quote.count(),
    db.sale.count(),
    db.payment.count(),
    db.cashSession.count(),
    db.cashMovement.count(),
    db.purchaseOrder.count(),
    db.inventoryMovement.count(),
    db.product.count(),
    db.variant.findMany({
      orderBy: { id: "asc" },
      select: { id: true, price: true, stock: true, wholesalePrice: true },
    }),
    db.variantStock.findMany({
      orderBy: [{ variantId: "asc" }, { warehouseId: "asc" }],
    }),
    db.lot.findMany({ orderBy: { id: "asc" } }),
  ]);
}

it("guarda los valores publicados aunque el navegador indique otros, sin modificar el POS", async () => {
  const before = await pos();
  const result = await post("/quotes", {
    ...quote,
    lines: [
      {
        ...line,
        unitPrice: 1,
        name: "Entrada desactualizada",
        variantLabel: "Otro",
      },
    ],
  });
  expect(result.status).toBe(201);
  expect(result.body).toMatchObject(quote);
  const saved = await t.db.storeQuoteLine.findFirstOrThrow({
    where: { quoteId: result.body.id },
  });
  expect([saved.name, saved.variantLabel, Number(saved.unitPrice)]).toEqual([
    line.name,
    line.variantLabel,
    line.unitPrice,
  ]);
  expect((await repeat(result.body.id)).status).toBe(201);
  expect(await pos()).toEqual(before);
});

it.each([
  ["inexistente", randomUUID(), area],
  ["de otra sucursal", foreign, area],
  ["inactiva", inactive, area],
  ["agotada", unavailable, area],
  ["de otra área", variantId, "suplementos"],
])(
  "rechaza la variante %s sin crear cotizaciones",
  async (_, id, requestedArea) => {
    const res = await post("/quotes", {
      ...quote,
      area: requestedArea,
      lines: [{ ...line, variantId: id }],
    });
    expect(res.status).toBe(400);
    expect(await count()).toBe(0);
  },
);

it("cuenta 24 h móviles y bloquea la creación 21", async () => {
  await history(20, 25);
  await t.db.storeQuote.updateMany({
    where: { accountId, number: { not: "QA-0" } },
    data: { createdAt: new Date(Date.now() - 3600000) },
  });
  expect((await save()).status).toBe(201);
  expect((await save()).status).toBe(429);
  expect(await count()).toBe(21);
});
it("no rebasa 200 guardadas y al eliminar una recupera solo un cupo", async () => {
  await history(200, 26);
  expect((await save()).status).toBe(429);
  expect(await count()).toBe(200);
  await t.db.storeQuote.deleteMany({ where: { accountId, number: "QA-0" } });
  expect((await save()).status).toBe(201);
  expect(await count()).toBe(200);
});

it("guardar y repetir simultáneamente no pueden consumir dos veces el último cupo", async () => {
  await history(18, 1);
  const saved = await save();
  expect(saved.status).toBe(201);
  const pair = await Promise.all([save(), repeat(saved.body.id)]);
  expect(pair.map((r) => r.status).sort()).toEqual([201, 429]);
  expect(await count()).toBe(20);
});

it("el límite propio por IP suma guardar y repetir antes de validar el contenido", async () => {
  const saved = await save();
  expect(saved.status).toBe(201);
  for (let i = 0; i < 39; i++)
    expect((await post("/quotes", {})).status).toBe(400);
  expect((await repeat(saved.body.id)).status).toBe(429);
  expect((await save()).status).toBe(429);
  expect(await count()).toBe(1);
});

it("pide confirmación para omitir una variante ausente y actualizar el precio, sin tocar el POS", async () => {
  const missing = randomUUID();
  const previous = await t.db.storeQuote.create({
    data: {
      accountId,
      number: "QA-HIST",
      area,
      total: 30,
      lines: {
        create: [
          { ...line, name: "Nombre anterior", unitPrice: 10 },
          {
            ...line,
            variantId: missing,
            name: "Fuera de catálogo",
            unitPrice: 5,
          },
        ],
      },
    },
  });
  const before = await pos();
  const preview = await repeat(previous.id);
  expect(preview.status).toBe(200);
  expect(preview.body).toMatchObject({
    ...quote,
    needsConfirmation: true,
    changes: [{ variantId, before: 10, after: line.unitPrice }],
    omitted: [{ variantId: missing }],
  });
  expect(await count()).toBe(1);
  const approved = await repeat(previous.id, {
    confirmation: preview.body.confirmation,
  });
  expect(approved.status).toBe(201);
  expect(approved.body).toMatchObject(quote);
  expect(await count()).toBe(2);
  expect(await pos()).toEqual(before);
});
