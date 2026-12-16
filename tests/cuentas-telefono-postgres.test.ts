// Cuentas de la tienda por teléfono (fase 1, ACCOUNTS_LOGIN_MODE=phone) contra
// PostgreSQL real: registro y entrada con teléfono de RD, duplicado y respuestas
// idénticas, formatos, bloqueo y topes, rutas de correo apagadas y banderas.
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { startTiendaApp } from "./setup/tienda-pg-app";
import { resetAccountLimits } from "../apps/api/src/store-accounts";

const PASSWORD = "Clave-Segura-2026";
const ORIGIN = "https://tienda.example.test";
let t: Awaited<ReturnType<typeof startTiendaApp>>;
const spies: { mockRestore: () => void }[] = [];

const api = (method: "get" | "post" | "delete", path: string) =>
  (t.http as any)[method]("/api/public/accounts" + path);
const reg = (phone: unknown, over: Record<string, unknown> = {}) =>
  api("post", "/register").send({
    name: "Persona de Prueba",
    phone,
    password: PASSWORD,
    ...over,
  });
const login = (phone: unknown, password = PASSWORD) =>
  api("post", "/login").send({ phone, password });
const rows = (key: string) =>
  t.q(`SELECT * FROM "StoreAccount" WHERE "phoneKey"=$1`, key);
const same = (a: any, b: any) => {
  expect(a.status).toBe(b.status);
  expect(a.body).toEqual(b.body);
};

beforeAll(async () => {
  process.env.PUBLIC_CATALOG_ORIGINS = ORIGIN;
  process.env.STORE_PUBLIC_URL = ORIGIN;
  for (const m of ["log", "info", "warn", "error", "debug"] as const)
    spies.push(vi.spyOn(console, m).mockImplementation(() => undefined));
  t = await startTiendaApp("nexora_cuentas_telefono");
}, 240_000);
afterAll(async () => {
  for (const s of spies) s.mockRestore();
  for (const k of ["STORE_ACCOUNTS_ENABLED", "ACCOUNTS_LOGIN_MODE"])
    delete process.env[k];
  await t?.stop();
});
beforeEach(() => {
  process.env.STORE_ACCOUNTS_ENABLED = "true";
  process.env.ACCOUNTS_LOGIN_MODE = "phone";
  resetAccountLimits();
});

describe("banderas", () => {
  it("apagadas (sin STORE_ACCOUNTS_ENABLED) las rutas dan 404 aunque el modo sea phone", async () => {
    delete process.env.STORE_ACCOUNTS_ENABLED;
    expect((await reg("8095550100")).status).toBe(404);
    expect((await login("8095550100")).status).toBe(404);
  });
  it("modo por defecto (email): registrar solo con teléfono no sirve", async () => {
    delete process.env.ACCOUNTS_LOGIN_MODE;
    const r = await reg("8095550101");
    expect(r.status).toBe(400);
    expect(await rows("8095550101")).toHaveLength(0);
  });
  it("modo phone: verificar, olvidé y reset no existen (404)", async () => {
    const token = "a".repeat(30);
    expect((await api("post", "/verify").send({ token })).status).toBe(404);
    expect((await api("post", "/forgot").send({ email: "a@b.co" })).status).toBe(404);
    expect(
      (await api("post", "/reset").send({ token, password: PASSWORD })).status,
    ).toBe(404);
  });
});

describe("registro y entrada por teléfono", () => {
  it("crea la cuenta sin correo y entra con distintos formatos del mismo número", async () => {
    const r = await reg("809-555-0102");
    expect(r.status, JSON.stringify(r.body)).toBe(202);
    const [row] = await rows("8095550102");
    expect(row.email).toBeNull();
    expect(row.passwordHash).not.toContain(PASSWORD);
    for (const f of ["8095550102", "+1 (809) 555-0102", "1-809-555-0102"]) {
      resetAccountLimits();
      const l = await login(f);
      expect(l.status, f).toBe(200);
    }
    const l = await login("8095550102");
    const me = await api("get", "/me").set("Authorization", "Bearer " + l.body.token);
    expect(me.status).toBe(200);
    expect(me.body.name).toBe("Persona de Prueba");
    expect(me.body.email).toBeNull();
  });
  it("acepta 809, 829 y 849; rechaza otros prefijos y formatos", async () => {
    for (const p of ["8295550103", "8495550104"])
      expect((await reg(p)).status, p).toBe(202);
    resetAccountLimits();
    for (const bad of ["7875550105", "8005550106", "555010", "abcdefghij", "", "80955501070"]) {
      resetAccountLimits(); // el tope por IP cuenta también los intentos inválidos
      expect((await reg(bad)).status, bad).toBe(400);
    }
    resetAccountLimits();
    expect((await api("post", "/register").send({ name: "Sin tel", password: PASSWORD })).status).toBe(400);
  });
  it("exige contraseña válida", async () => {
    expect((await reg("8095550108", { password: "corta" })).status).toBe(400);
    expect((await reg("8095550108", { password: "1234567890" })).status).toBe(400);
    expect(await rows("8095550108")).toHaveLength(0);
  });
  it("duplicado: misma respuesta, una sola cuenta y la clave original sigue mandando", async () => {
    const first = await reg("8095550109");
    resetAccountLimits();
    const second = await reg("(809) 555-0109", { password: "Otra-Clave-2026!" });
    same(first, second);
    expect(await rows("8095550109")).toHaveLength(1);
    expect((await login("8095550109")).status).toBe(200);
    resetAccountLimits();
    expect((await login("8095550109", "Otra-Clave-2026!")).status).toBe(401);
  });
});

describe("límites y respuesta idéntica", () => {
  it("número desconocido, clave mala y formato inválido contestan igual", async () => {
    await reg("8095550110");
    resetAccountLimits();
    const wrong = await login("8095550110", "Clave-Mala-2026");
    const unknown = await login("8295559999");
    const garbage = await login("no-es-telefono");
    expect(wrong.status).toBe(401);
    same(wrong, unknown);
    same(wrong, garbage);
  });
  it("5 fallos bloquean 15 min: ni la clave correcta entra y la respuesta no cambia", async () => {
    await reg("8095550111");
    resetAccountLimits();
    for (let i = 0; i < 5; i++)
      expect((await login("8095550111", "Clave-Mala-2026")).status).toBe(401);
    const locked = await login("8095550111");
    expect(locked.status).toBe(401);
    same(locked, await login("8295558888"));
    const [row] = await rows("8095550111");
    expect(new Date(row.lockedUntil).getTime()).toBeGreaterThan(Date.now());
  });
  it("tope por número (10 intentos/15 min) y por IP en registro y entrada", async () => {
    // Por número: el 11.º intento da 429 aunque el número no exista.
    for (let i = 0; i < 10; i++) expect((await login("8295557777", "x" + i)).status).toBe(401);
    expect((await login("8295557777")).status).toBe(429);
    // Por IP en entrada: 10 por minuto con números distintos.
    resetAccountLimits();
    for (let i = 0; i < 10; i++) await login("82955570" + (10 + i));
    expect((await login("8295557099")).status).toBe(429);
    // Por IP en registro: 5 por minuto.
    resetAccountLimits();
    for (let i = 0; i < 5; i++) await reg("84955500" + (10 + i));
    expect((await reg("8495550099")).status).toBe(429);
    // Por número en registro: 3 por hora.
    resetAccountLimits();
    for (let i = 0; i < 3; i++) await reg("8495550098");
    expect((await reg("8495550098")).status).toBe(429);
  });
  it("las llaves de los límites no guardan el número en claro", async () => {
    const mod = await import("../apps/api/src/store-account-core");
    const key = mod.emailKey("phone:8095550123");
    expect(key).toMatch(/^[0-9a-f]{64}$/);
    expect(key).not.toContain("8095550123");
  });
});

describe("el resto del sistema no cambia", () => {
  it("una cuenta por teléfono no crea clientes, ventas ni movimientos de caja", async () => {
    const count = async (tbl: string) =>
      Number((await t.q(`SELECT count(*)::int n FROM "${tbl}"`))[0].n);
    const before = [await count("Customer"), await count("Sale"), await count("Payment")];
    await reg("8095550124");
    resetAccountLimits();
    await login("8095550124");
    expect([await count("Customer"), await count("Sale"), await count("Payment")]).toEqual(before);
  });
});
