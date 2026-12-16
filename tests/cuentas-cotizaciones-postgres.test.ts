// Fases 2 a 4 de cuentas: cotizaciones y privacidad contra un PostgreSQL
// desechable. Todas las identidades y productos son ficticios.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { resetAccountLimits } from "../apps/api/src/store-accounts";
import {
  ACCOUNT_CONSENT_TEXT,
  ACCOUNT_CONSENT_VERSION,
} from "../apps/api/src/store-account-core";
import { startTiendaApp } from "./setup/tienda-pg-app";

const PASSWORD = "Clave-Segura-2026";
const ORIGIN = "https://tienda.example.test";
const VARIANT = "72000000-0000-4000-8000-000000000101";
const PRODUCT = "72000000-0000-4000-8000-000000000102";
let t: Awaited<ReturnType<typeof startTiendaApp>>;

const api = (
  method: "get" | "post" | "delete",
  path: string,
  token?: string,
) => {
  const request = (t.http as any)[method]("/api/public/accounts" + path);
  return token ? request.set("Authorization", "Bearer " + token) : request;
};
const register = (phone: string, consent = true) =>
  api("post", "/register").send({
    name: "Persona Ficticia",
    phone,
    password: PASSWORD,
    consent,
  });
const login = async (phone: string) => {
  resetAccountLimits();
  const response = await api("post", "/login").send({
    phone,
    password: PASSWORD,
  });
  expect(response.status, JSON.stringify(response.body)).toBe(200);
  return response;
};
const quote = (over: Record<string, unknown> = {}) => ({
  area: "maquillaje",
  total: 2500,
  lines: [
    {
      productId: PRODUCT,
      variantId: VARIANT,
      name: "Producto ficticio",
      variantLabel: "Variante ficticia",
      quantity: 2,
      unitPrice: 1250,
    },
  ],
  ...over,
});

beforeAll(async () => {
  process.env.PUBLIC_CATALOG_ORIGINS = ORIGIN;
  process.env.STORE_PUBLIC_URL = ORIGIN;
  process.env.STORE_ACCOUNTS_ENABLED = "true";
  process.env.ACCOUNTS_LOGIN_MODE = "phone";
  process.env.STORE_QUOTES_ENABLED = "true";
  process.env.STORE_ACCOUNT_PRIVACY_ENABLED = "true";
  t = await startTiendaApp("nexora_cuentas_cotizaciones");
}, 240_000);

afterAll(async () => {
  for (const key of [
    "STORE_ACCOUNTS_ENABLED",
    "ACCOUNTS_LOGIN_MODE",
    "STORE_QUOTES_ENABLED",
    "STORE_ACCOUNT_PRIVACY_ENABLED",
    "PUBLIC_CATALOG_ORIGINS",
    "STORE_PUBLIC_URL",
  ])
    delete process.env[key];
  await t?.stop();
});

beforeEach(() => resetAccountLimits());

describe("banderas, consentimiento y sesion", () => {
  it("no expone ni guarda cotizaciones con la bandera apagada", async () => {
    await register("8095550200");
    const session = await login("8095550200");
    delete process.env.STORE_QUOTES_ENABLED;
    expect(
      (await api("post", "/quotes", session.body.token).send(quote())).status,
    ).toBe(404);
    expect(
      Number((await t.q('SELECT count(*)::int n FROM "StoreQuote"'))[0].n),
    ).toBe(0);
    process.env.STORE_QUOTES_ENABLED = "true";
  });

  it("exige consentimiento versionado y limita la sesion a siete dias", async () => {
    expect((await register("8095550201", false)).status).toBe(400);
    expect((await register("8095550201")).status).toBe(202);
    const session = await login("8095550201");
    const days =
      (new Date(session.body.expiresAt).getTime() - Date.now()) / 86_400_000;
    expect(days).toBeGreaterThan(6.99);
    expect(days).toBeLessThanOrEqual(7.01);
    const [account] = await t.q(
      'SELECT "consentText", "consentVersion", "consentAt" FROM "StoreAccount" WHERE "phoneKey"=$1',
      "8095550201",
    );
    expect(account.consentText).toBe(ACCOUNT_CONSENT_TEXT);
    expect(account.consentVersion).toBe(ACCOUNT_CONSENT_VERSION);
    expect(account.consentAt).toBeTruthy();
  });
});

describe("cotizaciones guardadas", () => {
  it("no crea clientes, cotizaciones del POS, ventas, pagos ni movimientos de caja", async () => {
    const tables = [
      "Customer",
      "Quote",
      "Sale",
      "Payment",
      "CashSession",
      "CashMovement",
    ];
    const counts = async () =>
      Promise.all(
        tables.map(async (table) =>
          Number((await t.q(`SELECT count(*)::int n FROM "${table}"`))[0].n),
        ),
      );
    const before = await counts();
    await register("8295550207");
    const session = await login("8295550207");
    expect(
      (await api("post", "/quotes", session.body.token).send(quote())).status,
    ).toBe(201);
    expect(await counts()).toEqual(before);
  });

  it("asigna numero en servidor, valida el total y no guarda datos de pago", async () => {
    await register("8095550202");
    const session = await login("8095550202");
    const badTotal = await api("post", "/quotes", session.body.token).send(
      quote({ total: 2499 }),
    );
    expect(badTotal.status).toBe(400);
    const saved = await api("post", "/quotes", session.body.token).send(
      quote(),
    );
    expect(saved.status, JSON.stringify(saved.body)).toBe(201);
    expect(saved.body.number).toMatch(/^WEB-\d{6}-\d{6}$/);
    expect(saved.body.lines).toHaveLength(1);
    const columns = await t.q(
      "SELECT table_name, column_name FROM information_schema.columns WHERE table_name IN ('StoreQuote','StoreQuoteLine')",
    );
    expect(columns.map((x) => x.column_name)).not.toEqual(
      expect.arrayContaining(["payment", "card", "paymentData"]),
    );
  });

  it("impide acceso cruzado y repetir entre dos cuentas ficticias", async () => {
    await register("8095550203");
    const a = await login("8095550203");
    const saved = await api("post", "/quotes", a.body.token).send(quote());
    await register("8295550204");
    const b = await login("8295550204");
    expect(
      (await api("get", `/quotes/${saved.body.id}`, b.body.token)).status,
    ).toBe(404);
    expect(
      (
        await api("post", `/quotes/${saved.body.id}/repeat`, b.body.token).send(
          {},
        )
      ).status,
    ).toBe(404);
    const own = await api("get", "/quotes", b.body.token);
    expect(own.body.quotes).toEqual([]);
    const repeated = await api(
      "post",
      `/quotes/${saved.body.id}/repeat`,
      a.body.token,
    ).send({});
    expect(repeated.status).toBe(201);
    expect(repeated.body.number).not.toBe(saved.body.number);
  });

  it("ve y exporta solo sus datos, sin hash ni token", async () => {
    await register("8495550205");
    const session = await login("8495550205");
    await api("post", "/quotes", session.body.token).send(quote());
    const viewed = await api("get", "/data", session.body.token);
    expect(viewed.status).toBe(200);
    expect(viewed.body.quotes).toHaveLength(1);
    expect(viewed.body.retention).toEqual({
      proposedMonths: 12,
      legalReviewPending: true,
      automaticDeletionActive: false,
    });
    const serialized = JSON.stringify(viewed.body);
    expect(serialized).not.toContain("passwordHash");
    expect(serialized).not.toContain(session.body.token);
    const exported = await api("get", "/data/export", session.body.token);
    expect(exported.status).toBe(200);
    expect(exported.headers["content-disposition"]).toContain("attachment");
  });

  it("borra la cuenta y sus cotizaciones en cascada", async () => {
    await register("8095550206");
    const session = await login("8095550206");
    const saved = await api("post", "/quotes", session.body.token).send(
      quote(),
    );
    expect(
      (
        await api("delete", "/me", session.body.token).send({
          password: PASSWORD,
        })
      ).status,
    ).toBe(200);
    expect(
      await t.q('SELECT id FROM "StoreQuote" WHERE id=$1::uuid', saved.body.id),
    ).toHaveLength(0);
    expect(
      await t.q(
        'SELECT id FROM "StoreQuoteLine" WHERE "quoteId"=$1::uuid',
        saved.body.id,
      ),
    ).toHaveLength(0);
  });
});
