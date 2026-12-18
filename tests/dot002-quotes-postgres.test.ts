import { randomUUID } from "node:crypto";
import { setTimeout as pause } from "node:timers/promises";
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
const count = () => app.db.storeQuote.count({ where: { accountId } });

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
  app = await startTiendaApp("nexora_qa_dot002_quotes");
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

it.each([variantId, variantId.toUpperCase()])(
  "una variante solo ocupa una línea por cotización (%s)",
  async (id) => {
    const result = await post("", {
      ...quote,
      lines: [line, { variantId: id, quantity: 99 }],
    });
    expect(result.status).toBe(400);
    expect(await count()).toBe(0);
    expect(await app.db.storeQuoteLine.count()).toBe(0);
  },
);

it("no copia duplicados de una cotización anterior ni altera su historial", async () => {
  const saved = await post("", quote);
  expect(saved.status).toBe(201);
  const quoteId = saved.body.id;
  await app.db.storeQuoteLine.create({
    data: {
      ...line,
      quoteId,
      name: "Muestra sintética",
      unitPrice: 10,
      position: 1,
    },
  });
  const repeated = await post("/" + quoteId + "/repeat", {});
  expect(repeated.status).toBe(400);
  expect(await count()).toBe(1);
  expect(await app.db.storeQuoteLine.count({ where: { quoteId } })).toBe(2);
});

it("ocho solicitudes de guardar y repetir esperan el bloqueo de cuenta y solo una recibe el último cupo", async () => {
  await app.db.storeQuote.createMany({
    data: Array.from({ length: 18 }, (_, i) => ({
      accountId,
      area: quote.area,
      number: "QA-" + i,
      total: 10,
    })),
  });
  const saved = await post("", quote);
  expect(saved.status).toBe(201);
  const repeatPath = "/" + saved.body.id + "/repeat";
  let results!: Promise<number[]>;
  const waited = await app.db.$transaction(
    async (tx: typeof app.db) => {
      // Este bloqueo permite las claves foráneas y detiene el FOR UPDATE de la cuenta.
      // Comprobamos la espera real sobre nuestra transacción, sin depender de la velocidad de la API.
      await tx.$queryRaw`SELECT id FROM "StoreAccount" WHERE id=${accountId}::uuid FOR NO KEY UPDATE`;
      results = Promise.all(
        Array.from({ length: 8 }, async (_, i) => {
          const response =
            i % 2 ? await post(repeatPath, {}) : await post("", quote);
          return response.status;
        }),
      );
      const deadline = Date.now() + 3500;
      do {
        const [state] = await tx.$queryRaw`SELECT EXISTS(
        SELECT 1 FROM pg_locks
        WHERE locktype='transactionid' AND transactionid=pg_current_xact_id()::xid AND NOT granted
      ) AS waiting`;
        if (state.waiting) return true;
        await pause(20);
      } while (Date.now() < deadline);
      return false;
    },
    { timeout: 8000 },
  );
  const codes = await results;
  expect(waited).toBe(true);
  expect(codes.sort()).toEqual([201, 429, 429, 429, 429, 429, 429, 429]);
  expect(await count()).toBe(20);
});
