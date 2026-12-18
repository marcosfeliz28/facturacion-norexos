import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { resetAccountLimits } from "../apps/api/src/store-accounts";
import { startTiendaApp } from "./setup/tienda-pg-app";

const root = "/api/public/accounts";
let app: Awaited<ReturnType<typeof startTiendaApp>>;
let auth: string;
let accountId: string;
const quoteId = randomUUID();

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
  app = await startTiendaApp("nexora_qa_account_perf");
  resetAccountLimits();
  const credentials = { phone: "8095550189", password: randomUUID() + "Aa9!" };
  const registration = await app.http
    .post(root + "/register")
    .send({ ...credentials, name: "Cuenta sintética", consent: true });
  expect(registration.status).toBe(202);
  const login = await app.http.post(root + "/login").send(credentials);
  expect(login.status).toBe(200);
  auth = "Bearer " + login.body.token;

  const account = await app.db.storeAccount.findFirstOrThrow();
  accountId = account.id;
  await app.db.storeQuote.create({
    data: {
      id: quoteId,
      accountId,
      number: randomUUID(),
      area: "maquillaje",
      total: 0,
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

it.each(["/me", "/quotes", "/quotes/" + quoteId, "/data", "/data/export"])(
  "protege la respuesta personal de %s",
  async (path) => {
    const r = await app.http.get(root + path).set("Authorization", auth);
    expect(r.status).toBe(200);
    expect(r.headers["cache-control"]).toBe("private, no-store");
  },
);
it("evita almacenar respuestas sin sesión", async () => {
  const r = await app.http.get(root + "/me");
  expect(r.status).toBe(401);
  expect(r.headers["cache-control"]).toBe("private, no-store");
});
it("limita la búsqueda al ámbito del personal y usa una respuesta privada", async () => {
  for (const scope of [{ tenantId: "otro" }, { branchId: "otra" }]) {
    await app.db.storeAccount.create({
      data: {
        ...scope,
        name: "Perfil sintético",
        phoneKey: randomUUID() + "0189",
        passwordHash: randomUUID(),
      },
    });
  }
  const r = await app.get("/store-accounts?last4=0189");
  expect(r.status).toBe(200);
  expect(r.body.items).toEqual([
    { id: accountId, createdAt: expect.any(String), last4: "0189" },
  ]);
  expect(r.headers["cache-control"]).toBe("private, no-store");
  const idx = await app.db
    .$queryRaw`SELECT indexname FROM pg_indexes WHERE schemaname='public' AND indexname='StoreAccount_tenant_branch_last4_idx'`;
  expect(idx).toHaveLength(1);
});
it("rechaza guardar y repetir sin consentimiento y solo confirma lo persistido", async () => {
  const where = { id: accountId };
  await app.db.storeAccount.update({
    where,
    data: { consentText: null, consentAt: null, consentVersion: null },
  });
  const post = (path: string, body: object) =>
    app.http
      .post(root + path)
      .set("Authorization", auth)
      .send(body);
  expect((await post("/consent", { accepted: false })).status).toBe(400);
  const input = {
    area: "maquillaje",
    lines: [{ variantId: randomUUID(), quantity: 1 }],
  };
  expect((await post("/quotes", input)).status).toBe(403);
  expect((await post("/quotes/" + quoteId + "/repeat", {})).status).toBe(403);
  expect(await app.db.storeQuote.count({ where: { accountId } })).toBe(1);
  const r = await post("/consent", { accepted: true });
  expect(r.status).toBe(200);
  const saved = await app.db.storeAccount.findUniqueOrThrow({ where });
  expect(saved.consentAt).toBeInstanceOf(Date);
  expect(r.body).toEqual({
    ok: true,
    consentAt: saved.consentAt.toISOString(),
    consentVersion: saved.consentVersion,
    consentText: saved.consentText,
  });
});
