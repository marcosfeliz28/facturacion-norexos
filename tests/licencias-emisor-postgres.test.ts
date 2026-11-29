import { createHash, randomUUID, generateKeyPairSync, sign } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { EphemeralTestLicenseSigner, type LicenseSigner } from "../apps/api/src/license-signer";
import { LocalLicense, licensePayload } from "../apps/api/src/local-license";
// @ts-expect-error módulo .mjs sin tipos
import { perpetualPayload } from "../instalador/tools/licencia-emitir.mjs";
import { startProductApp } from "./setup/product-pg-app";

// Pasos 2 y 3: servicio emisor, rutas /platform/licenses* y POST /license/renew, con PostgreSQL real.
const platformToken = "operador-licencias-prueba-".padEnd(72, "0123456789abcdef");
const auth = `Platform ${platformToken}`;
const PLATFORM = "00000000-0000-0000-0000-000000000000";
const DAY = 86400000;
const DEVICE = "c".repeat(64);
const TOKENS = ["no-es-un-token-de-licencia", "tampoco-lo-es"];

const ephemeral = new EphemeralTestLicenseSigner("k-prueba-1");
// El firmante que usa la app se puede romper a voluntad para simular un servicio de firma caído o dañado.
const mode = { kind: "ok" as "ok" | "down" | "badsig" | "otherkey" };
const other = generateKeyPairSync("ed25519");
const signer: LicenseSigner = {
  async sign(payload) {
    if (mode.kind === "down") throw new Error("servicio de firma caído");
    if (mode.kind === "badsig") return { kid: "k-prueba-1", signature: "A".repeat(86) };
    if (mode.kind === "otherkey") return { kid: "k-desconocida", signature: sign(null, Buffer.from(payload), other.privateKey).toString("base64url") };
    return ephemeral.sign(payload);
  },
};
let t: Awaited<ReturnType<typeof startProductApp>>;
const dirs: string[] = [];
beforeAll(async () => {
  t = await startProductApp("nexora_licencias_emisor", { licenseSigner: signer });
  process.env.PLATFORM_ADMIN_TOKEN_SHA256 = createHash("sha256").update(platformToken).digest("hex");
  process.env.LICENSE_TRUSTED_PUBLIC_KEYS = JSON.stringify({ "k-prueba-1": ephemeral.publicKeyPem });
}, 180_000);
afterAll(async () => {
  for (const d of dirs) rmSync(d, { recursive: true, force: true });
  await t?.stop();
});

const op = (method: "get" | "post", path: string, body?: unknown) => {
  const r = (t.http as any)[method]("/api/platform" + path).set("Authorization", auth);
  return method === "post" ? r.send(body ?? {}) : r;
};
const operadora = "Ana Operadora";
async function customer(name = "Cliente " + randomUUID().slice(0, 6)) {
  const r = await op("post", "/licenses/customers", { name, contact: "809-555-0100" });
  expect(r.status, JSON.stringify(r.body)).toBe(201);
  return r.body as { id: string; customerTenantId: string };
}
const newInstallation = () => "inst-" + randomUUID().replaceAll("-", "");
async function emit(c: { id: string }, installationId = newInstallation(), extra: Record<string, unknown> = {}) {
  const r = await op("post", "/licenses", {
    operationId: randomUUID(), operadora, customerId: c.id, installationId, deviceHash: DEVICE, plan: "basico", ...extra,
  });
  return { r, installationId };
}
const decode = (text: string) => JSON.parse(Buffer.from(text, "base64url").toString("utf8")) as { claims: any; signature: string; kid: string };
const clientFor = (c: { customerTenantId: string }, installationId: string) => {
  const dir = mkdtempSync(join(tmpdir(), "emisor-cliente-"));
  dirs.push(dir);
  return new LocalLicense({ directory: dir, publicKey: ephemeral.publicKeyPem, installationId, tenantId: c.customerTenantId, deviceHash: DEVICE });
};
const issuedCount = async () => Number((await t.q(`SELECT count(*)::int AS n FROM "IssuedLicense"`))[0].n);

describe("paso 2 · emisor", () => {
  it("sin credencial de operador no hay acceso, y la clave privada no existe en la API", async () => {
    const none = await (t.http as any).get("/api/platform/licenses");
    expect([401, 404]).toContain(none.status);
    const wrong = await (t.http as any).post("/api/platform/licenses/customers").set("Authorization", "Platform " + "x".repeat(80)).send({ name: "Intruso" });
    expect(wrong.status).toBe(401);
    expect(Object.keys(process.env).filter((k) => /LICENSE_(SIGNING|PRIVATE)/i.test(k))).toEqual([]);
  });

  it("emite una licencia v3 firmada: el cliente real la acepta, con paridad byte a byte y sin guardar el texto", async () => {
    const c = await customer();
    const { r, installationId } = await emit(c, undefined, { supportUntil: "2027-11-28" });
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    const { licenseText, renewToken, limits, sha256 } = r.body;
    expect(limits).toEqual({ branches: 1, boxes: 2, users: 3 });
    expect(renewToken).toMatch(/^[0-9a-f]{64}$/);
    const { claims, signature, kid } = decode(licenseText);
    expect(kid).toBe("k-prueba-1");
    expect(claims).toMatchObject({ version: 3, tenantId: c.customerTenantId, installationId, deviceHash: DEVICE, status: "active", supportUntil: "2027-11-28T00:00:00.000Z" });
    // Mismos bytes que el emisor manual (CLI) y que el verificador del cliente.
    expect(licensePayload(claims)).toBe(perpetualPayload(claims));
    // El cliente real la instala sin cambios (el kid sin firmar se tolera).
    const client = clientFor(c, installationId);
    expect(client.activate(licenseText)).toMatchObject({ mode: "write", reason: "active", perpetual: true, limits: { branches: 1, boxes: 2, users: 3 } });
    // Registro: sólo el sha256; ni el texto ni el token de renovación en claro.
    const rows = await t.q(`SELECT * FROM "IssuedLicense" i JOIN "LicenseInstallation" n ON n.id=i."installationRef" WHERE n."installationId"=$1`, installationId);
    expect(rows).toHaveLength(1);
    expect(rows[0].sha256).toBe(sha256);
    expect(createHash("sha256").update(licenseText).digest("hex")).toBe(sha256);
    expect(rows[0].renewTokenHash).toBe(createHash("sha256").update(renewToken).digest("hex"));
    const dump = JSON.stringify(await t.q(`SELECT * FROM "IssuedLicense"`)) + JSON.stringify(await t.q(`SELECT * FROM "LicenseInstallation"`));
    expect(dump).not.toContain(licenseText);
    expect(dump).not.toContain(renewToken);
    expect(dump).not.toContain(signature);
    // Todas las tablas llevan el centinela de plataforma; la clave guardada es sólo pública.
    expect((await t.q(`SELECT DISTINCT "tenantId"::text AS t FROM "IssuedLicense"`)).map((x) => x.t)).toEqual([PLATFORM]);
    const keyRow = (await t.q(`SELECT * FROM "LicenseSigningKey" WHERE kid='k-prueba-1'`))[0];
    expect(keyRow.publicKeyPem).toContain("PUBLIC KEY");
    expect(keyRow.publicKeyPem).not.toContain("PRIVATE");
    expect(keyRow.state).toBe("active");
  });

  it("idempotente: repetir la operación no duplica ni cambia nada; con otros datos da 409", async () => {
    const c = await customer();
    const installationId = newInstallation();
    const body = { operationId: randomUUID(), operadora, customerId: c.id, installationId, deviceHash: DEVICE, plan: "pro" };
    const first = await op("post", "/licenses", body);
    expect(first.status).toBe(201);
    const before = await issuedCount();
    const again = await op("post", "/licenses", body);
    expect(again.status, JSON.stringify(again.body)).toBe(201);
    expect(again.body).toMatchObject({ replayed: true, issuedAt: first.body.issuedAt, sha256: first.body.sha256 });
    expect(again.body.licenseText).toBeUndefined();
    expect(again.body.renewToken).toBeUndefined();
    expect(await issuedCount()).toBe(before);
    // Misma operación usada para otra cosa (revocar) = conflicto, no se ejecuta.
    const reuse = await op("post", `/licenses/${installationId}/revoke`, { operationId: body.operationId, operadora, motivo: "equipo clonado", confirmar: true });
    expect(reuse.status).toBe(409);
    expect(await issuedCount()).toBe(before);
  });

  it("issuedAt siempre crece por instalación: reemisiones seguidas se aceptan en orden en el cliente", async () => {
    const c = await customer();
    const { r, installationId } = await emit(c);
    const client = clientFor(c, installationId);
    client.activate(r.body.licenseText);
    let last = Date.parse(r.body.issuedAt);
    for (let i = 0; i < 3; i++) {
      const next = await op("post", `/licenses/${installationId}/reissue`, { operationId: randomUUID(), operadora });
      expect(next.status, JSON.stringify(next.body)).toBe(201);
      expect(Date.parse(next.body.issuedAt)).toBeGreaterThan(last);
      last = Date.parse(next.body.issuedAt);
      expect(client.activate(next.body.licenseText)).toMatchObject({ mode: "write" });
    }
  });

  it("upgrade por plan: sube la capacidad, conserva el soporte, nunca baja; exige pago confirmado", async () => {
    const c = await customer();
    const { r, installationId } = await emit(c, undefined, { supportUntil: "2027-11-28" });
    const pay = { operadora, pagoConfirmado: true, referencia: "TRF-0001" };
    const missing = await op("post", `/licenses/${installationId}/upgrade`, { operationId: randomUUID(), operadora, plan: "pro" });
    expect(missing.status).toBe(400);
    const up = await op("post", `/licenses/${installationId}/upgrade`, { ...pay, operationId: randomUUID(), plan: "pro" });
    expect(up.status, JSON.stringify(up.body)).toBe(201);
    expect(up.body).toMatchObject({ operation: "mejora", limits: { branches: 2, boxes: 6, users: 10 }, supportUntil: r.body.supportUntil });
    const client = clientFor(c, installationId);
    client.activate(r.body.licenseText);
    expect(client.activate(up.body.licenseText)).toMatchObject({ limits: { branches: 2, boxes: 6, users: 10 } });
    // Bajar o repetir el mismo plan no es una mejora.
    for (const plan of ["basico", "pro"]) {
      const down = await op("post", `/licenses/${installationId}/upgrade`, { ...pay, operationId: randomUUID(), plan });
      expect(down.status).toBe(409);
    }
    // Un upgrade es por plan: límites sueltos (cajas sueltas) o ningún plan se rechazan.
    expect((await op("post", `/licenses/${installationId}/upgrade`, { ...pay, operationId: randomUUID(), limits: { branches: 2, boxes: 8, users: 10 } })).status).toBe(400);
    expect((await op("post", `/licenses/${installationId}/upgrade`, { ...pay, operationId: randomUUID(), plan: "premium", limits: { branches: 5, boxes: 20, users: 30 } })).status).toBe(400);
    expect((await op("post", `/licenses/${installationId}/upgrade`, { ...pay, operationId: randomUUID() })).status).toBe(400);
    // Fechas imposibles no llegan a la firma (400, no 500).
    const before = await issuedCount();
    for (const bad of ["2027-13-45", "2027-02-30"]) {
      const r = await emit(c, undefined, { supportUntil: bad });
      expect(r.r.status, bad).toBe(400);
    }
    expect(await issuedCount()).toBe(before);
  });

  it("renovar el soporte suma un año desde el vencimiento y exige pago confirmado", async () => {
    const c = await customer();
    const until = new Date(Date.now() + 40 * DAY);
    const { r, installationId } = await emit(c, undefined, { supportUntil: until.toISOString() });
    expect((await op("post", `/licenses/${installationId}/renew`, { operationId: randomUUID(), operadora })).status).toBe(400);
    const renewed = await op("post", `/licenses/${installationId}/renew`, { operationId: randomUUID(), operadora, pagoConfirmado: true, referencia: "TRF-0002" });
    expect(renewed.status, JSON.stringify(renewed.body)).toBe(201);
    const expected = new Date(until);
    expected.setUTCFullYear(expected.getUTCFullYear() + 1);
    expect(renewed.body.supportUntil).toBe(expected.toISOString());
    const client = clientFor(c, installationId);
    client.activate(r.body.licenseText);
    expect(client.activate(renewed.body.licenseText)).toMatchObject({ support: "active" });
    const history = await op("get", `/licenses/${installationId}/history`);
    expect(history.body.map((h: any) => h.operation)).toEqual(["renovacion", "emision"]);
    expect(history.body[0].reason).toContain("TRF-0002");
  });

  it("una referencia de pago ya usada por el cliente se rechaza con 409 y la operadora no admite saltos de línea", async () => {
    const c = await customer();
    const { installationId } = await emit(c, undefined, { supportUntil: new Date(Date.now() + 40 * DAY).toISOString() });
    const pay = (referencia: string, extra: Record<string, unknown> = {}) =>
      ({ operationId: randomUUID(), operadora, pagoConfirmado: true, referencia, ...extra });
    expect((await op("post", `/licenses/${installationId}/renew`, pay("TRF-REF-1"))).status).toBe(201);
    expect((await op("post", `/licenses/${installationId}/renew`, pay("TRF-REF-1"))).status).toBe(409);
    expect((await op("post", `/licenses/${installationId}/upgrade`, pay("trf-ref-1", { plan: "pro" }))).status).toBe(409);
    expect((await op("post", `/licenses/${installationId}/renew`, pay("TRF-REF-2", { operadora: "Ana\n[plataforma] REVOCADA" }))).status).toBe(400);
  });

  it("revocar: motivo y doble confirmación obligatorios; la revocada reemplaza a la activa y bloquea todo; no se reemite", async () => {
    const c = await customer();
    const { r, installationId } = await emit(c);
    const client = clientFor(c, installationId);
    client.activate(r.body.licenseText);
    expect((await op("post", `/licenses/${installationId}/revoke`, { operationId: randomUUID(), operadora })).status).toBe(400);
    expect((await op("post", `/licenses/${installationId}/revoke`, { operationId: randomUUID(), operadora, motivo: "equipo clonado" })).status).toBe(400);
    const revoked = await op("post", `/licenses/${installationId}/revoke`, { operationId: randomUUID(), operadora, motivo: "equipo clonado", confirmar: true });
    expect(revoked.status, JSON.stringify(revoked.body)).toBe(201);
    expect(revoked.body).toMatchObject({ operation: "revocacion", status: "revoked" });
    expect(decode(revoked.body.licenseText).claims.status).toBe("revoked");
    expect(client.activate(revoked.body.licenseText)).toMatchObject({ mode: "read-only", reason: "revoked" });
    expect((await t.q(`SELECT reason FROM "IssuedLicense" WHERE operation='revocacion' AND "operationId" IS NOT NULL ORDER BY "createdAt" DESC LIMIT 1`))[0].reason).toBe("equipo clonado");
    const pay = { operationId: randomUUID(), operadora, pagoConfirmado: true, referencia: "TRF-0003" };
    const attempts: [string, Record<string, unknown>][] = [
      ["reissue", { operationId: randomUUID(), operadora }],
      ["renew", pay],
      ["upgrade", { ...pay, operationId: randomUUID(), plan: "premium" }],
    ];
    for (const [path, body] of attempts) {
      const blocked = await op("post", `/licenses/${installationId}/${path}`, body);
      expect(blocked.status, path + JSON.stringify(blocked.body)).toBe(409);
    }
    expect((await op("post", `/licenses/${installationId}/revoke`, { operationId: randomUUID(), operadora, motivo: "otra vez", confirmar: true })).status).toBe(409);
  });

  it("si el servicio de firma cae o devuelve algo inválido, NO se emite nada y no queda registro", async () => {
    const c = await customer();
    const before = await issuedCount();
    for (const kind of ["down", "badsig", "otherkey"] as const) {
      mode.kind = kind;
      const { r } = await emit(c);
      expect([502, 503], kind + JSON.stringify(r.body)).toContain(r.status);
      expect(JSON.stringify(r.body)).not.toMatch(/caído|PRIVATE|stack/);
    }
    mode.kind = "ok";
    expect(await issuedCount()).toBe(before);
    expect((await t.q(`SELECT count(*)::int AS n FROM "LicenseInstallation" WHERE "customerId"=$1::uuid`, c.id))[0].n).toBe(0);
  });

  it("IssuedLicense es sólo inserción: UPDATE, DELETE y TRUNCATE se rechazan también al dueño de la tabla", async () => {
    const c = await customer();
    const { r } = await emit(c);
    expect(r.status).toBe(201);
    const id = (await t.q(`SELECT id FROM "IssuedLicense" ORDER BY "createdAt" DESC LIMIT 1`))[0].id;
    const before = JSON.stringify(await t.q(`SELECT * FROM "IssuedLicense" ORDER BY id`));
    await expect(t.q(`UPDATE "IssuedLicense" SET boxes = 999 WHERE id=$1::uuid`, id)).rejects.toThrow(/inmutable/);
    await expect(t.q(`UPDATE "IssuedLicense" SET status = 'revoked'`)).rejects.toThrow(/inmutable/);
    await expect(t.q(`DELETE FROM "IssuedLicense" WHERE id=$1::uuid`, id)).rejects.toThrow(/inmutable/);
    await expect(t.q(`DELETE FROM "IssuedLicense"`)).rejects.toThrow(/inmutable/);
    await expect(t.q(`TRUNCATE "IssuedLicense"`)).rejects.toThrow(/inmutable/);
    expect(JSON.stringify(await t.q(`SELECT * FROM "IssuedLicense" ORDER BY id`))).toBe(before);
  });

  it("RLS: el rol de empresa no ve ninguna tabla de licencias aunque use el centinela o el tenant del cliente instalado", async () => {
    const c = await customer();
    await emit(c);
    for (const tenant of [PLATFORM, c.customerTenantId, "00000000-0000-0000-0000-000000000001"]) {
      for (const table of ["IssuedLicense", "LicenseCustomer", "LicenseInstallation", "LicenseSigningKey", "LicenseTrialRegistry"]) {
        const rows = await t.db.$transaction(async (tx: any) => {
          await tx.$executeRawUnsafe(`SET LOCAL ROLE nexora_tenant_runtime`);
          await tx.$executeRawUnsafe(`SELECT set_config('app.tenant_id', '${tenant}', true)`);
          return tx.$queryRawUnsafe(`SELECT count(*)::int AS n FROM "${table}"`);
        });
        expect(rows[0].n, `${table} ${tenant}`).toBe(0);
      }
    }
  });

  it("listar muestra la última licencia por instalación y filtra las que vencen en 30 días; las claves no exponen secretos", async () => {
    const c = await customer("Cliente por vencer");
    const soon = await emit(c, undefined, { supportUntil: new Date(Date.now() + 10 * DAY).toISOString() });
    const far = await emit(c, undefined, { supportUntil: new Date(Date.now() + 300 * DAY).toISOString() });
    const all = await op("get", "/licenses");
    expect(all.status).toBe(200);
    const row = all.body.find((x: any) => x.installationId === soon.installationId);
    expect(row).toMatchObject({ customerName: "Cliente por vencer", license: { status: "active", limits: { boxes: 2 } } });
    const expiring = (await op("get", "/licenses?porVencer=1")).body.map((x: any) => x.installationId);
    expect(expiring).toContain(soon.installationId);
    expect(expiring).not.toContain(far.installationId);
    const keys = await op("get", "/license-keys");
    expect(keys.status).toBe(200);
    expect(keys.body).toContainEqual({ kid: "k-prueba-1", fingerprint: expect.stringMatching(/^[0-9a-f]{64}$/), state: "active", trusted: true });
    expect(JSON.stringify(keys.body)).not.toMatch(/PUBLIC KEY|PRIVATE/);
  });

  it("una instalación pertenece a un solo cliente y a una sola huella", async () => {
    const a = await customer(), b = await customer();
    const { installationId } = await emit(a);
    const clash = await emit(b, installationId);
    expect(clash.r.status).toBe(409);
    const again = await emit(a, installationId);
    expect(again.r.status).toBe(409); // ya tiene licencia: usar renovar/mejorar/reemitir/revocar
  });
});

describe("paso 3 · POST /license/renew", () => {
  const renew = (token: string | undefined, body: Record<string, unknown>, headers: Record<string, string> = {}) => {
    const r = (t.http as any).post("/api/license/renew").set(headers);
    return (token ? r.set("Authorization", `Bearer ${token}`) : r).send(body);
  };
  async function installed() {
    const c = await customer();
    const { r, installationId } = await emit(c);
    return { c, installationId, token: r.body.renewToken as string, first: r.body };
  }
  const ident = (x: { c: { customerTenantId: string }; installationId: string }) => ({ installationId: x.installationId, tenantId: x.c.customerTenantId, deviceHash: DEVICE });

  it("devuelve la última licencia (idéntica a la emitida) y llegan sola las mejoras y la revocación", async () => {
    const x = await installed();
    const client = clientFor(x.c, x.installationId);
    client.activate(x.first.licenseText);
    const same = await renew(x.token, ident(x));
    expect(same.status, JSON.stringify(same.body)).toBe(201);
    expect(createHash("sha256").update(Buffer.from(JSON.stringify(same.body)).toString("base64url")).digest("hex")).toBe(x.first.sha256);
    expect(() => client.install(same.body)).toThrow(/más reciente/); // misma licencia: el cliente la ignora sin consecuencias
    // Mejora: llega por renovación.
    await op("post", `/licenses/${x.installationId}/upgrade`, { operationId: randomUUID(), operadora, pagoConfirmado: true, referencia: "TRF-9", plan: "premium" });
    const upgraded = await renew(x.token, ident(x));
    client.install(upgraded.body);
    expect(client.state()).toMatchObject({ mode: "write", limits: { boxes: 20 } });
    // Revocación del operador: llega por renovación y bloquea.
    await op("post", `/licenses/${x.installationId}/revoke`, { operationId: randomUUID(), operadora, motivo: "fraude", confirmar: true });
    const revoked = await renew(x.token, ident(x));
    expect(revoked.status).toBe(201);
    client.install(revoked.body);
    expect(client.state()).toMatchObject({ mode: "read-only", reason: "revoked" });
  });

  it("si el servicio de firma o la base caen, devuelve error y NUNCA una licencia revocada", async () => {
    const x = await installed();
    mode.kind = "down";
    const down = await renew(x.token, ident(x));
    expect(down.status).toBe(503);
    expect(down.body.claims).toBeUndefined();
    expect(JSON.stringify(down.body)).not.toMatch(/revoked/);
    mode.kind = "badsig";
    expect([502, 503]).toContain((await renew(x.token, ident(x))).status);
    mode.kind = "ok";
    expect((await renew(x.token, ident(x))).status).toBe(201);
  });

  it("rotar el token invalida el anterior", async () => {
    const x = await installed();
    const rotated = await op("post", `/licenses/${x.installationId}/renew-token`, { operadora });
    expect(rotated.status).toBe(201);
    expect(rotated.body.renewToken).toMatch(/^[0-9a-f]{64}$/);
    expect((await renew(x.token, ident(x))).status).toBe(401);
    expect((await renew(rotated.body.renewToken, ident(x))).status).toBe(201);
  });

  it("la clave de pruebas efímera no puede ser la clave de otro kid: un kid sin confianza no firma", async () => {
    const c = await customer();
    mode.kind = "otherkey";
    const { r } = await emit(c);
    mode.kind = "ok";
    expect(r.status).toBe(503);
  });
  it("rechaza credencial mala, huella o empresa distinta con el mismo 401, y limita los intentos", async () => {
    const x = await installed();
    const y = await installed();
    const bad: [string | undefined, Record<string, unknown>][] = [
      [undefined, ident(x)],
      [TOKENS[0].padEnd(64, "0"), ident(x)],
      [y.token, ident(x)], // el token de OTRA instalación
      [x.token, { ...ident(x), deviceHash: "e".repeat(64) }],
      [x.token, { ...ident(x), tenantId: y.c.customerTenantId }],
      [x.token, { ...ident(x), installationId: "no-existe-" + randomUUID() }],
    ];
    const results = [];
    for (const [token, body] of bad) results.push(await renew(token, body, { "X-Forwarded-For": "203.0.113.9" }));
    expect(results.map((r) => r.status)).toEqual([401, 401, 401, 401, 401, 401]);
    expect(new Set(results.map((r) => JSON.stringify(r.body))).size).toBe(1);
    // Con 10 fallos de la misma IP (en la prueba todas comparten la IP local; por eso va al final del bloque), los siguientes intentos (aun con la credencial buena) quedan en 429.
    const ip = { "X-Forwarded-For": "203.0.113.50" };
    const flood = [];
    for (let i = 0; i < 12; i++) flood.push((await renew(TOKENS[1].padEnd(64, "1"), ident(x), ip)).status);
    expect(flood).toContain(429);
    expect((await renew(x.token, ident(x), ip)).status).toBe(429);
  });
});

describe("paso 4 · registro central de la prueba (POST /license/trial)", () => {
  const trial = (body: Record<string, unknown>) => (t.http as any).post("/api/license/trial").send(body);
  it("gana la fecha más antigua por equipo: reinstalar con otra instalación no reinicia el plazo", async () => {
    const device = "f".repeat(64);
    const recent = new Date(Date.now() - 3_600_000).toISOString();
    const longAgo = new Date(Date.now() - 3 * DAY).toISOString();
    const first = await trial({ installationId: "inst-a", tenantId: randomUUID(), deviceHash: device, startedAt: recent });
    expect(first.status, JSON.stringify(first.body)).toBe(201);
    expect(first.body.startedAt).toBe(recent);
    // Otra instalación del mismo equipo con una fecha más antigua: gana la más antigua.
    const second = await trial({ installationId: "inst-b", tenantId: randomUUID(), deviceHash: device, startedAt: longAgo });
    expect(second.body.startedAt).toBe(longAgo);
    // Reinstalación: instalación y empresa nuevas, mismo equipo, sin fecha propia: conserva la más antigua.
    const third = await trial({ installationId: "inst-c", tenantId: randomUUID(), deviceHash: device });
    expect(third.body.startedAt).toBe(longAgo);
    // Un cliente que dice una fecha futura se rechaza (400) y no cuenta como contacto.
    const future = await trial({ installationId: "inst-f", tenantId: randomUUID(), deviceHash: device, startedAt: new Date(Date.now() + 5 * DAY).toISOString() });
    expect(future.status).toBe(400);
    const rows = await t.q(`SELECT contacts, "tenantId"::text AS t FROM "LicenseTrialRegistry" WHERE "deviceHash"=$1`, device);
    expect(rows).toEqual([{ contacts: 3, t: PLATFORM }]);
    // Un equipo nuevo sin fecha toma la hora del servidor.
    const fresh = await trial({ installationId: "inst-d", tenantId: randomUUID(), deviceHash: "9".repeat(64) });
    expect(Math.abs(Date.now() - Date.parse(fresh.body.startedAt))).toBeLessThan(60_000);
    // Datos malformados: 400.
    expect((await trial({ installationId: "x", tenantId: "no-uuid", deviceHash: device })).status).toBe(400);
    expect((await trial({ installationId: "x", tenantId: randomUUID(), deviceHash: "corto" })).status).toBe(400);
  });
});

describe("paso 4 · copia local de la prueba en la base", () => {
  it("LocalTrialStart guarda siempre la fecha más antigua y alimenta al cliente real", async () => {
    const { prismaTrialDb } = await import("../apps/api/src/local-trial-db");
    const tenant = randomUUID();
    const db = prismaTrialDb(t.db, tenant, "inst-local");
    expect(await db.read()).toBeUndefined();
    const newer = Date.UTC(2026, 11, 3, 12);
    const older = Date.UTC(2026, 11, 1, 12);
    await db.write(newer);
    expect(await db.read()).toBe(newer);
    await db.write(older);
    expect(await db.read()).toBe(older);
    await db.write(newer); // no puede atrasar el inicio
    expect(await db.read()).toBe(older);
    // El cliente real se reconcilia con esa copia: el archivo borrado no reinicia el plazo.
    const dir = mkdtempSync(join(tmpdir(), "emisor-prueba-"));
    dirs.push(dir);
    const now = Date.UTC(2026, 11, 5, 12);
    const client = new LocalLicense({ directory: dir, publicKey: ephemeral.publicKeyPem, installationId: "inst-local", tenantId: tenant, deviceHash: DEVICE, now: () => now });
    client.attachTrialDb(db);
    await client.hydrateTrial();
    expect(client.state()).toMatchObject({ mode: "write", reason: "trial", trial: { startedAt: new Date(older).toISOString(), daysLeft: 3 } });
  });
});
