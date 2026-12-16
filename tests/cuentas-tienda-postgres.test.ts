// Cuentas de la tienda en línea (pedido de Marcos, 30-nov-2026) contra
// PostgreSQL real: registro, verificación por enlace de un solo uso, vínculo con
// el cliente del POS, inicio de sesión con bloqueo, recuperación, supresión,
// privacidad (sin enumeración y sin datos en logs) y avance de fidelidad.
import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import { randomUUID } from "node:crypto";
import { createRequire } from "node:module";
import { join, resolve } from "node:path";
import { startTiendaApp } from "./setup/tienda-pg-app";
import { mailer, type MailMessage } from "../apps/api/src/mailer";
import { resetAccountLimits } from "../apps/api/src/store-accounts";
import { corsOptionsFor } from "../apps/api/src/cors-origin";
import { createAppModule } from "../apps/api/src/app";

const root = resolve(import.meta.dirname, "..");
const apiRequire = createRequire(join(root, "apps/api/package.json"));
const { hash } = apiRequire("bcryptjs") as {
  hash: (s: string, n: number) => Promise<string>;
};

const id = (n: number) =>
  `72000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const TERMINAL = "30000000-0000-4000-8000-000000000004";
const SELLER = id(10);
const PASSWORD = "Clave-Segura-2026";
const ORIGIN = "https://tienda.example.test";

let t: Awaited<ReturnType<typeof startTiendaApp>>;
let seq = 0;
let bearer = "";
let cashSession = "";
const logs: string[] = [];
const spies: { mockRestore: () => void }[] = [];

const api = (method: "get" | "post" | "delete", path: string) =>
  (t.http as any)[method]("/api/public/accounts" + path);
const outbox = () => (mailer() as any).take() as MailMessage[];
const tokenOf = (m: MailMessage) =>
  /#(?:verificar|recuperar)=(\S+)/.exec(m.text)![1];
const email = () => `persona${++seq}@example.test`;

async function register(over: Record<string, unknown> = {}) {
  const e = (over.email as string) ?? email();
  const r = await api("post", "/register").send({
    name: "Persona de Prueba",
    email: e,
    password: PASSWORD,
    ...over,
  });
  return { r, email: e };
}
async function verified(over: Record<string, unknown> = {}) {
  outbox();
  const { r, email: e } = await register(over);
  expect(r.status, JSON.stringify(r.body)).toBe(202);
  const mail = outbox().find((m) => m.kind === "verify")!;
  const v = await api("post", "/verify").send({ token: tokenOf(mail) });
  expect(v.status, JSON.stringify(v.body)).toBe(200);
  return e;
}
async function login(e: string, password = PASSWORD) {
  return api("post", "/login").send({ email: e, password });
}
async function session(e: string) {
  const r = await login(e);
  expect(r.status, JSON.stringify(r.body)).toBe(200);
  return "Bearer " + r.body.token;
}
const accountRow = async (e: string) =>
  (await t.q(`SELECT * FROM "StoreAccount" WHERE email=$1`, e))[0];
const post = (path: string, body: unknown, token = bearer) =>
  t.http
    .post("/api" + path)
    .set("Authorization", token)
    .send(body);

beforeAll(async () => {
  process.env.LOYALTY_ENABLED = "true";
  process.env.PUBLIC_CATALOG_ORIGINS = ORIGIN;
  process.env.STORE_PUBLIC_URL = ORIGIN;
  for (const m of ["log", "info", "warn", "error", "debug"] as const)
    spies.push(
      vi.spyOn(console, m).mockImplementation((...a: unknown[]) => {
        logs.push(a.map(String).join(" "));
      }),
    );
  t = await startTiendaApp("nexora_cuentas_tienda");
  const role = id(100);
  await t.q(
    `INSERT INTO "Role" (id,name,permissions,"updatedAt") VALUES ($1::uuid,'Caja',$2::text[],now())`,
    role,
    ["catalog:read", "sale:write", "cash:write", "customers:write"],
  );
  await t.q(
    `INSERT INTO "User" (id,name,email,"passwordHash","pinHash","roleId","branchId","updatedAt")
     VALUES ($1::uuid,'Cajera Cuentas','cajera-cta@example.invalid','test-only',$2,$3::uuid,'main',now())`,
    SELLER,
    await hash("111111", 4),
    role,
  );
  await t.q(
    `INSERT INTO "AuthSession" (id,"userId","terminalId") VALUES ($1::uuid,$2::uuid,$3::uuid)`,
    id(101),
    SELLER,
    TERMINAL,
  );
  bearer = t.sign(SELLER, id(101));
  await t.q(
    `INSERT INTO "Settings" (id,data,"updatedAt") VALUES ('main',$1::jsonb,now())`,
    JSON.stringify({
      name: "Negocio Cuentas",
      legalId: "",
      address: "Calle 1",
      phone: "8095550000",
      currency: "DOP",
      taxIncluded: true,
      sellerDiscountLimit: 10,
      cardFeePercent: 0,
      returnDays: 30,
      idleDays: 60,
      expiryDays: 60,
      lowMargin: 15,
      cashDifferenceLimit: 100,
      receiptWidth: "80",
      sessionTimeoutMinutes: 30,
    }),
  );
  await t.q(
    `INSERT INTO "Category" (id,name,"updatedAt") VALUES ($1::uuid,'Suplementos',now())`,
    id(800),
  );
  await t.q(
    `INSERT INTO "Product" (id,name,sku,"categoryId","taxRate","updatedAt") VALUES ($1::uuid,'Creatina 300 g','P-C',$2::uuid,18,now())`,
    id(850),
    id(800),
  );
  await t.q(
    `INSERT INTO "Variant" (id,"productId",sku,barcode,"costAvg",price,stock,"updatedAt") VALUES ($1::uuid,$2::uuid,'V-C','V-C',800,2000,100000,now())`,
    id(900),
    id(850),
  );
  cashSession = id(300);
  await t.q(
    `INSERT INTO "CashSession" (id,"userId","registerId","openingAmount") VALUES ($1::uuid,$2,$3,0)`,
    cashSession,
    SELLER,
    TERMINAL,
  );
}, 240_000);
afterAll(async () => {
  for (const s of spies) s.mockRestore();
  delete process.env.LOYALTY_ENABLED;
  delete process.env.PUBLIC_CATALOG_ORIGINS;
  delete process.env.STORE_PUBLIC_URL;
  await t?.stop();
});
beforeEach(() => {
  resetAccountLimits();
  outbox();
});

describe("interruptor apagado", () => {
  it("sin LOYALTY_ENABLED las rutas de cuentas no existen (404)", async () => {
    delete process.env.LOYALTY_ENABLED;
    try {
      const r = await api("post", "/register").send({
        name: "Persona",
        email: email(),
        password: PASSWORD,
      });
      expect(r.status).toBe(404);
      expect((await api("get", "/me")).status).toBe(404);
      expect((await api("post", "/login").send({})).status).toBe(404);
      expect(await t.q(`SELECT 1 FROM "StoreAccount"`)).toHaveLength(0);
    } finally {
      process.env.LOYALTY_ENABLED = "true";
    }
  });
});

describe("registro y verificación", () => {
  it("registra, manda un enlace de un solo uso y guarda solo huellas", async () => {
    const { r, email: e } = await register();
    expect(r.status, JSON.stringify(r.body)).toBe(202);
    const mails = outbox();
    expect(mails).toHaveLength(1);
    expect(mails[0].kind).toBe("verify");
    expect(mails[0].to).toBe(e);
    const token = tokenOf(mails[0]);
    // El enlace va en el fragmento (#), que no viaja al servidor ni a sus logs.
    expect(mails[0].text).toContain(`${ORIGIN}/mi-espacio#verificar=${token}`);
    const row = await accountRow(e);
    expect(row.passwordHash).toMatch(/^\$2[aby]\$12\$/);
    expect(row.passwordHash).not.toContain(PASSWORD);
    expect(row.emailVerifiedAt).toBeNull();
    expect(row.customerId).toBeNull();
    const tokens = await t.q(
      `SELECT * FROM "StoreAccountToken" WHERE "accountId"=$1::uuid`,
      row.id,
    );
    expect(tokens).toHaveLength(1);
    expect(tokens[0].tokenHash).toMatch(/^[0-9a-f]{64}$/);
    expect(tokens[0].tokenHash).not.toBe(token);
    // Nada de la persona en la bitácora.
    const audit = await t.q(
      `SELECT * FROM "AuditLog" WHERE "entityId"=$1`,
      row.id,
    );
    expect(JSON.stringify(audit)).not.toContain(e);
  });

  it("la contraseña débil o el correo mal escrito se rechazan", async () => {
    const attempts: Record<string, unknown>[] = [
      { password: "corta" },
      { password: "aaaaaaaaaaaa" },
      { password: "1234567890" },
      { password: "x".repeat(80) },
      { email: "no-es-correo" },
      { phone: "123" },
      { name: "x" },
    ];
    for (const over of attempts) {
      resetAccountLimits();
      expect((await register(over)).r.status, JSON.stringify(over)).toBe(400);
    }
    expect(outbox()).toHaveLength(0);
  });

  it("no revela si el correo ya existe: misma respuesta y mismo cupo", async () => {
    const e = await verified();
    const known = await register({ email: e });
    const unknown = await register();
    expect(known.r.status).toBe(unknown.r.status);
    expect(known.r.body).toEqual(unknown.r.body);
    // El correo ya registrado recibe un aviso, no un token.
    const mails = outbox();
    expect(mails.find((m) => m.to === e)?.kind).toBe("already_registered");
    expect(mails.find((m) => m.to === e)?.text).not.toMatch(
      /#(verificar|recuperar)=/,
    );
    // Recuperación: igual para un correo que existe y uno que no.
    const f1 = await api("post", "/forgot").send({ email: e });
    const f2 = await api("post", "/forgot").send({ email: email() });
    expect(f1.status).toBe(f2.status);
    expect(f1.body).toEqual(f2.body);
  });

  it("el token vale una vez; vencido o inventado no sirve", async () => {
    const { email: e } = await register();
    const mail = outbox()[0];
    const token = tokenOf(mail);
    expect((await api("post", "/verify").send({ token })).status).toBe(200);
    expect((await api("post", "/verify").send({ token })).status).toBe(400);
    expect(
      (await api("post", "/verify").send({ token: "a".repeat(43) })).status,
    ).toBe(400);
    // Vencido.
    const second = await register();
    const t2 = tokenOf(outbox()[0]);
    await t.q(
      `UPDATE "StoreAccountToken" SET "expiresAt" = now() - interval '1 minute'`,
    );
    expect((await api("post", "/verify").send({ token: t2 })).status).toBe(400);
    expect((await accountRow(second.email)).emailVerifiedAt).toBeNull();
    expect((await accountRow(e)).emailVerifiedAt).not.toBeNull();
  });

  it("quien registra primero un correo ajeno sin verificarlo no se queda con la cuenta", async () => {
    const e = email();
    await register({ email: e, password: "Clave-Del-Atacante-1" });
    outbox();
    await register({ email: e, password: "Clave-De-La-Victima-2" });
    const mails = outbox().filter((m) => m.kind === "verify");
    expect(mails).toHaveLength(1);
    await api("post", "/verify").send({ token: tokenOf(mails[0]) });
    expect((await login(e, "Clave-Del-Atacante-1")).status).toBe(401);
    expect((await login(e, "Clave-De-La-Victima-2")).status).toBe(200);
  });

  it("al verificar crea el cliente del POS y lo vincula", async () => {
    const e = await verified({ phone: "809-555-0101" });
    const row = await accountRow(e);
    expect(row.emailVerifiedAt).not.toBeNull();
    const customer = (
      await t.q(`SELECT * FROM "Customer" WHERE id=$1::uuid`, row.customerId)
    )[0];
    expect(customer.name).toBe("Persona de Prueba");
    expect(customer.email).toBe(e);
  });

  it("vincula al cliente con el mismo correo (no crea otro)", async () => {
    const e = email();
    const cid = randomUUID();
    await t.q(
      `INSERT INTO "Customer" (id,name,email,"updatedAt") VALUES ($1::uuid,'Cliente del POS',$2,now())`,
      cid,
      e.toUpperCase(),
    );
    const before = (await t.q(`SELECT count(*)::int n FROM "Customer"`))[0].n;
    await verified({ email: e });
    expect((await accountRow(e)).customerId).toBe(cid);
    expect((await t.q(`SELECT count(*)::int n FROM "Customer"`))[0].n).toBe(
      before,
    );
  });

  // M6: el teléfono no se puede verificar; quien conozca el número de una
  // clienta podría quedarse con su historial y su beneficio. Solo vincula solo
  // el correo verificado; el teléfono se guarda y deja una marca para gerencia.
  it("el teléfono NO vincula solo: crea un cliente nuevo y deja la marca pendiente para gerencia", async () => {
    const pendientes = async (accountId: string) =>
      t.q(
        `SELECT "entityId", after FROM "AuditLog" WHERE action='store_account_phone_match_pending' AND "entityId"=$1`,
        accountId,
      );
    // Cliente solo con teléfono: ya no se toma, aunque sea la única coincidencia.
    const sin = randomUUID();
    await t.q(
      `INSERT INTO "Customer" (id,name,phone,"updatedAt") VALUES ($1::uuid,'Solo teléfono','(809) 555-0202',now())`,
      sin,
    );
    const a = await verified({ phone: "+1 809 555 0202" });
    const rowA = await accountRow(a);
    expect(rowA.customerId).not.toBe(sin);
    expect(rowA.phoneKey).toBe("8095550202"); // el teléfono sí se guarda
    const markA = await pendientes(rowA.id);
    expect(markA).toHaveLength(1);
    expect((markA[0].after as any).candidateCustomerId).toBe(sin);
    // El cliente del POS queda intacto y sin cuenta.
    expect(
      (
        await t.q(
          `SELECT count(*)::int n FROM "StoreAccount" WHERE "customerId"=$1::uuid`,
          sin,
        )
      )[0].n,
    ).toBe(0);
    // Cliente con teléfono y con OTRO correo: tampoco, y sin marca (no es candidato).
    const otro = randomUUID();
    await t.q(
      `INSERT INTO "Customer" (id,name,phone,email,"updatedAt") VALUES ($1::uuid,'Con otro correo','8095550303','otra@example.test',now())`,
      otro,
    );
    const b = await verified({ phone: "809-555-0303" });
    expect((await accountRow(b)).customerId).not.toBe(otro);
    expect(await pendientes((await accountRow(b)).id)).toHaveLength(0);
    // Dos clientes con el mismo teléfono: ambiguo, nada vincula ni se marca.
    const dos = [randomUUID(), randomUUID()];
    for (const c of dos)
      await t.q(
        `INSERT INTO "Customer" (id,name,phone,"updatedAt") VALUES ($1::uuid,'Repetido','8095550404',now())`,
        c,
      );
    const c = await verified({ phone: "809-555-0404" });
    expect(dos).not.toContain((await accountRow(c)).customerId);
    expect(await pendientes((await accountRow(c)).id)).toHaveLength(0);
    // Con el mismo correo verificado sí vincula, aunque el teléfono sea otro.
    const conCorreo = randomUUID();
    const e = email();
    await t.q(
      `INSERT INTO "Customer" (id,name,phone,email,"updatedAt") VALUES ($1::uuid,'Mismo correo','8095550505',$2,now())`,
      conCorreo,
      e,
    );
    await verified({ email: e, phone: "809-555-0999" });
    expect((await accountRow(e)).customerId).toBe(conCorreo);
    expect(await pendientes((await accountRow(e)).id)).toHaveLength(0);
  });

  it("la respuesta de verificar es igual haya o no coincidencia por teléfono (no permite enumerar teléfonos)", async () => {
    await t.q(
      `INSERT INTO "Customer" (id,name,phone,"updatedAt") VALUES ($1::uuid,'Con coincidencia','8095550606',now())`,
      randomUUID(),
    );
    const bodies: unknown[] = [];
    for (const phone of ["809-555-0606", "809-555-0707"]) {
      outbox();
      const { r } = await register({ phone });
      expect(r.status).toBe(202);
      const mail = outbox().find((m) => m.kind === "verify")!;
      const v = await api("post", "/verify").send({ token: tokenOf(mail) });
      expect(v.status).toBe(200);
      bodies.push(v.body);
    }
    expect(bodies[0]).toEqual(bodies[1]);
  });
});

describe("inicio de sesión", () => {
  it("correo o contraseña mal: mismo error exista o no la cuenta", async () => {
    const e = await verified();
    const wrong = await login(e, "otra-clave-larga-1");
    const unknown = await login(email());
    expect(wrong.status).toBe(401);
    expect(unknown.status).toBe(401);
    expect(wrong.body.message).toBe(unknown.body.message);
  });

  it("cuenta sin verificar no entra aunque la clave sea correcta", async () => {
    const { email: e } = await register();
    expect((await login(e)).status).toBe(403);
  });

  it("cuentas independientes permiten registro y acceso sin beneficio", async () => {
    delete process.env.LOYALTY_ENABLED;
    process.env.STORE_ACCOUNTS_ENABLED = "true";
    try {
      const email = await verified();
      const token = await session(email);
      const me = await api("get", "/me").set("Authorization", token);
      expect(me.status).toBe(200);
      expect(me.body).toMatchObject({ emailVerified: true, loyalty: null });
      expect(JSON.stringify(me.body)).not.toMatch(/customerId|passwordHash/);
    } finally {
      delete process.env.STORE_ACCOUNTS_ENABLED;
      process.env.LOYALTY_ENABLED = "true";
    }
  });
  it("entra, ve su avance y sale; la sesión no sirve en rutas de personal", async () => {
    const e = await verified();
    const token = await session(e);
    const me = await api("get", "/me").set("Authorization", token);
    expect(me.status, JSON.stringify(me.body)).toBe(200);
    expect(me.body).toMatchObject({
      emailVerified: true,
      loyalty: {
        counted: 0,
        required: 5,
        remaining: 5,
        eligible: false,
        percent: 10,
      },
    });
    expect(JSON.stringify(me.body)).not.toMatch(/customerId|passwordHash/);
    // Una sesión de la tienda no abre rutas internas.
    const staff = await t.http
      .get("/api/customers")
      .set("Authorization", token);
    expect(staff.status).toBe(401);
    expect((await api("get", "/me")).status).toBe(401);
    const out = await api("post", "/logout").set("Authorization", token);
    expect(out.status).toBe(200);
    expect((await api("get", "/me").set("Authorization", token)).status).toBe(
      401,
    );
    // Solo la huella de la sesión vive en la base.
    const rows = await t.q(`SELECT "tokenHash" FROM "StoreAccountSession"`);
    for (const row of rows) expect(token).not.toContain(row.tokenHash);
  });

  it("5 fallos bloquean la cuenta 15 minutos, aun con la clave correcta", async () => {
    const e = await verified();
    for (let i = 0; i < 5; i++) await login(e, "incorrecta-larga-" + i);
    const row = await accountRow(e);
    expect(row.lockedUntil).not.toBeNull();
    expect((await login(e)).status).toBe(401);
    await t.q(
      `UPDATE "StoreAccount" SET "lockedUntil" = now() - interval '1 minute' WHERE email=$1`,
      e,
    );
    expect((await login(e)).status).toBe(200);
    expect((await accountRow(e)).failedAttempts).toBe(0);
  });

  it("tope de tasa por correo y por IP (429), igual para correos que no existen", async () => {
    const unknown = email();
    const codes: number[] = [];
    for (let i = 0; i < 12; i++)
      codes.push((await login(unknown, "x" + i)).status);
    expect(codes.slice(0, 10).every((c) => c === 401)).toBe(true);
    expect(codes.slice(10).every((c) => c === 429)).toBe(true);
    resetAccountLimits();
    const regs: number[] = [];
    for (let i = 0; i < 7; i++) regs.push((await register()).r.status);
    expect(regs.slice(0, 5)).toEqual([202, 202, 202, 202, 202]);
    expect(regs.slice(5)).toEqual([429, 429]);
  });
});

describe("recuperación y supresión", () => {
  it("recupera con enlace de un solo uso, cierra las sesiones y sirve la clave nueva", async () => {
    const e = await verified();
    const token = await session(e);
    outbox();
    expect((await api("post", "/forgot").send({ email: e })).status).toBe(202);
    const mail = outbox().find((m) => m.kind === "reset")!;
    const reset = tokenOf(mail);
    const nueva = "Otra-Clave-Nueva-77";
    const bad = await api("post", "/reset").send({
      token: reset,
      password: "corta",
    });
    expect(bad.status).toBe(400);
    const ok = await api("post", "/reset").send({
      token: reset,
      password: nueva,
    });
    expect(ok.status, JSON.stringify(ok.body)).toBe(200);
    expect(
      (await api("post", "/reset").send({ token: reset, password: nueva }))
        .status,
    ).toBe(400);
    expect((await api("get", "/me").set("Authorization", token)).status).toBe(
      401,
    );
    expect((await login(e)).status).toBe(401);
    expect((await login(e, nueva)).status).toBe(200);
  });

  it("el enlace que vence mientras se calcula la clave nueva ya no sirve (se comprueba dentro de la transacción)", async () => {
    const e = await verified();
    outbox();
    expect((await api("post", "/forgot").send({ email: e })).status).toBe(202);
    const reset = tokenOf(outbox().find((m) => m.kind === "reset")!);
    // Vale al empezar la petición pero vence antes de que termine el hash
    // bcrypt de costo 12 (unos 300 ms): el updateMany ya no debe aceptarlo.
    await t.q(
      `UPDATE "StoreAccountToken" SET "expiresAt" = now() + interval '200 milliseconds' WHERE purpose='reset' AND "accountId"=$1::uuid`,
      (await accountRow(e)).id,
    );
    const r = await api("post", "/reset").send({
      token: reset,
      password: "Clave-Que-No-Debe-Entrar-9",
    });
    expect(r.status, JSON.stringify(r.body)).toBe(400);
    expect((await login(e, "Clave-Que-No-Debe-Entrar-9")).status).toBe(401);
    expect((await login(e)).status).toBe(200); // la clave anterior sigue
  });

  it("un correo sin verificar no recibe enlace de recuperación", async () => {
    const { email: e } = await register();
    outbox();
    await api("post", "/forgot").send({ email: e });
    expect(outbox()).toHaveLength(0);
  });

  it("la persona borra su cuenta; el cliente del POS se conserva", async () => {
    const e = await verified();
    const token = await session(e);
    const accountId = (await accountRow(e)).id;
    const customerId = (await accountRow(e)).customerId;
    const wrong = await api("delete", "/me")
      .set("Authorization", token)
      .send({ password: "no-es-la-clave-1" });
    expect(wrong.status).toBe(401);
    const ok = await api("delete", "/me")
      .set("Authorization", token)
      .send({ password: PASSWORD });
    expect(ok.status, JSON.stringify(ok.body)).toBe(200);
    expect(await accountRow(e)).toBeUndefined();
    expect(
      await t.q(`SELECT id FROM "Customer" WHERE id=$1::uuid`, customerId),
    ).toHaveLength(1);
    expect(
      await t.q(
        `SELECT 1 FROM "StoreAccountSession" WHERE "accountId"=$1::uuid`,
        accountId,
      ),
    ).toHaveLength(0);
  });

  it("anonimizar al cliente en el POS borra su cuenta de la tienda", async () => {
    const e = await verified();
    const customerId = (await accountRow(e)).customerId;
    const r = await t.post(`/customers/${customerId}/anonymize`, {
      reason: "Solicitud de la persona",
      requestRef: "SOL-0001",
    });
    expect(r.status, JSON.stringify(r.body)).toBeLessThan(300);
    expect(await accountRow(e)).toBeUndefined();
  });
});

describe("avance de fidelidad en la cuenta", () => {
  const sale = (customerId: string, qty: number, amount: number) =>
    post("/sales", {
      offlineUuid: randomUUID(),
      customerId,
      cashSessionId: cashSession,
      items: [{ variantId: id(900), qty }],
      payments: [{ method: "cash", amount }],
    });

  it("muestra 3 de 5 y luego el beneficio; no cuenta lo anterior a la cuenta ni 5,000.00 exactos", async () => {
    const e = await verified();
    const customerId = (await accountRow(e)).customerId;
    // Una compra anterior a la cuenta no cuenta.
    const old = await sale(customerId, 3, 6000);
    await t.q(
      `UPDATE "Sale" SET "createdAt" = (SELECT "createdAt" - interval '2 days' FROM "StoreAccount" WHERE email=$2) WHERE id=$1::uuid`,
      old.body.id,
      e,
    );
    expect((await sale(customerId, 2.5, 5000)).status).toBe(201); // 5,000.00: no
    for (let i = 0; i < 3; i++)
      expect((await sale(customerId, 3, 6000)).status).toBe(201);
    const token = await session(e);
    const mid = await api("get", "/me").set("Authorization", token);
    expect(mid.body.loyalty).toMatchObject({
      counted: 3,
      remaining: 2,
      eligible: false,
    });
    for (let i = 0; i < 2; i++)
      expect((await sale(customerId, 3, 6000)).status).toBe(201);
    const done = await api("get", "/me").set("Authorization", token);
    expect(done.body.loyalty).toMatchObject({
      counted: 5,
      remaining: 0,
      eligible: true,
    });
    // El POS ve lo mismo (etiqueta «Cliente con 10 %»).
    const staff = await t.get(`/loyalty/customers/${customerId}`);
    expect(staff.body).toMatchObject({
      enabled: true,
      hasAccount: true,
      eligible: true,
      percent: 10,
    });
    // La vista previa de la caja coincide con la venta real.
    const items = [{ variantId: id(900), qty: 3, discountPercent: 0 }];
    const preview = await t.post("/loyalty/preview", { customerId, items });
    expect(preview.status, JSON.stringify(preview.body)).toBe(201);
    expect(preview.body.total).toBe(5400);
    const real = await post("/sales", {
      offlineUuid: randomUUID(),
      customerId,
      cashSessionId: cashSession,
      items: [{ variantId: id(900), qty: 3 }],
      applyLoyalty: true,
      expectedTotal: preview.body.total,
      payments: [{ method: "cash", amount: preview.body.total }],
    });
    expect(real.status, JSON.stringify(real.body)).toBe(201);
    expect(Number(real.body.total)).toBe(preview.body.total);
  });
});

describe("aislamiento por empresa (RLS)", () => {
  it("con app.tenant_id fijado, un rol que no es dueño solo ve y escribe su empresa", async () => {
    const mk = (tenant: string, mail: string) =>
      t.q(
        `INSERT INTO "StoreAccount" (id,"tenantId",email,name,"passwordHash","updatedAt") VALUES ($1::uuid,$2,$3,'X','x',now())`,
        randomUUID(),
        tenant,
        mail,
      );
    await mk("empresa-a", "a@example.test");
    await mk("empresa-b", "b@example.test");
    await t.q(`DROP ROLE IF EXISTS tienda_rls_prueba`).catch(() => undefined);
    await t.db.$executeRawUnsafe(`CREATE ROLE tienda_rls_prueba NOLOGIN`);
    await t.db.$executeRawUnsafe(
      `GRANT SELECT, INSERT ON "StoreAccount" TO tienda_rls_prueba`,
    );
    const asTenant = (tenant: string | null, work: (tx: any) => Promise<any>) =>
      t.db.$transaction(async (tx: any) => {
        await tx.$executeRawUnsafe(`SET LOCAL ROLE tienda_rls_prueba`);
        if (tenant)
          await tx.$executeRawUnsafe(
            `SELECT set_config('app.tenant_id', '${tenant}', true)`,
          );
        return work(tx);
      });
    const rows = await asTenant("empresa-a", (tx) =>
      tx.$queryRawUnsafe(`SELECT "tenantId" FROM "StoreAccount"`),
    );
    expect(new Set(rows.map((r: any) => r.tenantId))).toEqual(
      new Set(["empresa-a"]),
    );
    await expect(
      asTenant("empresa-a", (tx) =>
        tx.$executeRawUnsafe(
          `INSERT INTO "StoreAccount" (id,"tenantId",email,name,"passwordHash","updatedAt") VALUES ('${randomUUID()}','empresa-b','x@example.test','X','x',now())`,
        ),
      ),
    ).rejects.toThrow();
    await t.db.$executeRawUnsafe(
      `REVOKE ALL ON "StoreAccount" FROM tienda_rls_prueba`,
    );
    await t.db.$executeRawUnsafe(`DROP ROLE tienda_rls_prueba`);
  });
});

describe("CORS, rutas públicas y privacidad", () => {
  it("el preflight de las rutas de cuentas solo permite el origen de la tienda, sin credenciales", () => {
    const opts = corsOptionsFor(
      "/api/public/accounts/login",
      "https://pos.example.test",
      "production",
      ORIGIN,
    );
    expect(opts).toMatchObject({ origin: [ORIGIN], credentials: false });
    expect((opts as any).allowedHeaders).toEqual([
      "Content-Type",
      "Authorization",
    ]);
    expect((opts as any).methods).toContain("POST");
    // Sin la variable no hay permiso cruzado.
    expect(
      (
        corsOptionsFor(
          "/api/public/accounts/me",
          "https://pos.example.test",
          "production",
          "",
        ) as any
      ).origin,
    ).toEqual([]);
    // El resto de la API conserva su CORS de siempre.
    expect(
      corsOptionsFor(
        "/api/sales",
        "https://pos.example.test",
        "production",
        ORIGIN,
      ),
    ).toMatchObject({
      origin: "https://pos.example.test",
      credentials: true,
    });
    expect(
      (
        corsOptionsFor(
          "/api/public/accountsx",
          "https://pos.example.test",
          "production",
          ORIGIN,
        ) as any
      ).credentials,
    ).toBe(true);
  });

  it("OPTIONS de la tienda responde con su origen y de otro sitio no", async () => {
    const cors = apiRequire("cors");
    const express = apiRequire("express");
    const supertest = (await import("supertest")).default;
    const app = express();
    app.use(
      cors((req: any, done: any) =>
        done(
          null,
          corsOptionsFor(
            req.originalUrl ?? req.url,
            "https://pos.example.test",
            "production",
            ORIGIN,
          ),
        ),
      ),
    );
    const ok = await supertest(app)
      .options("/api/public/accounts/login")
      .set("Origin", ORIGIN)
      .set("Access-Control-Request-Method", "POST")
      .set("Access-Control-Request-Headers", "content-type,authorization");
    expect(ok.status).toBe(204);
    expect(ok.headers["access-control-allow-origin"]).toBe(ORIGIN);
    expect(ok.headers["access-control-allow-credentials"]).toBeUndefined();
    const other = await supertest(app)
      .options("/api/public/accounts/login")
      .set("Origin", "https://malo.example.test")
      .set("Access-Control-Request-Method", "POST");
    expect(other.headers["access-control-allow-origin"]).toBeUndefined();
  });

  it("la lista de rutas públicas de cuentas está fijada", () => {
    const controllers: any[] = Reflect.getMetadata(
      "controllers",
      createAppModule("clave-de-prueba-local-de-al-menos-32-caracteres"),
    );
    const { RequestMethod } = apiRequire("@nestjs/common");
    const publicRoutes = controllers
      .filter((c) => Reflect.getMetadata("path", c) === "public/accounts")
      .flatMap((c) =>
        Object.getOwnPropertyNames(c.prototype).flatMap((n) => {
          const h = c.prototype[n];
          const method = Reflect.getMetadata("method", h);
          return method === undefined
            ? []
            : [`${RequestMethod[method]} ${Reflect.getMetadata("path", h)}`];
        }),
      )
      .sort();
    expect(publicRoutes).toEqual([
      "DELETE me",
      "GET data",
      "GET data/export",
      "GET me",
      "GET quotes",
      "GET quotes/:id",
      "POST consent",
      "POST forgot",
      "POST login",
      "POST logout",
      "POST quotes",
      "POST quotes/:id/repeat",
      "POST register",
      "POST reset",
      "POST verify",
    ]);
  });

  it("nada de lo anterior dejó correos, contraseñas ni tokens en los logs", () => {
    const text = logs.join("\n");
    expect(text).not.toMatch(/@example\.test/);
    expect(text).not.toContain(PASSWORD);
    expect(text).not.toMatch(/#(verificar|recuperar)=/);
    expect(text).not.toMatch(/\$2[aby]\$/);
  });
});
