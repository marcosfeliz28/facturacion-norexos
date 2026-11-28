import { describe, expect, it } from "vitest";
import { generateKeyPairSync } from "node:crypto";
import {
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
  existsSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  LocalLicense,
  licenseDeviceMessage,
  localLicenseHttp,
} from "../apps/api/src/local-license";
// @ts-expect-error módulo .mjs de herramientas sin tipos
import {
  emitLicense,
  respaldarRegistro,
} from "../instalador/tools/licencia-emitir.mjs";

const keys = generateKeyPairSync("ed25519");
const publicKey = keys.publicKey
  .export({ type: "spki", format: "pem" })
  .toString();
const privatePem = keys.privateKey
  .export({ type: "pkcs8", format: "pem" })
  .toString();
const base = Date.parse("2026-11-23T12:00:00Z");
const DAY = 86400000;
const TENANT = "00000000-0000-0000-0000-000000000009";
const DISCO_ORIGEN = "a".repeat(64);
const OTRA_PC = "c".repeat(64);
const LIMITS = { branches: 1, boxes: 3, users: 10 };

function licenciaPara(deviceHash: string) {
  return emitLicense({
    privateKeyPem: privatePem,
    installationId: "inst-1",
    tenantId: TENANT,
    deviceHash,
    limits: LIMITS,
    supportUntil: new Date(base + 365 * DAY).toISOString(),
    now: base,
  }) as string;
}

/** Simula el disco original instalado y luego copiado a otra PC (mismo directorio de datos). */
function discoCopiado() {
  const dir = mkdtempSync(join(tmpdir(), "huella-"));
  const now = () => base + DAY;
  const origen = new LocalLicense({
    directory: dir,
    publicKey,
    installationId: "inst-1",
    tenantId: TENANT,
    deviceHash: DISCO_ORIGEN,
    now,
  });
  origen.activate(licenciaPara(DISCO_ORIGEN));
  const copia = new LocalLicense({
    directory: dir,
    publicKey,
    installationId: "inst-1",
    tenantId: TENANT,
    deviceHash: OTRA_PC,
    now,
  });
  return {
    dir,
    now,
    origen,
    copia,
    cleanup: () => rmSync(dir, { recursive: true, force: true }),
  };
}

describe("Clonación de disco: huella distinta en pago único", () => {
  it("la copia sigue en escritura y marca fingerprintMismatch", () => {
    const d = discoCopiado();
    try {
      const estado = d.copia.state();
      expect(estado.mode).toBe("write");
      expect(estado.perpetual).toBe(true);
      expect(estado.fingerprintMismatch).toBe(true);
      expect(d.origen.state().fingerprintMismatch).toBeUndefined();
    } finally {
      d.cleanup();
    }
  });

  it("las ventas (sincronización) no se bloquean en la copia", () => {
    const d = discoCopiado();
    try {
      const decision = localLicenseHttp("POST", "/api/sales/sync", d.copia, {
        sales: [
          { offlineUuid: "v1", capturedAt: new Date(base + DAY).toISOString() },
        ],
      });
      expect(decision.status).toBe(0);
    } finally {
      d.cleanup();
    }
  });

  it("las altas se bloquean con aviso solo en la copia", () => {
    const d = discoCopiado();
    try {
      expect(licenseDeviceMessage(d.copia, base + DAY)).toMatch(/otro equipo/);
      expect(licenseDeviceMessage(d.origen, base + DAY)).toBeUndefined();
    } finally {
      d.cleanup();
    }
  });

  it("no se puede activar en la copia una licencia de otro equipo", () => {
    const d = discoCopiado();
    try {
      const dir2 = mkdtempSync(join(tmpdir(), "huella-b-"));
      const nueva = new LocalLicense({
        directory: dir2,
        publicKey,
        installationId: "inst-1",
        tenantId: TENANT,
        deviceHash: OTRA_PC,
        now: d.now,
      });
      expect(() => nueva.activate(licenciaPara(DISCO_ORIGEN))).toThrow();
      rmSync(dir2, { recursive: true, force: true });
    } finally {
      d.cleanup();
    }
  });

  it("una licencia alterada en disco sigue siendo inválida aunque sea la copia", () => {
    const d = discoCopiado();
    try {
      const ruta = join(d.dir, "license.json");
      const historial = JSON.parse(readFileSync(ruta, "utf8"));
      historial[0].claims.limits.users = 999;
      writeFileSync(ruta, JSON.stringify(historial));
      expect(d.copia.state().mode).toBe("read-only");
    } finally {
      d.cleanup();
    }
  });
});

describe("respaldar-registro del emisor", () => {
  it("copia el registro con fecha en el nombre y verifica el hash", () => {
    const dir = mkdtempSync(join(tmpdir(), "registro-"));
    try {
      const registro = join(dir, "licencias-emitidas.jsonl");
      writeFileSync(registro, '{"cliente":"A"}\n{"cliente":"B"}\n');
      const carpeta = join(dir, "respaldos");
      const { destino, sha256 } = respaldarRegistro({
        registro,
        carpeta,
        now: base,
      });
      expect(destino).toMatch(/licencias-emitidas-2026-11-23-120000\.jsonl$/);
      expect(existsSync(destino)).toBe(true);
      expect(sha256).toMatch(/^[0-9a-f]{64}$/);
      expect(readFileSync(destino, "utf8")).toBe(
        readFileSync(registro, "utf8"),
      );
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("falla si el registro no existe", () => {
    const dir = mkdtempSync(join(tmpdir(), "registro-"));
    try {
      expect(() =>
        respaldarRegistro({
          registro: join(dir, "no.jsonl"),
          carpeta: dir,
          now: base,
        }),
      ).toThrow(/No existe/);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
