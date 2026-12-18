import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { startTiendaApp } from "./setup/tienda-pg-app";

let app: Awaited<ReturnType<typeof startTiendaApp>>;
const root = "/store-accounts";
const release = (id: string) => root + "/" + id + "/release-phone";
const quotePath = (number: string) => root + "/quotes/" + number;
const category = "Verificación externa de identidad";
const number = "WEB-261218-000014";

beforeAll(async () => {
  for (const [key, value] of Object.entries({
    STORE_ACCOUNTS_ENABLED: "true",
    STORE_QUOTES_ENABLED: "true",
    STORE_ACCOUNT_PRIVACY_ENABLED: "true",
    ACCOUNTS_LOGIN_MODE: "phone",
    LOYALTY_TENANT_ID: "main",
    LOYALTY_BRANCH_ID: "main",
    PUBLIC_CATALOG_BRANCH: "main",
    PUBLIC_CATALOG_ORIGINS: "https://qa.example.invalid",
    STORE_PUBLIC_URL: "https://qa.example.invalid",
  }))
    vi.stubEnv(key, value);
  app = await startTiendaApp("nexora_qa_dot002_staff");
}, 240_000);

afterAll(async () => {
  try {
    await app?.stop();
  } finally {
    vi.unstubAllEnvs();
  }
});

function account(
  phoneKey: string,
  email: string | null = null,
  tenantId = "main",
  branchId = "main",
) {
  return app.db.storeAccount.create({
    data: {
      name: "Perfil sintético",
      phone: phoneKey,
      phoneKey,
      email,
      emailVerifiedAt: email ? new Date() : null,
      passwordHash: randomUUID(),
      lastLoginAt: new Date(),
      tenantId,
      branchId,
    },
  });
}

async function quote(
  accountId: string,
  key: string,
  tenantId = "main",
  branchId = "main",
) {
  const scope = { tenantId, branchId };
  return app.db.storeQuote.create({
    data: {
      ...scope,
      accountId,
      number: key,
      area: "maquillaje",
      total: 12.5,
      consentText: "Texto de práctica",
      lines: {
        createMany: {
          data: [1, 0].map((position) => ({
            ...scope,
            position,
            variantId: randomUUID(),
            name: "Muestra",
            variantLabel: position === 0 ? "Azul" : "Rosa",
            quantity: 1,
            unitPrice: 6.25,
          })),
        },
      },
    },
  });
}

it("requiere una declaración de revisión externa antes de desvincular", async () => {
  const { id } = await account("8095550160");
  const r = await app.post(release(id), { reason: "Solicitud de cambio" });
  expect(r.status).toBe(400);
  expect(
    await app.db.storeAccount.count({ where: { id, phoneKey: { not: null } } }),
  ).toBe(1);
  expect(
    await app.db.auditLog.count({
      where: { entityId: id, action: "release_phone" },
    }),
  ).toBe(0);
});

it("minimiza el perfil sin correo, conserva el historial aislado y audita solo la categoría", async () => {
  const old = await account("8095550161");
  const saved = await quote(old.id, "WEB-261218-000015");
  const r = await app.post(release(old.id), {
    reason: category + " " + old.phoneKey,
  });
  expect(r.status).toBe(201);
  expect(r.body).toEqual({ id: old.id, released: true });
  const row = await app.db.storeAccount.findUniqueOrThrow({
    where: { id: old.id },
  });
  expect(row.name).toBe("Cuenta desvinculada");
  expect(row.passwordHash === old.passwordHash).toBe(false);
  expect(row.lastLoginAt).toBeNull();
  expect(row.phone).toBeNull();
  expect(row.phoneKey).toBeNull();
  expect(row.customerId).toBeNull();
  expect(
    await app.db.storeQuote.count({
      where: { accountId: old.id, id: saved.id },
    }),
  ).toBe(1);
  const event = await app.db.auditLog.findFirstOrThrow({
    where: { entityId: old.id, action: "release_phone" },
  });
  expect(event.after).toEqual({ reason: category });
  const fresh = await account("8095550161");
  expect(
    await app.db.storeQuote.count({ where: { accountId: fresh.id } }),
  ).toBe(0);
});

it("preserva el acceso por correo verificado y excluye datos de contacto del motivo", async () => {
  const old = await account("8095550162", "cuenta@example.invalid");
  const r = await app.post(release(old.id), {
    reason: category + " " + old.email,
  });
  expect(r.status).toBe(201);
  const event = await app.db.auditLog.findFirstOrThrow({
    where: { entityId: old.id, action: "release_phone" },
  });
  expect(event.after).toEqual({ reason: category });
  const row = await app.db.storeAccount.findUniqueOrThrow({
    where: { id: old.id },
  });
  expect(row.email).toBe(old.email);
  expect(row.emailVerifiedAt).toEqual(old.emailVerifiedAt);
  expect(row.passwordHash === old.passwordHash).toBe(true);
  expect(row.phoneKey).toBeNull();
});

it("consulta por número solo la ficha comercial guardada en su ámbito, sin datos de la cuenta", async () => {
  const current = await account("8095550163");
  await quote(current.id, number);
  const other = await account("8095550164", null, "main", "otra");
  await quote(other.id, "WEB-261218-000016", "main", "otra");
  const external = await account("8095550165", null, "otra");
  await quote(external.id, "WEB-261218-000017", "otra");
  const result = await app.get(quotePath(number));
  expect(result.status).toBe(200);
  expect(result.headers["cache-control"]).toBe("private, no-store");
  expect(result.body).toEqual({
    number,
    area: "maquillaje",
    total: 12.5,
    lines: ["Azul", "Rosa"].map((variantLabel) => ({
      name: "Muestra",
      variantLabel,
      quantity: 1,
      unitPrice: 6.25,
    })),
  });
  for (const value of [
    "WEB-261218-000016",
    "WEB-261218-000017",
    "WEB-261218-000018",
  ]) {
    expect((await app.get(quotePath(value))).status).toBe(404);
  }
  expect((await app.get(quotePath("WEB-123"))).status).toBe(400);
});

it("exige gerencia, terminal habilitada y ambas banderas para consultar por número", async () => {
  const path = quotePath("WEB-261218-000019");
  await quote((await account("8095550166")).id, "WEB-261218-000019");
  expect((await app.http.get("/api" + path)).status).toBe(401);
  const terminalId = (await app.db.terminal.findFirstOrThrow()).id;
  const owner = (await app.db.user.findFirstOrThrow()).id;
  const role = await app.db.role.create({
    data: { name: "Operación de práctica", permissions: ["sale:manage"] },
  });
  const employee = await app.db.user.create({
    data: {
      name: "Prueba",
      email: "persona@example.invalid",
      roleId: role.id,
      pinHash: randomUUID(),
      passwordHash: randomUUID(),
    },
  });
  for (const [userId, terminal] of [
    [employee.id, terminalId],
    [owner, null],
  ]) {
    const session = await app.db.authSession.create({
      data: { userId, terminalId: terminal },
    });
    expect(
      (
        await app.http
          .get("/api" + path)
          .set("Authorization", app.sign(userId, session.id))
      ).status,
    ).toBe(403);
  }
  for (const flag of ["STORE_ACCOUNTS_ENABLED", "STORE_QUOTES_ENABLED"]) {
    vi.stubEnv(flag, "false");
    try {
      expect((await app.get(path)).status).toBe(404);
    } finally {
      vi.stubEnv(flag, "true");
    }
  }
  expect((await app.get(path)).status).toBe(200);
});
