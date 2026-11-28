import { afterEach, describe, expect, it, vi } from "vitest";
import { generateKeyPairSync, sign } from "node:crypto";
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, unlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import {
  LocalLicense,
  localLicenseHttp,
  licensePayload,
  trialUrlFromRenew,
  type PerpetualClaims,
  type TrialDb,
} from "../apps/api/src/local-license";
// @ts-expect-error módulo .mjs sin tipos
import { CI_LICENSE_FINGERPRINT, CI_LICENSE_KEY, checkKeys, loadTrustedKeys } from "../instalador/tools/license-key-guard.mjs";
import { CI_TEST_KEY_FINGERPRINT } from "../apps/api/src/license-issuer";

// Pasos 3 y 4 de DISENO_SERVIDOR_LICENCIAS.md, decisiones 2 y 3 de DECISIONES_LICENCIAS_28NOV.md:
// 7 días gratis y luego licencia; reloj hacia atrás; sin internet NO bloquea; revocada bloquea todo.
const keys = generateKeyPairSync("ed25519");
const publicKey = keys.publicKey.export({ type: "spki", format: "pem" }).toString();
const DAY = 86400000;
const TRIAL_DAYS_MS = 7 * DAY;
const start = Date.parse("2026-12-01T12:00:00Z");
const TENANT = "00000000-0000-0000-0000-0000000000a7";
const DEVICE = "d".repeat(64);
const INSTALLATION = "instalacion-prueba";

const dirs: string[] = [];
let clock = start;
function fixture(trialDb?: TrialDb) {
  const dir = mkdtempSync(join(tmpdir(), "prueba7-"));
  dirs.push(dir);
  const license = new LocalLicense({
    directory: dir, publicKey, installationId: INSTALLATION, tenantId: TENANT, deviceHash: DEVICE, now: () => clock,
  });
  if (trialDb) license.attachTrialDb(trialDb);
  return { license, dir };
}
afterEach(() => {
  clock = start;
  vi.unstubAllGlobals();
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});
const claims = (over: Partial<PerpetualClaims> = {}): PerpetualClaims => ({
  version: 3, tenantId: TENANT, deviceHash: DEVICE, installationId: INSTALLATION,
  issuedAt: new Date(clock).toISOString(), supportUntil: new Date(clock + 365 * DAY).toISOString(),
  limits: { branches: 1, boxes: 2, users: 3 }, status: "active", ...over,
});
const signed = (c: PerpetualClaims) => ({
  claims: c, signature: sign(null, Buffer.from(licensePayload(c)), keys.privateKey).toString("base64url"),
});
const at = (days: number) => { clock = start + days * DAY; };
const memoryDb = (initial?: number): TrialDb & { value?: number; writes: number; down: boolean } => {
  const db = {
    value: initial, writes: 0, down: false,
    async read() { if (db.down) throw new Error("base caída"); return db.value; },
    async write(v: number) { if (db.down) throw new Error("base caída"); db.writes++; db.value = v; },
  };
  return db;
};

describe("prueba de 7 días", () => {
  it("instalación nueva: vende 7 días, avisa desde el día 5 y al día 8 queda en solo lectura", () => {
    const { license } = fixture();
    expect(license.state()).toMatchObject({ mode: "write", reason: "trial", trial: { daysLeft: 7, warn: false } });
    at(3.5);
    expect(license.state()).toMatchObject({ mode: "write", trial: { daysLeft: 4, warn: false } });
    at(4.2); // día 5 de uso: quedan 3 días
    expect(license.state()).toMatchObject({ mode: "write", trial: { daysLeft: 3, warn: true } });
    at(6.9);
    expect(license.state()).toMatchObject({ mode: "write", trial: { daysLeft: 1, warn: true } });
    at(7);
    const expired = license.state();
    expect(expired).toMatchObject({ mode: "read-only", reason: "trial-expired", trial: { daysLeft: 0 } });
    at(30);
    expect(license.state()).toMatchObject({ mode: "read-only", reason: "trial-expired" });
  });

  it("durante la prueba las ventas pasan; vencida, toda escritura da 423 pero leer y activar siguen", () => {
    const { license } = fixture();
    expect(localLicenseHttp("POST", "/api/sales", license, {})).toEqual({ status: 0 });
    expect(localLicenseHttp("GET", "/api/local-license/status", license).body).toMatchObject({ reason: "trial" });
    at(8);
    const blocked = localLicenseHttp("POST", "/api/sales", license, {});
    expect(blocked.status).toBe(423);
    expect(blocked.body).toMatchObject({ reason: "trial-expired" });
    expect(String((blocked.body as { message: string }).message)).toMatch(/prueba de 7 días/);
    expect(localLicenseHttp("GET", "/api/products", license)).toEqual({ status: 0 });
    // Pegar una licencia válida reemplaza la prueba y devuelve la escritura.
    const activated = localLicenseHttp("POST", "/api/local-license/activate", license, { license: JSON.stringify(signed(claims())) });
    expect(activated.status).toBe(200);
    expect(activated.body).toMatchObject({ mode: "write", reason: "active" });
    expect(localLicenseHttp("POST", "/api/sales", license, {})).toEqual({ status: 0 });
  });

  it("las ventas offline capturadas dentro del plazo se aceptan; las de fuera, no", () => {
    const { license } = fixture();
    license.state();
    at(2);
    expect(license.canWrite(clock, start + DAY)).toBe(true);
    expect(license.canWrite(clock, start - 3 * DAY)).toBe(false);
    expect(license.canWrite(clock, clock + DAY)).toBe(false);
  });

  it("reloj hacia atrás: retroceder la fecha NO alarga la prueba ni la bloquea antes de tiempo", () => {
    const { license } = fixture();
    license.state();
    at(5);
    expect(license.state()).toMatchObject({ mode: "write", trial: { daysLeft: 2 } });
    at(1); // alguien atrasa el reloj 4 días
    const back = license.state();
    expect(back).toMatchObject({ mode: "write", trial: { daysLeft: 2, clockBackwards: true } });
    expect(back.trial!.daysLeft).toBeLessThanOrEqual(2);
    at(7.5); // el plazo sigue corriendo según la última fecha vista
    expect(license.state().reason).toBe("trial-expired");
    at(0); // vencida y con el reloj en el pasado: sigue vencida, no se reinicia
    expect(license.state()).toMatchObject({ mode: "read-only", reason: "trial-expired" });
  });

  it("el inicio es la fecha más antigua entre el archivo, la base y la central; borrar una copia no reinicia el plazo", async () => {
    const db = memoryDb();
    const { license, dir } = fixture(db);
    await license.hydrateTrial();
    expect(db.value).toBe(start); // la copia en la base quedó escrita
    at(5);
    unlinkSync(join(dir, "trial.json")); // se borra el archivo: la base lo restaura
    expect(license.state().trial!.daysLeft).toBe(2); // sigue contando desde el inicio real, no de nuevo
    expect(JSON.parse(readFileSync(join(dir, "trial.json"), "utf8")).startedAt).toBe(start);

    // Reinstalación: archivo nuevo, pero la base aún tiene el inicio.
    const second = fixture(memoryDb(start - 2 * DAY));
    clock = start;
    await second.license.hydrateTrial();
    expect(second.license.state().trial!.daysLeft).toBe(5);
  });

  it("la central con una fecha más antigua se adopta; si la central falla no pasa nada", async () => {
    const { license } = fixture();
    license.state();
    at(1);
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: true, json: async () => ({ startedAt: new Date(start - 4 * DAY).toISOString() }) }));
    await license.registerTrial("https://central.example.invalid/api/license/trial");
    expect(license.state().trial!.daysLeft).toBe(2); // 3 días de una prueba que empezó 4 días antes
    const body = JSON.parse((fetch as any).mock.calls[0][1].body);
    expect(body).toEqual({ installationId: INSTALLATION, tenantId: TENANT, deviceHash: DEVICE, startedAt: new Date(start).toISOString() });

    const other = fixture();
    other.license.state();
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("sin internet")));
    await expect(other.license.registerTrial("https://central.example.invalid/api/license/trial")).rejects.toThrow();
    expect(other.license.state()).toMatchObject({ mode: "write", reason: "trial" });
    await expect(other.license.registerTrial("http://inseguro.example.invalid/trial")).rejects.toThrow(/HTTPS/);
  });

  it("si la base está caída se sigue con el archivo y no se rompe nada", async () => {
    const db = memoryDb();
    db.down = true;
    const { license } = fixture(db);
    await expect(license.hydrateTrial()).resolves.toBeUndefined();
    expect(license.state()).toMatchObject({ mode: "write", reason: "trial" });
    db.down = false;
    await license.hydrateTrial();
    expect(db.value).toBe(start);
  });

  it("instalar una licencia cierra la prueba: borrar license.json no la revive", () => {
    const { license, dir } = fixture();
    license.state();
    at(1);
    license.install(signed(claims()));
    expect(license.state()).toMatchObject({ mode: "write", reason: "active" });
    unlinkSync(join(dir, "license.json"));
    expect(license.state()).toMatchObject({ mode: "read-only", reason: "missing" });
  });

  it("una instalación ya licenciada deja su marca en la base: sin license.json ni trial.json tampoco hay prueba nueva", async () => {
    const db = memoryDb();
    const { license, dir } = fixture(db);
    clock = start + 30 * DAY;
    license.install(signed(claims())); // licenciada hace 30 días en el reloj de la prueba
    unlinkSync(join(dir, "trial.json")); // instalada antes de esta versión: sin marca local
    await license.hydrateTrial();
    expect(db.value).toBeLessThanOrEqual(clock - TRIAL_DAYS_MS);
    // Alguien borra license.json y trial.json esperando una prueba nueva.
    unlinkSync(join(dir, "license.json"));
    rmSync(join(dir, "trial.json"), { force: true });
    clock += DAY;
    await license.hydrateTrial();
    expect(license.state()).toMatchObject({ mode: "read-only", reason: "trial-expired" });
  });

  it("sin internet o con la central caída NO se bloquea: ni caídas, ni errores, ni respuestas basura revocan", async () => {
    const { license } = fixture();
    license.install(signed(claims()));
    process.env.PRODUCT_LOCAL_LICENSE_RENEW_TOKEN = "t".repeat(40);
    try {
      for (const reply of [
        () => Promise.reject(new Error("sin internet")),
        () => Promise.resolve({ ok: false, status: 503, json: async () => ({}) }),
        () => Promise.resolve({ ok: true, json: async () => ({ claims: { status: "revoked" }, signature: "x" }) }),
        () => Promise.resolve({ ok: true, json: async () => { throw new Error("no es JSON"); } }),
      ]) {
        vi.stubGlobal("fetch", vi.fn(reply as never));
        await expect(license.renew("https://central.example.invalid/api/license/renew")).rejects.toThrow();
        expect(license.state()).toMatchObject({ mode: "write", reason: "active" });
        expect(localLicenseHttp("POST", "/api/sales", license, {})).toEqual({ status: 0 });
      }
    } finally {
      delete process.env.PRODUCT_LOCAL_LICENSE_RENEW_TOKEN;
    }
  });

  it("una licencia revocada (emitida por el operador) bloquea todo, también durante la prueba", () => {
    const { license } = fixture();
    license.state(); // la prueba está corriendo
    clock += 1000;
    license.install(signed(claims({ status: "revoked" })));
    const state = license.state();
    expect(state).toMatchObject({ mode: "read-only", reason: "revoked" });
    expect(localLicenseHttp("POST", "/api/sales", license, {}).status).toBe(423);
    expect(localLicenseHttp("POST", "/api/sales/sync", license, { sales: [] }).status).toBe(423);
  });

  it("una revocada llega por renovación con internet y reemplaza a la activa; la activa no puede volver", async () => {
    const { license } = fixture();
    license.install(signed(claims()));
    clock += 60000;
    process.env.PRODUCT_LOCAL_LICENSE_RENEW_TOKEN = "t".repeat(40);
    try {
      vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: true, json: async () => signed(claims({ status: "revoked" })) }));
      await license.renew("https://central.example.invalid/api/license/renew");
      expect(license.state()).toMatchObject({ mode: "read-only", reason: "revoked" });
      // Reponer la activa anterior no la desbloquea (es más vieja).
      expect(() => license.install(signed(claims({ issuedAt: new Date(start).toISOString() })))).toThrow(/más reciente/);
      expect(license.state().reason).toBe("revoked");
    } finally {
      delete process.env.PRODUCT_LOCAL_LICENSE_RENEW_TOKEN;
    }
  });

  it("acepta el texto con el kid sin firmar y rechaza una licencia alterada o de otra clave", () => {
    const { license } = fixture();
    const text = Buffer.from(JSON.stringify({ ...signed(claims()), kid: "k-2026-a" })).toString("base64url");
    expect(license.activate(text)).toMatchObject({ mode: "write", reason: "active" });
    const other = generateKeyPairSync("ed25519");
    const c = claims({ issuedAt: new Date(clock + 1000).toISOString() });
    const forged = { claims: c, signature: sign(null, Buffer.from(licensePayload(c)), other.privateKey).toString("base64url") };
    expect(() => license.install(forged)).toThrow();
    const tampered = signed(c);
    tampered.claims.limits.boxes = 99;
    expect(() => license.install(tampered)).toThrow();
  });

  it("la URL del registro de la prueba sale de la de renovación", () => {
    expect(trialUrlFromRenew("https://x.example.invalid/api/license/renew")).toBe("https://x.example.invalid/api/license/trial");
    expect(trialUrlFromRenew(undefined)).toBeUndefined(); // sin URL no hay registro central; la prueba sigue local
    process.env.PRODUCT_LOCAL_LICENSE_TRIAL_URL = "https://otra.example.invalid/api/license/trial";
    try {
      expect(trialUrlFromRenew(undefined)).toBe("https://otra.example.invalid/api/license/trial");
    } finally {
      delete process.env.PRODUCT_LOCAL_LICENSE_TRIAL_URL;
    }
  });
});

describe("los límites de cada plan son los mismos en el CLI, la API y el panel", () => {
  it("coinciden las tres copias", async () => {
    const { LICENSE_PLANS } = await import("../apps/api/src/license-issuer");
    const { LICENSE_PLAN_OPTIONS } = await import("../apps/web/src/PlatformLicenses");
    // @ts-expect-error módulo .mjs sin tipos
    const { PLANES } = await import("../instalador/tools/licencia-emitir.mjs");
    expect(LICENSE_PLANS).toEqual(PLANES);
    expect(Object.fromEntries(LICENSE_PLAN_OPTIONS.map((p) => [p.key, p.limits]))).toEqual(PLANES);
  });
});

describe("pantalla Licencia · prueba de 7 días", () => {
  it("avisa desde el día 5, bloquea al terminar y explica qué hacer", async () => {
    const { licenseView } = await import("../apps/web/src/licenseScreen");
    const quiet = licenseView({ mode: "write", reason: "trial", trial: { daysLeft: 6, warn: false } });
    expect(quiet).toMatchObject({ canSell: true, tone: "ok", title: "Prueba gratis de 7 días" });
    const warn = licenseView({ mode: "write", reason: "trial", trial: { daysLeft: 1, warn: true } });
    expect(warn).toMatchObject({ canSell: true, tone: "warning", title: "Prueba gratis: quedan 1 día" });
    expect(warn.supportNotice).toContain("Norexos");
    const over = licenseView({ mode: "read-only", reason: "trial-expired", trial: { daysLeft: 0, warn: true } });
    expect(over).toMatchObject({ canSell: false, title: "La prueba gratis terminó" });
    expect(over.message).toContain("7 días");
    // Datos raros no rompen la pantalla.
    expect(licenseView({ mode: "write", reason: "trial" }).canSell).toBe(true);
  });
});

describe("clave de pruebas del CI: sólo según la guardia por huellas del paso 5", () => {
  it("la guardia rechaza la clave de pruebas y cualquier huella que no esté en la lista; la efímera de las pruebas no se acepta", () => {
    const trusted = loadTrustedKeys();
    const ci = `-----BEGIN PUBLIC KEY-----\n${CI_LICENSE_KEY}\n-----END PUBLIC KEY-----\n`;
    const resultCi = checkKeys(ci, trusted);
    expect(resultCi.ok).toBe(false);
    expect(resultCi.errors.join(" ")).toMatch(/pruebas/);
    const resultEphemeral = checkKeys(publicKey, trusted);
    expect(resultEphemeral.ok).toBe(false);
    expect(resultEphemeral.errors.join(" ")).toMatch(/huella desconocida/);
    expect(CI_TEST_KEY_FINGERPRINT).toBe(CI_LICENSE_FINGERPRINT);
  });

  it("ningún archivo de la API embebe la clave de pruebas ni una clave privada", () => {
    const root = resolve(import.meta.dirname, "../apps/api/src");
    const walk = (dir: string): string[] =>
      readdirSync(dir).flatMap((n) => (statSync(join(dir, n)).isDirectory() ? walk(join(dir, n)) : [join(dir, n)]));
    for (const file of walk(root)) {
      const text = readFileSync(file, "utf8");
      expect(text.includes(CI_LICENSE_KEY), file).toBe(false);
      expect(/BEGIN (?:[A-Z]+ )?PRIVATE KEY-----\s*[A-Za-z0-9+/=]{20}/.test(text), file).toBe(false);
    }
    expect(existsSync(root)).toBe(true);
  });
});
