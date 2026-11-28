import { describe, expect, it } from "vitest";
import { generateKeyPairSync } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  LICENSE_LIMIT_CODE,
  LocalLicense,
  licenseLimitMessage,
  localLicenseHttp,
  perpetualLimits,
} from "../apps/api/src/local-license";
import { enforceLicenseLimit } from "../apps/api/src/billing-plans";
// @ts-expect-error módulo .mjs de herramientas sin tipos
import { emitLicense } from "../instalador/tools/licencia-emitir.mjs";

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
const DEVICE = "b".repeat(64);
const LIMITS = { branches: 2, boxes: 3, users: 4 };

function fixture(now = () => base) {
  const dir = mkdtempSync(join(tmpdir(), "limites-licencia-"));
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
    cleanup: () => rmSync(dir, { recursive: true, force: true }),
  };
}

const issue = (over: Record<string, unknown> = {}) =>
  emitLicense({
    privateKeyPem: privatePem,
    installationId: "inst-1",
    tenantId: TENANT,
    deviceHash: DEVICE,
    limits: LIMITS,
    supportUntil: new Date(base + 365 * DAY).toISOString(),
    now: base,
    ...over,
  }) as string;

/** Uso simulado de la base: lo que devuelven los conteos reales de la API. */
function fakeDb(usage: { users: number; boxes: number; branches: string[] }) {
  return {
    user: { count: async () => usage.users },
    terminal: { count: async () => usage.boxes },
    branch: {
      findMany: async () => usage.branches.map((id) => ({ id })),
    },
  };
}

describe("límites de la licencia de pago único", () => {
  it("sin licencia v3 no hay límites y las altas no cambian", async () => {
    const f = fixture();
    try {
      expect(perpetualLimits(undefined)).toBeUndefined();
      expect(perpetualLimits(f.license)).toBeUndefined();
      await expect(
        enforceLicenseLimit(
          fakeDb({ users: 99, boxes: 99, branches: ["main", "a", "b", "c"] }),
          "users",
          undefined,
          undefined,
        ),
      ).resolves.toBeUndefined();
    } finally {
      f.cleanup();
    }
  });

  it("una licencia semanal (versión 2) no pone límites", () => {
    const f = fixture();
    try {
      const weekly = {
        claims: {
          version: 2,
          tenantId: TENANT,
          deviceHash: DEVICE,
          installationId: "inst-1",
          issuedAt: new Date(base).toISOString(),
          expiresAt: new Date(base + 7 * DAY).toISOString(),
          status: "active",
        },
        signature: "x",
      };
      expect(() => f.license.activate(weekly)).toThrow();
      expect(perpetualLimits(f.license)).toBeUndefined();
    } finally {
      f.cleanup();
    }
  });

  it("con licencia v3 activa expone los límites", () => {
    const f = fixture();
    try {
      f.license.activate(issue());
      expect(perpetualLimits(f.license)).toEqual(LIMITS);
    } finally {
      f.cleanup();
    }
  });

  it("dentro del límite pasa, justo en el límite pasa, sobre el límite responde 409 con código", async () => {
    const f = fixture();
    try {
      f.license.activate(issue());
      // Usuarios: 4 permitidos. Con 3 activos el cuarto cabe; con 4 no.
      await expect(
        enforceLicenseLimit(
          fakeDb({ users: 3, boxes: 0, branches: ["main"] }),
          "users",
          undefined,
          f.license,
        ),
      ).resolves.toBeUndefined();
      await expect(
        enforceLicenseLimit(
          fakeDb({ users: 4, boxes: 0, branches: ["main"] }),
          "users",
          undefined,
          f.license,
        ),
      ).rejects.toMatchObject({
        status: 409,
        response: {
          code: LICENSE_LIMIT_CODE,
          message: expect.stringContaining(
            "Tu licencia permite hasta 4 usuarios activos. Actualiza el plan",
          ),
        },
      });
      // Cajas: 3 permitidas.
      await expect(
        enforceLicenseLimit(
          fakeDb({ users: 0, boxes: 2, branches: ["main"] }),
          "boxes",
          undefined,
          f.license,
        ),
      ).resolves.toBeUndefined();
      await expect(
        enforceLicenseLimit(
          fakeDb({ users: 0, boxes: 3, branches: ["main"] }),
          "boxes",
          undefined,
          f.license,
        ),
      ).rejects.toMatchObject({
        status: 409,
        response: { code: LICENSE_LIMIT_CODE },
      });
      // Sucursales: 2 permitidas (la principal cuenta). Una nueva sobre 2 se bloquea.
      await expect(
        enforceLicenseLimit(
          fakeDb({ users: 0, boxes: 0, branches: ["main"] }),
          "branches",
          undefined,
          f.license,
        ),
      ).resolves.toBeUndefined();
      await expect(
        enforceLicenseLimit(
          fakeDb({ users: 0, boxes: 0, branches: ["main", "b"] }),
          "branches",
          undefined,
          f.license,
        ),
      ).rejects.toMatchObject({
        status: 409,
        response: { code: LICENSE_LIMIT_CODE },
      });
    } finally {
      f.cleanup();
    }
  });

  it("una sucursal ya existente no cuenta como alta nueva", async () => {
    const f = fixture();
    try {
      f.license.activate(issue());
      await expect(
        enforceLicenseLimit(
          fakeDb({ users: 0, boxes: 0, branches: ["main", "b"] }),
          "branches",
          "b",
          f.license,
        ),
      ).resolves.toBeUndefined();
    } finally {
      f.cleanup();
    }
  });

  it("sobre el límite con soporte vencido, la venta y el cierre siguen pasando", async () => {
    const f = fixture(() => base + 400 * DAY);
    try {
      f.license.activate(issue());
      const state = f.license.state();
      expect(state).toMatchObject({
        mode: "write",
        support: "expired",
        limits: LIMITS,
      });
      // Sobre todos los límites: solo las altas se frenan, nunca la caja.
      const over = fakeDb({
        users: 9,
        boxes: 9,
        branches: ["main", "a", "b", "c"],
      });
      expect(
        localLicenseHttp("POST", "/api/sales/sync", f.license, { sales: [] }),
      ).toEqual({ status: 0 });
      expect(
        localLicenseHttp("POST", "/api/cash/1/close", f.license, {}),
      ).toEqual({ status: 0 });
      expect(localLicenseHttp("POST", "/api/sales", f.license, {})).toEqual({
        status: 0,
      });
      await expect(
        enforceLicenseLimit(over, "users", undefined, f.license),
      ).rejects.toMatchObject({ status: 409 });
    } finally {
      f.cleanup();
    }
  });

  it("el mensaje usa singular cuando el límite es 1", () => {
    expect(
      licenseLimitMessage({ users: 1, boxes: 1, branches: 1 }, "users", 1),
    ).toBe(
      "Tu licencia permite hasta 1 usuario activo. Actualiza el plan o libera una que ya no uses.",
    );
    expect(
      licenseLimitMessage({ users: 1, boxes: 1, branches: 1 }, "boxes", 0),
    ).toBeUndefined();
    expect(licenseLimitMessage(undefined, "users", 999)).toBeUndefined();
  });
});
