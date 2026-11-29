import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { randomUUID } from "node:crypto";
import { LicenseIssuerService } from "../apps/api/src/license-issuer";
import { loadTrustedLicenseKeys } from "../apps/api/src/license-trust-keys";
import { LicenseClientController, PlatformLicensesController } from "../apps/api/src/platform-licenses";
import { EphemeralTestLicenseSigner } from "../apps/api/src/license-signer";

// Correcciones de los verificadores (L1 a L3) sin PostgreSQL: base en memoria que imita lo que usa el emisor.
const DAY = 86400000;
const signer = new EphemeralTestLicenseSigner("k-fix-1");
const CUSTOMER = { id: randomUUID(), customerTenantId: randomUUID() };
const OTHER_CUSTOMER = { id: randomUUID(), customerTenantId: randomUUID() };
let fp = "";

function fakeDb(rows: any[], installations: any[]) {
  const tx: any = {
    $queryRaw: async () => [],
    issuedLicense: {
      findUnique: async ({ where }: any) => rows.find((r) => r.operationId === where.operationId),
      findFirst: async ({ where }: any) => {
        if (where.installationRef)
          return rows.filter((r) => r.installationRef === where.installationRef).sort((a, b) => b.issuedAt - a.issuedAt)[0];
        return rows.find(
          (r) =>
            r.reason.toLowerCase() === where.reason.equals.toLowerCase() &&
            where.operation.in.includes(r.operation) &&
            installations.find((i) => i.id === r.installationRef)?.customerId === where.installation.customerId,
        );
      },
      create: async ({ data }: any) => {
        rows.push({ ...data, installation: installations.find((i) => i.id === data.installationRef) });
      },
    },
    licenseInstallation: {
      findUnique: async ({ where }: any) => {
        const i = installations.find((x) => x.installationId === where.installationId);
        return i && { ...i, customer: i.customerId === CUSTOMER.id ? CUSTOMER : OTHER_CUSTOMER };
      },
    },
    licenseSigningKey: { findUnique: async () => ({ fingerprint: fp, state: "active" }) },
  };
  return { $transaction: async (work: any) => work(tx) };
}

const seed = (installationId: string, customer: { id: string }, supportUntil: Date) => ({
  id: randomUUID(), installationId, customerId: customer.id, deviceHash: "a".repeat(64), supportUntil,
});
const lic = (inst: any, supportUntil: Date) => ({
  installationRef: inst.id, operationId: randomUUID(), operation: "emision", reason: "", issuedAt: new Date(Date.now() - DAY),
  supportUntil, branches: 1, boxes: 2, users: 3, status: "active", kid: "k-fix-1", sha256: "x",
});

describe("L1: referencia de pago única y tope de 5 años", () => {
  let rows: any[];
  let installs: any[];
  let svc: LicenseIssuerService;
  const old = process.env.LICENSE_TRUSTED_PUBLIC_KEYS;
  beforeEach(() => {
    process.env.LICENSE_TRUSTED_PUBLIC_KEYS = JSON.stringify({ "k-fix-1": signer.publicKeyPem });
    fp = loadTrustedLicenseKeys().get("k-fix-1")!.fingerprint;
    const soon = () => new Date(Date.now() + 100 * DAY);
    installs = [seed("inst-a", CUSTOMER, soon()), seed("inst-b", CUSTOMER, soon()), seed("inst-c", OTHER_CUSTOMER, soon())];
    rows = installs.map((i) => lic(i, i.supportUntil));
    svc = new LicenseIssuerService({ db: fakeDb(rows, installs) } as any, signer);
  });
  afterEach(() => {
    if (old === undefined) delete process.env.LICENSE_TRUSTED_PUBLIC_KEYS;
    else process.env.LICENSE_TRUSTED_PUBLIC_KEYS = old;
  });
  const renew = (inst: string, ref: string, operationId = randomUUID()) =>
    svc.change(inst, { kind: "renovacion", operationId, operator: "Ana", reason: `Pago confirmado: ${ref}`, reference: ref } as any);

  it("rechaza con 409 repetir la referencia en el mismo cliente (otra instalación o mejora) y la acepta en otro cliente", async () => {
    expect((await renew("inst-a", "TRF-1")).operation).toBe("renovacion");
    await expect(renew("inst-a", "TRF-1")).rejects.toMatchObject({ status: 409 });
    await expect(renew("inst-b", "trf-1")).rejects.toMatchObject({ status: 409 });
    await expect(
      svc.change("inst-b", {
        kind: "mejora", operationId: randomUUID(), operator: "Ana", reason: "Pago confirmado: TRF-1", reference: "TRF-1",
        limits: { branches: 2, boxes: 6, users: 10 },
      } as any),
    ).rejects.toMatchObject({ status: 409 });
    expect((await renew("inst-c", "TRF-1")).operation).toBe("renovacion");
  });

  it("la repetición idempotente de la misma operación no cuenta como referencia reutilizada", async () => {
    const id = randomUUID();
    const first = await renew("inst-a", "TRF-2", id);
    const again = await renew("inst-a", "TRF-2", id);
    expect(again.replayed).toBe(true);
    expect(again.sha256).toBe(first.sha256);
  });

  it("la renovación no deja el soporte total por encima de 5 años", async () => {
    installs[0].supportUntil = new Date(Date.now() + 4.8 * 365 * DAY);
    rows.length = 0;
    rows.push(lic(installs[0], installs[0].supportUntil));
    await expect(renew("inst-a", "TRF-3")).rejects.toMatchObject({ status: 409 });
  });
});

describe("L2 y L3: operadora y registro de prueba", () => {
  afterEach(() => vi.restoreAllMocks());
  const limits: any = { limited: () => false, assert: () => undefined };
  const req: any = { headers: {}, socket: { remoteAddress: "127.0.0.1" }, ip: "127.0.0.1" };

  it("la operadora con salto de línea o caracteres de control se rechaza (400) y el registro sale en una línea", async () => {
    const calls: any[] = [];
    const issuer: any = { change: async (...a: any[]) => { calls.push(a); return {}; } };
    const ctl = new PlatformLicensesController(issuer, limits);
    (ctl as any).authorize = () => undefined; // la credencial se prueba en otras pruebas; aquí se valida el cuerpo
    const log = vi.spyOn(console, "log").mockImplementation(() => undefined);
    const base = { operationId: randomUUID(), pagoConfirmado: true, referencia: "TRF-77" };
    for (const bad of ["Ana\n[plataforma] licencia REVOCADA x por root", "Ana\r\nroot", "Ana\u001b[31m", "A".repeat(81)])
      await expect(ctl.renew("inst-a", { ...base, operadora: bad }, req)).rejects.toMatchObject({ name: "ZodError" });
    expect(calls.length).toBe(0);
    await ctl.renew("inst-a", { ...base, operadora: "María Pérez (turno 2)" }, req);
    expect(calls.length).toBe(1);
    const out = log.mock.calls.flat().join("");
    expect(out).toContain("por María Pérez (turno 2)");
    expect(out.includes("\n") || out.includes("\r") || out.includes(String.fromCharCode(27))).toBe(false);
  });

  it("/license/trial rechaza huella, instalación y fecha de inicio inválidas o futuras", async () => {
    const seen: any[] = [];
    const ctl = new LicenseClientController({ registerTrial: async (i: any) => { seen.push(i); return { startedAt: "x" }; } } as any, limits);
    const ok = { installationId: "inst-1", tenantId: randomUUID(), deviceHash: "a".repeat(64) };
    const bad = [
      { ...ok, deviceHash: "a".repeat(63) }, { ...ok, deviceHash: "A".repeat(64) }, { ...ok, deviceHash: "g".repeat(64) },
      { ...ok, installationId: "inst 1\n" }, { ...ok, installationId: "x".repeat(201) }, { ...ok, tenantId: "no-uuid" },
      { ...ok, startedAt: new Date(Date.now() + 3 * DAY).toISOString() },
    ];
    for (const b of bad) await expect(ctl.trial(b, req)).rejects.toMatchObject({ name: "ZodError" });
    expect(seen.length).toBe(0);
    await ctl.trial({ ...ok, startedAt: new Date(Date.now() - 2 * DAY).toISOString() }, req);
    await ctl.trial(ok, req);
    expect(seen.length).toBe(2);
  });
});
