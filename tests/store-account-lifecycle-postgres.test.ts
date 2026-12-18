import { randomUUID } from "node:crypto";
import { beforeAll, afterAll, beforeEach, it, expect, vi } from "vitest";
import { startTiendaApp } from "./setup/tienda-pg-app";
import { resetAccountLimits } from "../apps/api/src/store-accounts";

let app: Awaited<ReturnType<typeof startTiendaApp>>;
let owner: string;
const accounts = "/public/accounts";
const staff = "/store-accounts";
const reason = "Revisión manual en entorno de práctica";
const phone = "8095550142"; // Rango reservado 555-0100 a 555-0199.
const release = (id: string) => staff + "/" + id + "/release-phone";
const pending = "/api" + accounts;
const search = staff + "?last4=" + phone.slice(-4);
const retained = "STORE_QUOTES_RETENTION_ENABLED";
const months = "STORE_QUOTES_RETENTION_MONTHS";
beforeAll(async () => {
  for (const [key, value] of Object.entries({
    LOYALTY_TENANT_ID: "main",
    LOYALTY_BRANCH_ID: "main",
    PUBLIC_CATALOG_ORIGINS: "https://qa.example.invalid",
    STORE_PUBLIC_URL: "https://qa.example.invalid",
    STORE_ACCOUNTS_ENABLED: "true",
    ACCOUNTS_LOGIN_MODE: "phone",
    STORE_QUOTES_ENABLED: "true",
    STORE_ACCOUNT_PRIVACY_ENABLED: "true",
  }))
    vi.stubEnv(key, value);
  vi.stubEnv(retained, undefined);
  vi.stubEnv(months, undefined);
  app = await startTiendaApp("nexora_store_lifecycle");
  owner = (await app.db.user.findFirstOrThrow()).id;
});
beforeEach(() => {
  resetAccountLimits();
  process.env.STORE_ACCOUNTS_ENABLED = "true";
  delete process.env[retained];
  delete process.env[months];
});
afterAll(async () => {
  await app?.stop();
  vi.unstubAllEnvs();
});

async function account(key: string, tenantId = "main", branchId = "main") {
  const entry = await app.db.storeAccount.create({
    data: {
      name: "Perfil sintético",
      phone: key,
      phoneKey: key,
      passwordHash: randomUUID(),
      tenantId,
      branchId,
    },
  });
  return entry.id as string;
}
async function quote(
  accountId: string,
  createdAt: Date,
  tenantId = "main",
  branchId = "main",
) {
  const result = await app.db.storeQuote.create({
    data: {
      tenantId,
      branchId,
      accountId,
      createdAt,
      area: "maquillaje",
      number: "QA-" + randomUUID(),
      total: 11,
      lines: {
        create: [
          {
            tenantId,
            branchId,
            name: "Muestra",
            quantity: 1,
            variantId: randomUUID(),
            unitPrice: 11,
          },
        ],
      },
    },
  });
  return result.id as string;
}
const register = (password: string) =>
  app.http
    .post(pending + "/register")
    .send({ name: "Perfil de prueba", phone, password, consent: true });
const login = (password: string) =>
  app.http.post(pending + "/login").send({ phone, password });
const getAs = (path: string, session: string) =>
  app.http.get(pending + path).set("Authorization", "Bearer " + session);

it("sin la bandera no expone las herramientas de personal ni cambia la cuenta", async () => {
  const id = await account("8095550131");
  const path = staff + "?last4=0131";
  delete process.env.STORE_ACCOUNTS_ENABLED;
  expect((await app.get(path)).status).toBe(404);
  expect((await app.post(release(id), { reason })).status).toBe(404);
  expect((await app.http.get(pending + "/me")).status).toBe(404);
  process.env.STORE_ACCOUNTS_ENABLED = "true";
  const response = await app.get(path);
  expect(response.status).toBe(200);
  expect(response.body.items.map((i: { id: string }) => i.id)).toEqual([id]);
});

it("exige sesión del personal, permiso superior y equipo registrado para buscar y liberar", async () => {
  const id = await account("8095550132");
  const path = staff + "?last4=0132";
  const terminalId = (await app.db.terminal.findFirstOrThrow()).id;
  const role = await app.db.role.create({
    data: { name: "Personal de prueba", permissions: ["sale:manage"] },
  });
  const worker = await app.db.user.create({
    data: {
      name: "Personal de prueba",
      email: "pruebas@example.invalid",
      roleId: role.id,
      passwordHash: randomUUID(),
      pinHash: randomUUID(),
    },
  });
  for (const [userId, terminal] of [
    [worker.id, terminalId],
    [owner, null],
  ]) {
    const session = await app.db.authSession.create({
      data: { userId, terminalId: terminal },
    });
    const auth = app.sign(userId, session.id);
    expect(
      (await app.http.get("/api" + path).set("Authorization", auth)).status,
    ).toBe(403);
    expect(
      (
        await app.http
          .post("/api" + release(id))
          .set("Authorization", auth)
          .send({ reason })
      ).status,
    ).toBe(403);
  }
  expect(
    (await app.http.post("/api" + release(id)).send({ reason })).status,
  ).toBe(401);
  expect((await app.http.get("/api" + path)).status).toBe(401);
  expect(
    await app.db.storeAccount.count({ where: { id, phoneKey: { not: null } } }),
  ).toBe(1);
  expect(
    await app.db.auditLog.count({
      where: { entityId: id, action: "release_phone" },
    }),
  ).toBe(0);
});

it("busca por cuatro dígitos sin exponer datos privados ni otras sucursales o empresas", async () => {
  const id = await account("8095550133");
  const outside = await account("8295550133", "main", "otra");
  const foreign = await account("8495550133", "otra");
  expect((await app.get(staff + "?last4=133")).status).toBe(400);
  const result = await app.get(staff + "?last4=0133");
  expect(result.status).toBe(200);
  expect(result.body).toEqual({
    items: [{ id, createdAt: expect.any(String), last4: "0133" }],
  });
  for (const target of [outside, foreign]) {
    expect((await app.post(release(target), { reason })).status).toBe(404);
    expect(
      await app.db.storeAccount.count({
        where: { id: target, phoneKey: { not: null } },
      }),
    ).toBe(1);
  }
});

it("rechaza motivos con menos de diez letras y conserva el vínculo", async () => {
  const id = await account("8095550134");
  for (const invalid of ["corto", "abc 123456789 ------"]) {
    expect((await app.post(release(id), { reason: invalid })).status).toBe(400);
  }
  expect(
    await app.db.storeAccount.count({ where: { id, phoneKey: { not: null } } }),
  ).toBe(1);
  expect(
    await app.db.auditLog.count({
      where: { entityId: id, action: "release_phone" },
    }),
  ).toBe(0);
});

it("libera y audita sin número, revoca todas las sesiones y no transfiere el historial al nuevo registro", async () => {
  const oldSecret = randomUUID(),
    newSecret = randomUUID();
  expect((await register(oldSecret)).status).toBe(202);
  const first = await login(oldSecret);
  const second = await login(oldSecret);
  expect([first.status, second.status]).toEqual([200, 200]);
  const initial = await app.get(search);
  expect(initial.status).toBe(200);
  const id = initial.body.items[0].id;
  const quoteId = await quote(id, new Date());
  expect(
    await app.db.storeAccountSession.count({ where: { accountId: id } }),
  ).toBe(2);
  const response = await app.post(release(id), {
    reason: reason + " " + phone,
  });
  expect(response.status).toBe(201);
  expect(response.body).toEqual({ id, released: true });
  const after = await app.db.storeAccount.findUniqueOrThrow({
    where: { id },
    select: { phone: true, phoneKey: true },
  });
  expect(after).toEqual({ phone: null, phoneKey: null });
  expect(
    await app.db.storeAccountSession.count({ where: { accountId: id } }),
  ).toBe(0);
  for (const session of [first, second])
    expect((await getAs("/me", session.body.token)).status).toBe(401);
  const evidence = await app.db.auditLog.findMany({
    where: { action: "release_phone", entityId: id },
  });
  expect(evidence).toHaveLength(1);
  expect(evidence[0].userId).toBe(owner);
  expect(JSON.stringify(evidence).includes(reason)).toBe(true);
  expect(JSON.stringify(evidence).includes(phone)).toBe(false);
  expect((await login(oldSecret)).status).toBe(401);
  expect((await register(newSecret)).status).toBe(202);
  const fresh = await login(newSecret);
  expect(fresh.status).toBe(200);
  expect((await login(oldSecret)).status).toBe(401);
  const list = await getAs("/quotes", fresh.body.token);
  expect(list.status).toBe(200);
  expect(list.body.quotes).toEqual([]);
  expect((await getAs("/quotes/" + quoteId, fresh.body.token)).status).toBe(
    404,
  );
  expect(
    await app.db.storeQuote.count({ where: { id: quoteId, accountId: id } }),
  ).toBe(1);
  expect(await app.db.storeQuoteLine.count({ where: { quoteId } })).toBe(1);
});

it("retención apagada por defecto, corte estricto a doce meses, cascada, aislamiento y bitácora sin datos personales", async () => {
  const now = new Date("2026-03-15T10:00:00.000Z");
  const cutoff = new Date("2025-03-15T10:00:00.000Z");
  const old = new Date(cutoff.getTime() - 1);
  const key = "8095550135";
  const id = await account(key);
  const expired = await quote(id, old);
  // Una ejecución necesita más de un lote y no debe duplicar la bitácora.
  await app.db.storeQuote.createMany({
    data: Array.from({ length: 100 }, () => ({
      accountId: id,
      createdAt: old,
      area: "maquillaje",
      number: "QA-" + randomUUID(),
      total: 11,
    })),
  });
  const keep = [
    await quote(id, cutoff),
    await quote(id, now),
    await quote(await account("8095550136", "otra"), old, "otra"),
    await quote(
      await account("8095550137", "main", "otra"),
      old,
      "main",
      "otra",
    ),
  ];
  const filter = { where: { action: "store_quote_retention" } };
  const path = "../apps/api/src/store-quote-retention.ts";
  const { runQuoteRetention } = await import(path);
  expect(await runQuoteRetention(app.db, now)).toBe(0);
  expect(await app.db.storeQuote.count({ where: { id: expired } })).toBe(1);
  expect(await app.db.auditLog.count(filter)).toBe(0);
  process.env[retained] = "true";
  process.env[months] = "0";
  expect(await runQuoteRetention(app.db, now)).toBe(0);
  delete process.env[months];
  expect(await runQuoteRetention(app.db, now)).toBe(101);
  expect(await app.db.storeQuote.count({ where: { id: expired } })).toBe(0);
  expect(
    await app.db.storeQuoteLine.count({ where: { quoteId: expired } }),
  ).toBe(0);
  expect(await app.db.storeQuote.count({ where: { id: { in: keep } } })).toBe(
    keep.length,
  );
  expect(await app.db.storeAccount.count({ where: { id } })).toBe(1);
  const logs = await app.db.auditLog.findMany(filter);
  expect(
    logs
      .map((log: { after: { deleted: number } }) => log.after.deleted)
      .sort((a: number, b: number) => a - b),
  ).toEqual([1, 100]);
  for (const value of [key, id, expired, "Perfil sintético"])
    expect(JSON.stringify(logs).includes(value)).toBe(false);
  expect(await runQuoteRetention(app.db, now)).toBe(0);
  process.env[months] = "6";
  expect(await runQuoteRetention(app.db, now)).toBe(1);
  expect(await app.db.storeQuote.count({ where: { id: keep[0] } })).toBe(0);
  expect(await app.db.storeQuote.count({ where: { id: keep[1] } })).toBe(1);
});
