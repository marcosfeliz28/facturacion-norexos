import { randomUUID } from "node:crypto";
import type { Request } from "express";
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  expect,
  it,
  vi,
} from "vitest";
import { OutboxMailer, setMailerForTests } from "../apps/api/src/mailer";
import { phoneKey } from "../apps/api/src/store-account-core";
import {
  resetAccountLimits,
  StoreAccountsController,
} from "../apps/api/src/store-accounts";
import { startTiendaApp } from "./setup/tienda-pg-app";

let app: Awaited<ReturnType<typeof startTiendaApp>>;
const req = { ip: "127.0.0.1" } as Request;
const password = () => randomUUID() + "A9!";
const register = (data: object) =>
  app.http
    .post("/api/public/accounts/register")
    .send({ name: "Perfil sintético", consent: true, ...data });

beforeAll(async () => {
  for (const [key, value] of Object.entries({
    STORE_ACCOUNTS_ENABLED: "true",
    STORE_ACCOUNT_PRIVACY_ENABLED: "true",
    PUBLIC_CATALOG_ORIGINS: "https://qa.invalid",
    STORE_PUBLIC_URL: "https://qa.invalid",
    PUBLIC_CATALOG_BRANCH: "main",
    LOYALTY_BRANCH_ID: "main",
  }))
    vi.stubEnv(key, value);
  app = await startTiendaApp("nexora_qa_dot002_identity");
}, 240000);
beforeEach(() => {
  resetAccountLimits();
  setMailerForTests(new OutboxMailer());
  vi.stubEnv("ACCOUNTS_LOGIN_MODE", "phone");
});
afterEach(() => setMailerForTests(null));
afterAll(async () => {
  try {
    await app?.stop();
  } finally {
    vi.unstubAllEnvs();
    resetAccountLimits();
  }
});

it("acepta solo el formato nacional o el prefijo 1 y rechaza texto ajeno al número", () => {
  expect(phoneKey("+1 (809) 555-0151")).toBe("8095550151");
  expect(phoneKey("809-555-0151")).toBe("8095550151");
  for (const other of [
    "+44 8095550151",
    "28095550151",
    "abc8095550151",
    "+8095550151",
  ])
    expect(phoneKey(other)).toBeNull();
});

it("rechaza una clave basada en el número incluso con prefijo y separadores", async () => {
  const phone = "8095550152";
  for (const candidate of [
    phone,
    password() + phone,
    password() + "+1 (809) 555-0152",
  ]) {
    expect((await register({ phone, password: candidate })).status).toBe(400);
  }
  expect(await app.db.storeAccount.count({ where: { phoneKey: phone } })).toBe(
    0,
  );
});

it("exige el mismo consentimiento para correos nuevos y verificados", async () => {
  vi.stubEnv("ACCOUNTS_LOGIN_MODE", "email");
  const email = "consentimiento@example.invalid";
  await app.db.storeAccount.create({
    data: {
      name: "Perfil QA",
      email,
      emailVerifiedAt: new Date(),
      passwordHash: randomUUID(),
    },
  });
  const request = { password: password(), consent: false };
  const first = await register({ ...request, email: "nuevo@example.invalid" });
  const second = await register({ ...request, email });
  expect(first.status).toBe(400);
  expect(second.status).toBe(first.status);
  expect(second.body.message).toBe(first.body.message);
});

it.each(["alta", "actualización"])(
  "resuelve el conflicto de llave de teléfono en %s por correo",
  async (phase) => {
    vi.stubEnv("ACCOUNTS_LOGIN_MODE", "email");
    const phone = phase === "alta" ? "8095550153" : "8095550154";
    const email =
      phase === "alta" ? "alta@example.invalid" : "existente@example.invalid";
    const profile = { name: "Perfil QA", passwordHash: randomUUID() };
    const owner = await app.db.storeAccount.create({
      data: { ...profile, phone, phoneKey: phone },
    });
    if (phase !== "alta")
      await app.db.storeAccount.create({ data: { ...profile, email } });
    // La lectura previa no vio la otra alta. La restricción única es real.
    const db = app.db.$extends({
      query: {
        storeAccount: {
          async findFirst() {
            return null;
          },
        },
      },
    });
    const controller = new StoreAccountsController(db);
    const result = await controller.register(
      { email, phone, name: "Cuenta QA", password: password(), consent: true },
      req,
    );
    expect(result.ok).toBe(true);
    const updated = await app.db.storeAccount.findFirst({
      where: { email },
      select: { phoneKey: true, consentAt: true },
    });
    expect(updated).toEqual({ phoneKey: null, consentAt: expect.any(Date) });
    expect(
      await app.db.storeAccount.count({
        where: { id: owner.id, phoneKey: phone },
      }),
    ).toBe(1);
  },
);

it.each(["contador", "credencial"])(
  "un intento pendiente respeta el cambio concurrente de %s",
  async (field) => {
    const phone = field === "contador" ? "8095550155" : "8095550156";
    expect((await register({ phone, password: password() })).status).toBe(202);
    const where = { tenantId_phoneKey: { tenantId: "main", phoneKey: phone } };
    const snapshot = await app.db.storeAccount.findUniqueOrThrow({ where });
    const changed =
      field === "contador"
        ? { failedAttempts: 1 }
        : { passwordHash: randomUUID() };
    await app.db.storeAccount.update({ where, data: changed });
    const db = app.db.$extends({
      query: {
        storeAccount: {
          async findUnique() {
            return snapshot;
          },
        },
      },
    });
    const controller = new StoreAccountsController(db);
    await expect(
      controller.login({ phone, password: password() }, req),
    ).rejects.toMatchObject({ status: 401 });
    const row = await app.db.storeAccount.findUniqueOrThrow({
      where,
      select: { failedAttempts: true },
    });
    expect(row.failedAttempts).toBe(field === "contador" ? 2 : 0);
  },
);
