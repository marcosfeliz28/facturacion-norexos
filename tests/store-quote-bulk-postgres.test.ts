// PostgreSQL desechable. Solo contamos sentencias, nunca sus parámetros.
import { randomUUID } from "node:crypto";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { resetAccountLimits } from "../apps/api/src/store-accounts";
import { createQuote } from "../apps/api/src/store-quote-create";
import { startTiendaApp } from "./setup/tienda-pg-app";

const apiRequire = createRequire(
  resolve(import.meta.dirname, "../apps/api/package.json"),
);
const { PrismaClient } = apiRequire("@prisma/client");
const root = "/api/public/accounts";
const lines = Array.from({ length: 50 }, (_, i) => ({
  variantId: randomUUID(),
  quantity: i + 1,
}));
const quote = { area: "maquillaje" as const, lines, total: 1593.75 };
let app: Awaited<ReturnType<typeof startTiendaApp>>;
let auth: string;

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
  }))
    vi.stubEnv(name, value);
  app = await startTiendaApp("nexora_qa_store_quote_bulk");
  resetAccountLimits();
  const credentials = { phone: "8095550188", password: randomUUID() + "Aa9!" };
  const registration = await app.http
    .post(root + "/register")
    .send({ ...credentials, name: "Cuenta sintética", consent: true });
  expect(registration.status).toBe(202);
  const login = await app.http.post(root + "/login").send(credentials);
  expect(login.status).toBe(200);
  auth = "Bearer " + login.body.token;
  const category = await app.db.category.upsert({
    where: { name: "Maquillaje" },
    update: {},
    create: { name: "Maquillaje" },
  });
  await app.db.product.create({
    data: {
      sku: randomUUID(),
      name: "Muestra sintética",
      categoryId: category.id,
      branchId: "main",
      variants: {
        create: lines.map(({ variantId }) => ({
          id: variantId,
          sku: randomUUID(),
          barcode: randomUUID(),
          attributes: { color: "Azul" },
          price: 1.25,
          costAvg: 1,
          stock: 5000,
          branchId: "main",
        })),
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

it("guarda 50 líneas con un INSERT de líneas y una consulta para ambos cupos", async () => {
  const session = await app.db.storeAccountSession.findFirstOrThrow();
  const db = new PrismaClient({
    datasources: { db: { url: process.env.DATABASE_URL } },
    log: [{ emit: "event", level: "query" }],
  });
  let inserts = 0;
  let counts = 0;
  db.$on("query", ({ query }: { query: string }) => {
    if (/INSERT INTO (?:"public"\.)?"StoreQuoteLine"/i.test(query)) inserts++;
    if (/COUNT\s*\(/i.test(query) && query.includes('"StoreQuote"')) counts++;
  });
  try {
    const result = await createQuote(db, session, quote);
    if (result.needsConfirmation) throw new Error("Confirmación inesperada");
    expect(result.quote.lines).toHaveLength(50);
    expect(Number(result.quote.total)).toBe(quote.total);
    expect({ inserts, counts }).toEqual({ inserts: 1, counts: 1 });
  } finally {
    await db.$disconnect();
  }
});

it("conserva orden, cantidades y total al guardar, repetir, abrir, listar y exportar", async () => {
  const post = (path: string, body: object) =>
    app.http
      .post(root + path)
      .set("Authorization", auth)
      .send(body);
  const get = (path: string) =>
    app.http.get(root + path).set("Authorization", auth);
  expect(
    (
      await post("/quotes", {
        ...quote,
        lines: [...lines, { ...lines[0], variantId: randomUUID() }],
      })
    ).status,
  ).toBe(400);
  const saved = await post("/quotes", quote);
  expect(saved.status).toBe(201);
  expect(saved.body).toMatchObject(quote);
  const repeated = await post("/quotes/" + saved.body.id + "/repeat", {});
  expect(repeated.status).toBe(201);
  expect(repeated.body).toMatchObject(quote);
  const detail = await get("/quotes/" + repeated.body.id);
  expect(detail.status).toBe(200);
  expect(detail.body).toMatchObject(quote);
  for (const path of ["/quotes", "/data/export"]) {
    const response = await get(path);
    expect(response.status).toBe(200);
    for (const id of [saved.body.id, repeated.body.id]) {
      expect(
        response.body.quotes.find((row: { id: string }) => row.id === id),
      ).toMatchObject(quote);
    }
  }
});
