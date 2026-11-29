import { describe, expect, it } from "vitest";
import { generateKeyPairSync } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  LocalLicense,
  localLicenseHttp,
  licensePayload,
  type PerpetualClaims,
} from "../apps/api/src/local-license";
// @ts-expect-error módulo .mjs de herramientas sin tipos
import {
  emitLicense,
  perpetualPayload,
} from "../instalador/tools/licencia-emitir.mjs";

const keys = generateKeyPairSync("ed25519");
const other = generateKeyPairSync("ed25519");
const publicKey = keys.publicKey
  .export({ type: "spki", format: "pem" })
  .toString();
const privatePem = (k: typeof keys) =>
  k.privateKey.export({ type: "pkcs8", format: "pem" }).toString();
const base = Date.parse("2026-11-23T12:00:00Z");
const DAY = 86400000;
const TENANT = "00000000-0000-0000-0000-000000000009";
const DEVICE = "b".repeat(64);
const LIMITS = { branches: 1, boxes: 3, users: 10 };

function fixture(now = () => base) {
  const dir = mkdtempSync(join(tmpdir(), "pago-unico-"));
  const license = new LocalLicense({
    directory: dir,
    publicKey,
    installationId: "inst-1",
    tenantId: TENANT,
    deviceHash: DEVICE,
    now,
  });
  return {
    license,
    dir,
    cleanup: () => rmSync(dir, { recursive: true, force: true }),
  };
}
const issue = (
  over: Record<string, unknown> = {},
  privateKeyPem = privatePem(keys),
  now = base,
) =>
  emitLicense({
    privateKeyPem,
    installationId: "inst-1",
    tenantId: TENANT,
    deviceHash: DEVICE,
    limits: LIMITS,
    supportUntil: new Date(base + 365 * DAY).toISOString(),
    now,
    ...over,
  }) as string;

describe("Licencia de pago único (versión 3)", () => {
  it("el emisor y la API firman exactamente los mismos bytes", () => {
    const claims: PerpetualClaims = {
      version: 3,
      tenantId: TENANT,
      deviceHash: DEVICE,
      installationId: "inst-1",
      issuedAt: new Date(base).toISOString(),
      supportUntil: new Date(base + DAY).toISOString(),
      limits: LIMITS,
      status: "active",
    };
    expect(perpetualPayload(claims)).toBe(licensePayload(claims));
  });

  it("una instalación nueva vende 7 días, luego queda en solo lectura y se activa sin internet", () => {
    // Decisión 2 de DECISIONES_LICENCIAS_28NOV.md: 7 días gratis y luego licencia.
    let t = base;
    const f = fixture(() => t);
    try {
      expect(f.license.state()).toMatchObject({ mode: "write", reason: "trial" });
      t = base + 8 * DAY;
      expect(f.license.state()).toMatchObject({
        mode: "read-only",
        reason: "trial-expired",
      });
      const state = f.license.activate(issue());
      expect(state).toMatchObject({
        mode: "write",
        reason: "active",
        perpetual: true,
        support: "active",
        limits: LIMITS,
      });
      expect(f.license.canWrite()).toBe(true);
    } finally {
      f.cleanup();
    }
  });

  it("acepta el texto base64url o el JSON y rechaza basura, otra clave, otro equipo y otra empresa", () => {
    const f = fixture();
    try {
      const text = issue();
      expect(() => f.license.activate(JSON.stringify({ x: 1 }))).toThrow();
      expect(() => f.license.activate("no-es-licencia")).toThrow();
      expect(() => f.license.activate(12 as unknown)).toThrow();
      expect(() => f.license.activate(issue({}, privatePem(other)))).toThrow(
        /inválid/,
      );
      expect(() =>
        f.license.activate(issue({ deviceHash: "c".repeat(64) })),
      ).toThrow(/inválid/);
      expect(() =>
        f.license.activate(
          issue({ tenantId: "00000000-0000-0000-0000-00000000000a" }),
        ),
      ).toThrow(/inválid/);
      expect(() =>
        f.license.activate(issue({ installationId: "inst-2" })),
      ).toThrow(/inválid/);
      // El JSON directo también vale (además del texto base64url).
      expect(
        f.license.activate(Buffer.from(text, "base64url").toString("utf8"))
          .mode,
      ).toBe("write");
    } finally {
      f.cleanup();
    }
  });

  it("no se puede alterar el plan ni los límites sin romper la firma", () => {
    const f = fixture();
    try {
      const signed = JSON.parse(
        Buffer.from(issue(), "base64url").toString("utf8"),
      );
      signed.claims.limits.boxes = 99;
      expect(() => f.license.activate(JSON.stringify(signed))).toThrow(
        /inválid/,
      );
      const longer = JSON.parse(
        Buffer.from(issue(), "base64url").toString("utf8"),
      );
      longer.claims.supportUntil = new Date(base + 9999 * DAY).toISOString();
      expect(() => f.license.activate(JSON.stringify(longer))).toThrow(
        /inválid/,
      );
    } finally {
      f.cleanup();
    }
  });

  it("el soporte vence al año pero la caja NO se bloquea", () => {
    let now = base;
    const f = fixture(() => now);
    try {
      f.license.activate(issue());
      now = base + 340 * DAY;
      expect(f.license.state()).toMatchObject({
        mode: "write",
        support: "expiring",
      });
      now = base + 366 * DAY;
      expect(f.license.state()).toMatchObject({
        mode: "write",
        reason: "active",
        support: "expired",
      });
      now = base + 5 * 365 * DAY;
      expect(f.license.state().mode).toBe("write");
      expect(f.license.canWrite()).toBe(true);
    } finally {
      f.cleanup();
    }
  });

  it("un reloj atrasado no bloquea la caja de una licencia de pago único", () => {
    let now = base;
    const f = fixture(() => now);
    try {
      f.license.activate(issue());
      now = base + 10 * DAY;
      f.license.state();
      now = base - 30 * DAY;
      expect(f.license.state().mode).toBe("write");
    } finally {
      f.cleanup();
    }
  });

  it("una licencia revocada deja solo lectura y una más nueva la repone", () => {
    const f = fixture();
    try {
      f.license.activate(issue());
      f.license.activate(
        issue({ revoked: true }, privatePem(keys), base + 1000),
      );
      expect(f.license.state()).toMatchObject({
        mode: "read-only",
        reason: "revoked",
      });
      expect(f.license.canWrite()).toBe(false);
      f.license.activate(issue({}, privatePem(keys), base + 2000));
      expect(f.license.state().mode).toBe("write");
      // Pegar una vieja (anterior a la última) no la deshace.
      expect(() =>
        f.license.activate(issue({}, privatePem(keys), base + 500)),
      ).toThrow(/más reciente/);
    } finally {
      f.cleanup();
    }
  });

  it("la API acepta la activación en solo lectura, no pide credenciales y no filtra secretos", () => {
    // Prueba vencida (día 8 sin licencia): solo lectura.
    let t = base;
    const f = fixture(() => t);
    f.license.state();
    t = base + 8 * DAY;
    try {
      const id = localLicenseHttp(
        "GET",
        "/api/local-license/identity",
        f.license,
      );
      expect(id).toEqual({
        status: 200,
        body: {
          installationId: "inst-1",
          tenantId: TENANT,
          deviceHash: DEVICE,
        },
      });
      // Ventas bloqueadas antes de activar.
      expect(localLicenseHttp("POST", "/api/sales", f.license, {}).status).toBe(
        423,
      );
      const bad = localLicenseHttp(
        "POST",
        "/api/local-license/activate",
        f.license,
        { license: "x" },
      );
      expect(bad.status).toBe(400);
      expect(JSON.stringify(bad.body)).not.toMatch(/stack|at |Error:/);
      const ok = localLicenseHttp(
        "POST",
        "/api/local-license/activate",
        f.license,
        { license: issue() },
      );
      expect(ok.status).toBe(200);
      expect(localLicenseHttp("POST", "/api/sales", f.license, {}).status).toBe(
        0,
      );
      // Con mayúsculas o barras repetidas tampoco se salta ni se rompe.
      expect(
        localLicenseHttp("GET", "//API/Local-License/Status", f.license).status,
      ).toBe(200);
    } finally {
      f.cleanup();
    }
  });

  it("el emisor valida sus datos antes de firmar", () => {
    expect(() => issue({ deviceHash: "corto" })).toThrow();
    expect(() =>
      issue({ limits: { branches: 0, boxes: 1, users: 1 } }),
    ).toThrow(/branches/);
    expect(() =>
      issue({ limits: { branches: 1, boxes: 1.5, users: 1 } }),
    ).toThrow(/boxes/);
    expect(() => issue({ supportUntil: "2020-01-01" })).toThrow(/futura/);
    const rsa = generateKeyPairSync("rsa", { modulusLength: 2048 })
      .privateKey.export({ type: "pkcs8", format: "pem" })
      .toString();
    expect(() => issue({}, rsa)).toThrow(/Ed25519/);
  });
});
