import { randomUUID } from "node:crypto";
import { StoreQuoteRetentionWorker } from "../apps/api/src/store-quote-retention";
import { afterAll, beforeAll, beforeEach, expect, it, vi } from "vitest";
import { resetAccountLimits } from "../apps/api/src/store-accounts";
import { startTiendaApp } from "./setup/tienda-pg-app";

let app: Awaited<ReturnType<typeof startTiendaApp>>;
let auth: string;
let accountId: string;
const root = "/api/public/accounts";
const variantId = "abcdef01-0000-4000-8000-000000000101";
const line = { variantId, quantity: 1 };
const quote = { area: "maquillaje", lines: [line] };
const post = (path: string, body: object) =>
  app.http
    .post(root + "/quotes" + path)
    .set("Authorization", auth)
    .send(body);

beforeAll(async () => {
  const origin = "https://tienda.example.test";
  for (const [name, value] of Object.entries({
    PUBLIC_CATALOG_ORIGINS: origin,
    STORE_PUBLIC_URL: origin,
    STORE_ACCOUNTS_ENABLED: "true",
    STORE_QUOTES_ENABLED: "true",
    STORE_ACCOUNT_PRIVACY_ENABLED: "true",
    ACCOUNTS_LOGIN_MODE: "phone",
    PUBLIC_CATALOG_BRANCH: "main",
    LOYALTY_BRANCH_ID: "main",
  }))
    vi.stubEnv(name, value);
  app = await startTiendaApp("nexora_qa_dot002_scope");
  resetAccountLimits();
  const credentials = { phone: "8095550172", password: randomUUID() + "Qa8!" };
  const registration = await app.http
    .post(root + "/register")
    .send({ ...credentials, name: "Cuenta sintética", consent: true });
  expect(registration.status).toBe(202);
  const login = await app.http.post(root + "/login").send(credentials);
  expect(login.status).toBe(200);
  auth = "Bearer " + login.body.token;
  accountId = (await app.db.storeAccount.findFirstOrThrow()).id;
  const category = await app.db.category.create({
    data: { name: "Maquillaje" },
  });
  await app.db.product.create({
    data: {
      name: "Muestra sintética",
      categoryId: category.id,
      sku: randomUUID(),
      branchId: "main",
      variants: {
        create: {
          id: variantId,
          sku: randomUUID(),
          barcode: randomUUID(),
          attributes: { color: "Azul" },
          price: 10,
          costAvg: 2,
          stock: 200,
          branchId: "main",
        },
      },
    },
  });
}, 240_000);

afterAll(async () => {
  try {
    await app?.stop();
  } finally {
    vi.unstubAllEnvs();
  }
});
beforeEach(async () => {
  resetAccountLimits();
  await app.db.storeQuote.deleteMany({ where: { accountId } });
});

it("permite consultar las 200 cotizaciones de la cuenta en orden estable", async () => {
  await app.db.storeQuote.createMany({
    data: Array.from({ length: 200 }, (_, i) => ({
      accountId,
      number: "QA-" + i,
      area: quote.area,
      total: 1,
      createdAt: new Date(0),
    })),
  });
  const expected = await app.db.storeQuote.findMany({
    where: { accountId },
    select: { id: true },
    orderBy: { id: "asc" },
  });
  const r = await app.http.get(root + "/quotes").set("Authorization", auth);
  expect(r.status).toBe(200);
  expect(r.body.quotes).toHaveLength(200);
  expect(r.body.quotes.map((item: { id: string }) => item.id)).toEqual(
    expected.map((item: { id: string }) => item.id),
  );
});
it("al iniciar, si las sucursales difieren se detiene antes de programar la retención", () => {
  const worker = new StoreQuoteRetentionWorker(app.db);
  try {
    vi.stubEnv("LOYALTY_BRANCH_ID", "otra");
    expect(() => worker.onModuleInit()).toThrow(/sucursal/i);
  } finally {
    worker.onModuleDestroy();
    vi.stubEnv("LOYALTY_BRANCH_ID", "main");
  }
});
it("numera con la fecha del negocio en ambos lados de medianoche de RD", async () => {
  const day = new Date();
  day.setUTCHours(3, 59, 59, 999);
  const ymd = (t: number) =>
    new Date(t).toISOString().slice(2, 10).replace(/-/g, "");
  vi.useFakeTimers({ toFake: ["Date"] });
  try {
    vi.setSystemTime(day);
    const before = await post("", quote);
    expect(before.status).toBe(201);
    expect(before.body.number.split("-")[1]).toBe(
      ymd(day.getTime() - 4 * 3600_000),
    );
    vi.setSystemTime(day.getTime() + 1);
    const after = await post("", quote);
    expect(after.status).toBe(201);
    expect(after.body.number.split("-")[1]).toBe(ymd(day.getTime()));
  } finally {
    vi.useRealTimers();
  }
});
