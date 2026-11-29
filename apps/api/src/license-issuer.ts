import { HttpException, Inject, Injectable } from "@nestjs/common";
import { createHash, randomBytes, randomUUID, verify } from "node:crypto";
import { LICENSE_SIGNER, type LicenseSigner } from "./license-signer";
import {
  KID_PATTERN,
  LicenseKeyConfigError,
  UnknownLicenseKeyError,
  loadTrustedLicenseKeys,
  trustedKeyFor,
  type TrustedLicenseKey,
} from "./license-trust-keys";
import { licensePayload, type PerpetualClaims } from "./local-license";
import { RegistrationService } from "./registration";

/**
 * Servicio emisor de licencias (paso 2 de DISENO_SERVIDOR_LICENCIAS.md). Arma las licencias v3,
 * las firma con un `LicenseSigner` inyectable y registra cada emisión en IssuedLicense (sólo
 * inserción). No guarda el texto de la licencia ni claves; sólo su sha256. No toca dinero ni
 * precios: el operador confirma el pago fuera del sistema y aquí sólo queda su referencia.
 */
export const PLATFORM_SCOPE = "00000000-0000-0000-0000-000000000000";
const DAY = 86400000;
/** Tope del soporte total desde hoy (mismo criterio que el alta). */
const MAX_SUPPORT_MS = 5 * 366 * DAY;
/** Huella (sha256 del SPKI) de la clave de pruebas del CI: jamás puede firmar en producción. */
export const CI_TEST_KEY_FINGERPRINT = "991d29f175e807822adaa3ebcc230071f5991722a547883a4a189f2e90b6e4ff";

/** Límites de cada plan instalado (PRECIOS_INSTALADO_23NOV.md, sólo capacidad; el precio no vive aquí). */
export const LICENSE_PLANS = {
  autoservicio: { branches: 1, boxes: 1, users: 2 },
  basico: { branches: 1, boxes: 2, users: 3 },
  pro: { branches: 2, boxes: 6, users: 10 },
  premium: { branches: 5, boxes: 20, users: 30 },
} as const;
export type LicensePlan = keyof typeof LICENSE_PLANS;
export type Limits = PerpetualClaims["limits"];
export type LicenseOperation = "emision" | "renovacion" | "mejora" | "reemision" | "revocacion";

export const sha256Hex = (value: string) => createHash("sha256").update(value).digest("hex");
const SIGNATURE = /^[A-Za-z0-9_-]{86}$/;

/** Orden fijo de las claves de claims: el texto entregado es reproducible byte a byte. */
export function buildClaims(input: {
  tenantId: string;
  deviceHash: string;
  installationId: string;
  issuedAt: Date;
  supportUntil: Date;
  limits: Limits;
  status: "active" | "revoked";
}): PerpetualClaims {
  return {
    version: 3,
    tenantId: input.tenantId,
    deviceHash: input.deviceHash,
    installationId: input.installationId,
    issuedAt: input.issuedAt.toISOString(),
    supportUntil: input.supportUntil.toISOString(),
    limits: { branches: input.limits.branches, boxes: input.limits.boxes, users: input.limits.users },
    status: input.status,
  };
}
/** Texto que se pega en Ajustes → Licencia: base64url del JSON. `kid` va fuera de `claims` y sin firmar (sólo auditoría). */
export function encodeLicense(claims: PerpetualClaims, signature: string, kid: string) {
  return Buffer.from(JSON.stringify({ claims, signature, kid })).toString("base64url");
}
export const addOneYear = (from: Date) => {
  const out = new Date(from);
  out.setUTCFullYear(out.getUTCFullYear() + 1);
  return out;
};

const fail = (status: number, message: string) => new HttpException(message, status);

export type IssueResult = {
  replayed: boolean;
  installationId: string;
  operation: LicenseOperation;
  issuedAt: string;
  supportUntil: string;
  limits: Limits;
  status: "active" | "revoked";
  kid: string;
  sha256: string;
  /** Sólo en la respuesta que firma; una repetición idempotente no lo trae (no se guarda). */
  licenseText?: string;
  renewToken?: string;
};

type Tx = any;

@Injectable()
export class LicenseIssuerService {
  constructor(
    @Inject(RegistrationService) private readonly registration: RegistrationService,
    @Inject(LICENSE_SIGNER) private readonly signer: LicenseSigner,
  ) {}
  private get db(): any {
    return this.registration.db;
  }

  private trustedKeys() {
    try {
      return loadTrustedLicenseKeys();
    } catch (error) {
      if (error instanceof LicenseKeyConfigError) throw fail(503, "Las claves de confianza de licencias no están bien configuradas.");
      throw error;
    }
  }

  /** Pide la firma y la comprueba contra la clave pública de confianza de ese kid antes de aceptarla. */
  private async signChecked(claims: PerpetualClaims) {
    const payload = licensePayload(claims);
    let result;
    try {
      result = await this.signer.sign(payload);
    } catch (error) {
      if (error instanceof HttpException) throw error;
      // Nunca se registra el detalle: podría arrastrar material del servicio de firma.
      console.error("[licencias] el servicio de firma no respondió");
      throw fail(503, "No se pudo firmar la licencia; no se emitió nada.");
    }
    const { kid, signature } = result ?? ({} as Partial<typeof result>);
    let key: TrustedLicenseKey;
    try {
      key = trustedKeyFor(this.trustedKeys(), kid);
    } catch (error) {
      if (error instanceof UnknownLicenseKeyError) throw fail(503, "La clave de firma no es de confianza; no se emitió nada.");
      throw error;
    }
    if (typeof signature !== "string" || !SIGNATURE.test(signature) ||
      !verify(null, Buffer.from(payload), key.publicKey, Buffer.from(signature, "base64url")))
      throw fail(502, "La firma devuelta no es válida; no se emitió nada.");
    if (process.env.NODE_ENV === "production" && key.fingerprint === CI_TEST_KEY_FINGERPRINT)
      throw fail(503, "La clave de pruebas no puede firmar en producción.");
    return { kid: kid as string, signature, key };
  }

  /** La fila de LicenseSigningKey debe existir (FK) y estar activa para firmar. */
  private async ensureSigningKey(tx: Tx, key: TrustedLicenseKey) {
    const existing = await tx.licenseSigningKey.findUnique({ where: { kid: key.kid } });
    if (!existing) {
      await tx.licenseSigningKey.create({
        data: { kid: key.kid, tenantId: PLATFORM_SCOPE, publicKeyPem: key.publicKeyPem, fingerprint: key.fingerprint },
      });
      return;
    }
    if (existing.fingerprint !== key.fingerprint)
      throw fail(409, "La clave registrada con ese kid no coincide con la de confianza.");
    if (existing.state !== "active") throw fail(409, `La clave de firma está en estado «${existing.state}».`);
  }

  private async lock(tx: Tx, installationId: string) {
    await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtext(${`license:${installationId}`}))::text`;
  }

  private async lastIssued(tx: Tx, installationRef: string) {
    return tx.issuedLicense.findFirst({ where: { installationRef }, orderBy: { issuedAt: "desc" } });
  }

  private async replay(tx: Tx, operationId: string, expect: { operation: LicenseOperation; installationId: string }) {
    const prior = await tx.issuedLicense.findUnique({ where: { operationId }, include: { installation: true } });
    if (!prior) return undefined;
    if (prior.operation !== expect.operation || prior.installation.installationId !== expect.installationId)
      throw fail(409, "Esa operación ya se registró con otros datos.");
    return this.toResult(prior, expect.installationId, true);
  }

  private toResult(row: any, installationId: string, replayed: boolean): IssueResult {
    return {
      replayed, installationId, operation: row.operation, issuedAt: row.issuedAt.toISOString(),
      supportUntil: row.supportUntil.toISOString(), limits: { branches: row.branches, boxes: row.boxes, users: row.users },
      status: row.status, kid: row.kid, sha256: row.sha256,
    };
  }

  /** Firma y registra una licencia nueva para la instalación (dentro de la transacción y con el candado tomado). */
  private async issue(tx: Tx, a: {
    installation: { id: string; installationId: string; deviceHash: string };
    customerTenantId: string;
    operation: LicenseOperation;
    operationId: string;
    operator: string;
    reason?: string;
    limits: Limits;
    status: "active" | "revoked";
    supportUntil: (issuedAt: Date) => Date;
    last?: { issuedAt: Date };
    now?: Date;
  }): Promise<IssueResult> {
    // issuedAt estrictamente mayor al de la última licencia de esta instalación (el cliente rechaza lo contrario).
    const clock = (a.now ?? new Date()).getTime();
    const issuedAt = new Date(Math.max(clock, (a.last?.issuedAt.getTime() ?? 0) + 1));
    const supportUntil = a.supportUntil(issuedAt);
    const claims = buildClaims({
      tenantId: a.customerTenantId, deviceHash: a.installation.deviceHash, installationId: a.installation.installationId,
      issuedAt, supportUntil, limits: a.limits, status: a.status,
    });
    const { kid, signature, key } = await this.signChecked(claims);
    await this.ensureSigningKey(tx, key);
    const text = encodeLicense(claims, signature, kid);
    const sha256 = sha256Hex(text);
    await tx.issuedLicense.create({
      data: {
        id: randomUUID(), tenantId: PLATFORM_SCOPE, installationRef: a.installation.id, kid, issuedAt, supportUntil,
        branches: a.limits.branches, boxes: a.limits.boxes, users: a.limits.users, status: a.status,
        operation: a.operation, operationId: a.operationId, operator: a.operator, reason: a.reason ?? null, sha256,
      },
    });
    return {
      replayed: false, installationId: a.installation.installationId, operation: a.operation, issuedAt: claims.issuedAt,
      supportUntil: claims.supportUntil, limits: claims.limits, status: a.status, kid, sha256, licenseText: text,
    };
  }

  private async run<T>(work: (tx: Tx) => Promise<T>): Promise<T> {
    // La firma se pide dentro de la transacción para que el orden de issuedAt quede serializado por instalación.
    return this.db.$transaction(work, { timeout: 20000, maxWait: 5000 });
  }

  async createCustomer(input: { name: string; contact?: string; notes?: string }) {
    const row = await this.db.licenseCustomer.create({
      data: { id: randomUUID(), tenantId: PLATFORM_SCOPE, customerTenantId: randomUUID(), name: input.name, contact: input.contact ?? null, notes: input.notes ?? null },
    });
    return this.customerView(row);
  }
  private customerView(row: any) {
    return { id: row.id, customerTenantId: row.customerTenantId, name: row.name, contact: row.contact, notes: row.notes, createdAt: row.createdAt };
  }
  async listCustomers() {
    const rows = await this.db.licenseCustomer.findMany({ orderBy: { createdAt: "desc" }, take: 500 });
    return rows.map((r: any) => this.customerView(r));
  }

  /** Alta: instalación nueva con su primera licencia. Devuelve el token de renovación UNA vez. */
  async emit(input: {
    operationId: string; operator: string; customerId: string; installationId: string; deviceHash: string;
    limits: Limits; supportUntil?: Date;
  }): Promise<IssueResult> {
    return this.run(async (tx) => {
      await this.lock(tx, input.installationId);
      const prior = await this.replay(tx, input.operationId, { operation: "emision", installationId: input.installationId });
      if (prior) return prior;
      const customer = await tx.licenseCustomer.findUnique({ where: { id: input.customerId } });
      if (!customer) throw fail(404, "Cliente no encontrado.");
      let installation = await tx.licenseInstallation.findUnique({ where: { installationId: input.installationId } });
      let renewToken: string | undefined;
      if (installation) {
        if (installation.customerId !== customer.id) throw fail(409, "Esa instalación pertenece a otro cliente.");
        if (installation.deviceHash !== input.deviceHash) throw fail(409, "Esa instalación ya está registrada con otra huella de equipo.");
        if (await this.lastIssued(tx, installation.id))
          throw fail(409, "Esa instalación ya tiene licencia: usa renovar, mejorar, reemitir o revocar.");
      } else {
        renewToken = randomBytes(32).toString("hex");
        installation = await tx.licenseInstallation.create({
          data: { id: randomUUID(), tenantId: PLATFORM_SCOPE, customerId: customer.id, installationId: input.installationId, deviceHash: input.deviceHash, renewTokenHash: sha256Hex(renewToken) },
        });
      }
      const result = await this.issue(tx, {
        installation, customerTenantId: customer.customerTenantId, operation: "emision", operationId: input.operationId,
        operator: input.operator, limits: input.limits, status: "active",
        supportUntil: (issuedAt) => {
          const until = input.supportUntil ?? addOneYear(issuedAt);
          if (until.getTime() <= issuedAt.getTime() + DAY) throw fail(400, "El soporte debe vencer al menos un día después de emitir.");
          if (until.getTime() > issuedAt.getTime() + MAX_SUPPORT_MS) throw fail(400, "El soporte no puede pasar de 5 años.");
          return until;
        },
      });
      return renewToken ? { ...result, renewToken } : result;
    });
  }

  private async existing(tx: Tx, installationId: string) {
    const installation = await tx.licenseInstallation.findUnique({ where: { installationId }, include: { customer: true } });
    if (!installation) throw fail(404, "Instalación no encontrada.");
    const last = await this.lastIssued(tx, installation.id);
    if (!last) throw fail(409, "Esa instalación aún no tiene licencia emitida.");
    return { installation, customer: installation.customer, last };
  }
  private lastLimits = (last: any): Limits => ({ branches: last.branches, boxes: last.boxes, users: last.users });

  /** Operaciones sobre una instalación con licencia: renovar soporte, mejorar plan, reemitir o revocar. */
  async change(installationId: string, op:
    | { kind: "renovacion"; operationId: string; operator: string; reason: string; reference?: string }
    | { kind: "mejora"; operationId: string; operator: string; reason: string; limits: Limits; reference?: string }
    | { kind: "reemision"; operationId: string; operator: string; reason?: string }
    | { kind: "revocacion"; operationId: string; operator: string; reason: string },
  ): Promise<IssueResult> {
    return this.run(async (tx) => {
      await this.lock(tx, installationId);
      const prior = await this.replay(tx, op.operationId, { operation: op.kind, installationId });
      if (prior) return prior;
      const { installation, customer, last } = await this.existing(tx, installationId);
      const base = {
        installation, customerTenantId: customer.customerTenantId, operation: op.kind as LicenseOperation,
        operationId: op.operationId, operator: op.operator, reason: op.reason, last,
      };
      const limits = this.lastLimits(last);
      const now = Date.now();
      if (op.kind !== "revocacion" && op.kind !== "reemision" && op.reference) {
        // Una referencia de pago sirve una sola vez por cliente (el motivo guarda «Pago confirmado: <referencia>»).
        // Se consulta dentro del candado de la instalación; sin migración ni índice nuevo.
        const used = await tx.issuedLicense.findFirst({
          where: {
            reason: { equals: op.reason, mode: "insensitive" },
            operation: { in: ["renovacion", "mejora"] },
            installation: { customerId: customer.id },
          },
          select: { id: true },
        });
        if (used) throw fail(409, "Esa referencia de pago ya se usó para este cliente.");
      }
      if (op.kind === "revocacion") {
        if (last.status === "revoked") throw fail(409, "La licencia de esta instalación ya está revocada.");
        // El cliente exige supportUntil > issuedAt: si el soporte ya venció se usa un día después (la revocada es sólo lectura).
        return this.issue(tx, { ...base, limits, status: "revoked",
          supportUntil: (issuedAt) => new Date(Math.max(last.supportUntil.getTime(), issuedAt.getTime() + DAY)) });
      }
      if (last.status === "revoked")
        throw fail(409, "La licencia está revocada: no se puede renovar, mejorar ni reemitir. Si fue un error, consulta con la dueña.");
      if (op.kind === "renovacion") {
        // Desde el vencimiento si renovó a tiempo; desde hoy si ya había vencido.
        const from = new Date(Math.max(now, last.supportUntil.getTime()));
        return this.issue(tx, { ...base, limits, status: "active", supportUntil: (issuedAt) => {
          const until = addOneYear(from);
          if (until.getTime() > issuedAt.getTime() + MAX_SUPPORT_MS)
            throw fail(409, "El soporte total no puede pasar de 5 años desde hoy.");
          return until;
        } });
      }
      // Mejorar y reemitir conservan la fecha de soporte; con soporte vencido el cliente rechazaría la licencia.
      if (last.supportUntil.getTime() <= now + DAY)
        throw fail(409, "El soporte venció o vence en menos de un día: renueva el soporte primero.");
      if (op.kind === "mejora") {
        const more = (["branches", "boxes", "users"] as const).some((k) => op.limits[k] > limits[k]);
        const less = (["branches", "boxes", "users"] as const).some((k) => op.limits[k] < limits[k]);
        if (!more || less) throw fail(409, "Una mejora sube la capacidad sin bajar ninguna. Para bajar de plan, consulta con la dueña.");
        return this.issue(tx, { ...base, limits: op.limits, status: "active", supportUntil: () => last.supportUntil });
      }
      return this.issue(tx, { ...base, limits, status: "active", supportUntil: () => last.supportUntil });
    });
  }

  /** Cambia el token de renovación de la instalación; el anterior deja de servir. Se muestra UNA vez. */
  async rotateRenewToken(installationId: string) {
    const token = randomBytes(32).toString("hex");
    const result = await this.db.licenseInstallation.updateMany({ where: { installationId }, data: { renewTokenHash: sha256Hex(token) } });
    if (result.count !== 1) throw fail(404, "Instalación no encontrada.");
    return { installationId, renewToken: token };
  }

  async list(options: { expiringDays?: number } = {}) {
    const rows: any[] = await this.db.$queryRaw`
      SELECT c.id AS "customerId", c.name AS "customerName", c."customerTenantId", i."installationId", i."deviceHash", i."lastSeenAt",
        l."issuedAt", l."supportUntil", l.branches, l.boxes, l.users, l.status, l.operation, l.kid
      FROM "LicenseInstallation" i
      JOIN "LicenseCustomer" c ON c.id = i."customerId"
      LEFT JOIN LATERAL (SELECT * FROM "IssuedLicense" x WHERE x."installationRef" = i.id ORDER BY x."issuedAt" DESC LIMIT 1) l ON true
      ORDER BY l."supportUntil" ASC NULLS LAST, c.name ASC LIMIT 1000`;
    const now = Date.now();
    const view = rows.map((r) => ({
      customerId: r.customerId, customerName: r.customerName, customerTenantId: r.customerTenantId,
      installationId: r.installationId, deviceHash: r.deviceHash, lastSeenAt: r.lastSeenAt,
      license: r.issuedAt ? {
        issuedAt: r.issuedAt, supportUntil: r.supportUntil, status: r.status, operation: r.operation, kid: r.kid,
        limits: { branches: r.branches, boxes: r.boxes, users: r.users },
        supportDaysLeft: Math.ceil((new Date(r.supportUntil).getTime() - now) / DAY),
      } : null,
    }));
    return options.expiringDays === undefined ? view
      : view.filter((r) => r.license && r.license.status === "active" && r.license.supportDaysLeft <= options.expiringDays!);
  }

  async history(installationId: string) {
    const installation = await this.db.licenseInstallation.findUnique({ where: { installationId } });
    if (!installation) throw fail(404, "Instalación no encontrada.");
    const rows = await this.db.issuedLicense.findMany({ where: { installationRef: installation.id }, orderBy: { issuedAt: "desc" }, take: 200 });
    return rows.map((r: any) => ({
      id: r.id, operation: r.operation, status: r.status, issuedAt: r.issuedAt, supportUntil: r.supportUntil,
      limits: { branches: r.branches, boxes: r.boxes, users: r.users }, operator: r.operator, reason: r.reason, kid: r.kid, sha256: r.sha256,
    }));
  }

  async keys() {
    const trusted = this.trustedKeys();
    const rows = await this.db.licenseSigningKey.findMany({ orderBy: { createdAt: "asc" } });
    const byKid = new Map<string, any>(rows.map((r: any) => [r.kid, r]));
    const kids = new Set<string>([...trusted.keys(), ...byKid.keys()]);
    return [...kids].filter((kid) => KID_PATTERN.test(kid)).map((kid) => ({
      kid,
      fingerprint: trusted.get(kid)?.fingerprint ?? byKid.get(kid)?.fingerprint,
      state: byKid.get(kid)?.state ?? "sin-usar",
      trusted: trusted.has(kid),
    }));
  }

  // ---- Lado cliente (POST /license/renew y /license/trial) ----

  /** Datos mínimos para autenticar la renovación; undefined si la instalación no existe. */
  async renewalIdentity(installationId: string) {
    const row = await this.db.licenseInstallation.findUnique({ where: { installationId }, include: { customer: true } });
    if (!row) return undefined;
    return { id: row.id, deviceHash: row.deviceHash, renewTokenHash: row.renewTokenHash as string | null,
      customerTenantId: row.customer.customerTenantId as string, installationId: row.installationId };
  }

  /**
   * La última licencia emitida, rearmada y vuelta a firmar (el texto no se guarda). Ed25519 es
   * determinista: debe dar exactamente el sha256 registrado; si no (otra clave, otra huella), no se
   * entrega nada y se pide reemitir. Si el servicio de firma o la base fallan, el error sube y el
   * cliente conserva lo que ya tiene: una caída del servidor jamás produce una licencia revocada.
   */
  async currentLicense(identity: NonNullable<Awaited<ReturnType<LicenseIssuerService["renewalIdentity"]>>>) {
    const last = await this.lastIssued(this.db, identity.id);
    if (!last) throw fail(404, "Esa instalación aún no tiene licencia emitida.");
    const claims = buildClaims({
      tenantId: identity.customerTenantId, deviceHash: identity.deviceHash, installationId: identity.installationId,
      issuedAt: last.issuedAt, supportUntil: last.supportUntil, limits: this.lastLimits(last), status: last.status,
    });
    const { kid, signature } = await this.signChecked(claims);
    if (kid !== last.kid || sha256Hex(encodeLicense(claims, signature, kid)) !== last.sha256)
      throw fail(409, "La licencia emitida no se puede reconstruir; el operador debe reemitirla.");
    await this.db.licenseInstallation.update({ where: { id: identity.id }, data: { lastSeenAt: new Date() } }).catch(() => undefined);
    return { claims, signature, kid };
  }

  /** Registro central de la prueba por equipo: gana la fecha más antigua; nunca reinicia el plazo. */
  async registerTrial(input: { installationId: string; deviceHash: string; startedAt?: Date }) {
    const now = new Date();
    const claimed = input.startedAt && input.startedAt.getTime() <= now.getTime() ? input.startedAt : now;
    const first = new Date(Math.max(claimed.getTime(), now.getTime() - 30 * DAY));
    const rows: { firstSeenAt: Date }[] = await this.db.$queryRaw`
      INSERT INTO "LicenseTrialRegistry" (id, "tenantId", "deviceHash", "installationId", "firstSeenAt", "lastSeenAt")
      VALUES (${randomUUID()}::uuid, ${PLATFORM_SCOPE}::uuid, ${input.deviceHash}, ${input.installationId}, ${first}, ${now})
      ON CONFLICT ("deviceHash") DO UPDATE SET
        "firstSeenAt" = LEAST("LicenseTrialRegistry"."firstSeenAt", EXCLUDED."firstSeenAt"),
        "lastSeenAt" = GREATEST("LicenseTrialRegistry"."lastSeenAt", EXCLUDED."lastSeenAt"),
        "contacts" = "LicenseTrialRegistry"."contacts" + 1
      RETURNING "firstSeenAt"`;
    return { startedAt: rows[0].firstSeenAt.toISOString() };
  }
}
