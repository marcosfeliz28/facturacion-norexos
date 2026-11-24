import { execFileSync } from "node:child_process";
import { createHash, createPublicKey, verify } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  writeFileSync,
} from "node:fs";
import { hostname } from "node:os";
import { join } from "node:path";

export type LicenseClaims = {
  version: 2;
  // CPC-9: la licencia va atada a la empresa y al equipo; copiar
  // state.json y license.json a otra PC no la reutiliza.
  tenantId: string;
  deviceHash: string;
  installationId: string;
  issuedAt: string;
  expiresAt: string;
  status: "active" | "unpaid";
};
/**
 * Licencia de pago único (versión 3, decisión de Marcos 23-nov): se activa una
 * sola vez, sin internet, y sirve para vender para siempre en este equipo. Lo que
 * vence al año es el soporte y las actualizaciones (`supportUntil`), nunca la caja.
 */
export type PerpetualClaims = {
  version: 3;
  tenantId: string;
  deviceHash: string;
  installationId: string;
  issuedAt: string;
  supportUntil: string;
  limits: { branches: number; boxes: number; users: number };
  // «revoked»: el emisor la anula (reembolso por fraude, equipo clonado).
  status: "active" | "revoked";
};
export type SignedLicense = {
  claims: LicenseClaims | PerpetualClaims;
  signature: string;
};
export type LicenseState = {
  mode: "write" | "read-only";
  reason: string;
  expiresAt?: string;
  // Solo licencia de pago único.
  perpetual?: true;
  support?: "active" | "expiring" | "expired";
  supportUntil?: string;
  limits?: PerpetualClaims["limits"];
  // Copia del disco a otra PC: la firma es válida pero la huella no. Solo frena altas.
  fingerprintMismatch?: true;
};
const DAY = 86400000;
const CLOCK_TOLERANCE = 5 * 60000;
// Una venta offline capturada bajo una licencia ya vencida se sigue pudiendo
// subir mientras esa licencia se conserve: se guardan por vigencia, no por número.
const HISTORY_DAYS = 90;
const DEFAULT_TENANT = "00000000-0000-0000-0000-000000000001";

/** Huella del equipo: id de la máquina del sistema operativo, con hash. */
export function deviceHash(): string {
  let machine = "";
  try {
    machine =
      process.platform === "win32"
        ? // shortcut: lee MachineGuid con reg.exe; sin probar fuera de Windows.
          (execFileSync(
            "reg",
            [
              "query",
              "HKLM\\SOFTWARE\\Microsoft\\Cryptography",
              "/v",
              "MachineGuid",
            ],
            { encoding: "utf8" },
          ).match(/MachineGuid\s+REG_SZ\s+(\S+)/)?.[1] ?? "")
        : readFileSync("/etc/machine-id", "utf8").trim();
  } catch {
    machine = "";
  }
  return createHash("sha256")
    .update(`nexora-device-v1|${machine || hostname()}`)
    .digest("hex");
}
// Fixed serialization; signing JSON with caller-selected key order is ambiguous.
export function licensePayload(c: LicenseClaims | PerpetualClaims) {
  if (c.version === 3)
    return JSON.stringify([
      "nexora-local-license",
      3,
      c.tenantId,
      c.deviceHash,
      c.installationId,
      c.issuedAt,
      c.supportUntil,
      c.limits.branches,
      c.limits.boxes,
      c.limits.users,
      c.status,
    ]);
  return JSON.stringify([
    "nexora-local-license",
    c.version,
    c.tenantId,
    c.deviceHash,
    c.installationId,
    c.issuedAt,
    c.expiresAt,
    c.status,
  ]);
}
function readJson(path: string): unknown {
  if (!existsSync(path)) return undefined;
  return JSON.parse(readFileSync(path, "utf8"));
}
function persist(path: string, value: unknown) {
  const temporary = path + ".new";
  writeFileSync(temporary, JSON.stringify(value), { mode: 0o600 });
  renameSync(temporary, path);
}
/** Separa las claves PEM de la configuración; si no hay ninguna bien formada, deja que createPublicKey falle. */
export function trustedKeys(input: string | string[]): string[] {
  const texts = Array.isArray(input) ? input : [input];
  const pems = texts.flatMap(
    (text) =>
      text.match(
        /-----BEGIN PUBLIC KEY-----[\s\S]*?-----END PUBLIC KEY-----/g,
      ) ?? [],
  );
  return pems.length ? pems : texts;
}
export class LocalLicense {
  private readonly tokenPath: string;
  private readonly clockPath: string;
  private readonly keys: ReturnType<typeof createPublicKey>[];
  constructor(
    private readonly options: {
      directory: string;
      /**
       * Una o más claves públicas Ed25519 de confianza (PEM). Varias permiten rotar
       * la clave de emisión sin dejar en solo lectura las licencias ya firmadas.
       */
      publicKey: string | string[];
      installationId: string;
      tenantId?: string;
      deviceHash?: string;
      now?: () => number;
    },
  ) {
    this.keys = trustedKeys(options.publicKey).map((pem) =>
      createPublicKey(pem),
    );
    if (this.keys.some((key) => key.asymmetricKeyType !== "ed25519"))
      throw new Error("La clave de licencia debe ser Ed25519.");
    mkdirSync(options.directory, { recursive: true, mode: 0o700 });
    this.tokenPath = join(options.directory, "license.json");
    this.clockPath = join(options.directory, "clock.json");
  }
  /** Vale si la firma la produjo alguna clave de confianza. */
  private verifies(payload: Buffer, signature: string) {
    const bytes = Buffer.from(signature, "base64url");
    return this.keys.some((key) => verify(null, payload, key, bytes));
  }
  // otroEquipo: al leer el historial guardado se acepta la huella de otra PC (clon del disco).
  private validate(value: unknown, otroEquipo = false): SignedLicense {
    if (!value || typeof value !== "object")
      throw new Error("Licencia inválida.");
    const { claims: any3, signature: signature3 } = value as SignedLicense;
    if (any3 && (any3 as { version?: unknown }).version === 3)
      return this.validatePerpetual(
        any3 as PerpetualClaims,
        signature3,
        value,
        otroEquipo,
      );
    const { claims: c, signature } = value as {
      claims: LicenseClaims;
      signature: string;
    };
    if (
      !c ||
      c.version !== 2 ||
      c.installationId !== this.options.installationId ||
      c.tenantId !== (this.options.tenantId ?? DEFAULT_TENANT) ||
      c.deviceHash !== (this.options.deviceHash ?? deviceHash()) ||
      !["active", "unpaid"].includes(c.status) ||
      typeof signature !== "string" ||
      ![c.issuedAt, c.expiresAt].every(
        (s) =>
          typeof s === "string" &&
          /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(s) &&
          new Date(s).toISOString() === s,
      )
    )
      throw new Error("Licencia inválida.");
    const issued = Date.parse(c.issuedAt),
      expires = Date.parse(c.expiresAt);
    if (
      expires <= issued ||
      expires - issued > 7 * DAY ||
      !/^[A-Za-z0-9_-]{86}$/.test(signature) ||
      !this.verifies(Buffer.from(licensePayload(c)), signature)
    )
      throw new Error("Firma o plazo de licencia inválido.");
    return value as SignedLicense;
  }
  private validatePerpetual(
    c: PerpetualClaims,
    signature: unknown,
    value: unknown,
    otroEquipo: boolean,
  ): SignedLicense {
    const isDate = (s: unknown) =>
      typeof s === "string" &&
      /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(s) &&
      new Date(s).toISOString() === s;
    const limit = (n: unknown) =>
      Number.isInteger(n) && (n as number) >= 1 && (n as number) <= 1000;
    if (
      c.installationId !== this.options.installationId ||
      c.tenantId !== (this.options.tenantId ?? DEFAULT_TENANT) ||
      (!otroEquipo &&
        c.deviceHash !== (this.options.deviceHash ?? deviceHash())) ||
      !["active", "revoked"].includes(c.status) ||
      typeof signature !== "string" ||
      !isDate(c.issuedAt) ||
      !isDate(c.supportUntil) ||
      Date.parse(c.supportUntil) <= Date.parse(c.issuedAt) ||
      !c.limits ||
      !limit(c.limits.branches) ||
      !limit(c.limits.boxes) ||
      !limit(c.limits.users) ||
      !/^[A-Za-z0-9_-]{86}$/.test(signature) ||
      !this.verifies(Buffer.from(licensePayload(c)), signature)
    )
      throw new Error("Firma o datos de licencia inválidos.");
    return value as SignedLicense;
  }
  private tokens(): SignedLicense[] {
    const raw = readJson(this.tokenPath);
    if (!raw) return [];
    if (!Array.isArray(raw)) throw new Error("Historial de licencia inválido.");
    return raw.map((item) => this.validate(item, true));
  }
  install(value: unknown) {
    const token = this.validate(value);
    const now = (this.options.now ?? Date.now)();
    // CPC-9: no se aplica el chequeo de reloj aquí. Una licencia firmada y más
    // nueva es la forma de salir de un reloj que estuvo adelantado.
    const history = this.tokens();
    if (history.length) {
      const oldClaims = history[history.length - 1].claims;
      if (Date.parse(token.claims.issuedAt) <= Date.parse(oldClaims.issuedAt))
        throw new Error("La renovación debe ser más reciente.");
    }
    if (Date.parse(token.claims.issuedAt) > now + CLOCK_TOLERANCE)
      throw new Error(
        "La licencia viene del futuro. Revisa la hora del equipo.",
      );
    const keepFrom = now - HISTORY_DAYS * DAY;
    if (token.claims.version === 2 && history.at(-1)?.claims.version === 3)
      throw new Error("Este equipo ya tiene licencia de pago único.");
    persist(
      this.tokenPath,
      // La licencia de pago único reemplaza todo el historial semanal.
      token.claims.version === 3
        ? [token]
        : [
            ...history.filter(
              ({ claims }) =>
                claims.version === 2 &&
                Date.parse(claims.expiresAt) >= keepFrom,
            ),
            token,
          ],
    );
    persist(this.clockPath, {
      lastSeen: Math.max(now, Date.parse(token.claims.issuedAt)),
    });
  }
  private advanceClock(now: number) {
    const old = readJson(this.clockPath) as { lastSeen?: number } | undefined;
    if (old && typeof old.lastSeen !== "number")
      throw new Error("Registro del reloj inválido.");
    if (old && now + CLOCK_TOLERANCE < old.lastSeen!) return false;
    if (!old || now > old.lastSeen! + 60000)
      persist(this.clockPath, { lastSeen: now });
    return true;
  }
  state(now = (this.options.now ?? Date.now)()): LicenseState {
    try {
      const clockOk = this.advanceClock(now);
      const history = this.tokens();
      if (history.at(-1)?.claims.version !== 3 && !clockOk)
        return { mode: "read-only", reason: "clock-backwards" };
      if (!history.length) return { mode: "read-only", reason: "missing" };
      const { claims } = history[history.length - 1];
      if (claims.version === 3) {
        // Pago único: el reloj no puede bloquear la caja. Solo decide el estado del soporte.
        const base = {
          perpetual: true as const,
          supportUntil: claims.supportUntil,
          limits: claims.limits,
          ...(claims.deviceHash !== (this.options.deviceHash ?? deviceHash())
            ? { fingerprintMismatch: true as const }
            : {}),
        };
        if (claims.status === "revoked")
          return {
            mode: "read-only",
            reason: "revoked",
            ...base,
            support: "expired",
          };
        const left = Date.parse(claims.supportUntil) - now;
        return {
          mode: "write",
          reason: "active",
          ...base,
          support:
            left <= 0 ? "expired" : left <= 30 * DAY ? "expiring" : "active",
        };
      }
      if (now + CLOCK_TOLERANCE < Date.parse(claims.issuedAt))
        return {
          mode: "read-only",
          reason: "clock-backwards",
          expiresAt: claims.expiresAt,
        };
      if (claims.status === "unpaid")
        return {
          mode: "read-only",
          reason: "unpaid",
          expiresAt: claims.expiresAt,
        };
      if (now >= Date.parse(claims.expiresAt))
        return {
          mode: "read-only",
          reason: "expired",
          expiresAt: claims.expiresAt,
        };
      return { mode: "write", reason: "active", expiresAt: claims.expiresAt };
    } catch {
      return { mode: "read-only", reason: "invalid" };
    }
  }
  canWrite(now = (this.options.now ?? Date.now)(), capturedAt?: number) {
    if (this.state(now).mode !== "write") return false;
    if (capturedAt === undefined) return true;
    if (!Number.isFinite(capturedAt) || capturedAt > now + CLOCK_TOLERANCE)
      return false;
    try {
      // Pago único: no hay vigencia por venta; ya se comprobó que el modo es de escritura.
      if (this.tokens().at(-1)?.claims.version === 3) return true;
      const tokenAtCapture = this.tokens()
        .filter(
          ({ claims }) =>
            Date.parse(claims.issuedAt) <= capturedAt + CLOCK_TOLERANCE,
        )
        .at(-1);
      if (!tokenAtCapture) return false;
      const { claims } = tokenAtCapture;
      if (claims.version !== 2) return false;
      return (
        claims.status === "active" &&
        capturedAt >= Date.parse(claims.issuedAt) - CLOCK_TOLERANCE &&
        capturedAt < Date.parse(claims.expiresAt)
      );
    } catch {
      return false;
    }
  }
  /** Lo que el cliente le entrega a Norexos para que emita su licencia. No es secreto. */
  identity() {
    return {
      installationId: this.options.installationId,
      tenantId: this.options.tenantId ?? DEFAULT_TENANT,
      deviceHash: this.options.deviceHash ?? deviceHash(),
    };
  }
  /** Activación sin internet: acepta el texto de la licencia (JSON o base64url del JSON). */
  activate(text: unknown) {
    if (typeof text !== "string" || text.length > 4000)
      throw new Error("Licencia inválida.");
    const raw = text.trim();
    let parsed: unknown;
    try {
      parsed = JSON.parse(
        raw.startsWith("{")
          ? raw
          : Buffer.from(raw, "base64url").toString("utf8"),
      );
    } catch {
      throw new Error("Licencia inválida.");
    }
    this.install(parsed);
    return this.state();
  }
  async renew(url: string) {
    if (!/^https:\/\//.test(url))
      throw new Error("La renovación requiere HTTPS.");
    const renewalToken = process.env.PRODUCT_LOCAL_LICENSE_RENEW_TOKEN;
    if (!renewalToken)
      throw new Error("Falta la credencial de renovación local.");
    const response = await fetch(url, {
      method: "POST",
      redirect: "error",
      headers: {
        "content-type": "application/json",
        authorization: `Bearer ${renewalToken}`,
      },
      body: JSON.stringify({
        installationId: this.options.installationId,
        tenantId: this.options.tenantId ?? DEFAULT_TENANT,
        deviceHash: this.options.deviceHash ?? deviceHash(),
      }),
      signal: AbortSignal.timeout(10000),
    });
    if (!response.ok) throw new Error("No se pudo renovar la licencia.");
    this.install(await response.json());
  }
}

export type LicenseLimitResource = keyof PerpetualClaims["limits"];
export const LICENSE_LIMIT_CODE = "LICENSE_LIMIT";
const LIMIT_NOUNS: Record<LicenseLimitResource, [string, string]> = {
  users: ["usuario activo", "usuarios activos"],
  boxes: ["caja", "cajas"],
  branches: ["sucursal", "sucursales"],
};
/** Límites de la licencia de pago único mientras la caja puede escribir; si no, undefined. */
export function perpetualLimits(
  license: LocalLicense | undefined,
  now?: number,
): PerpetualClaims["limits"] | undefined {
  if (!license) return undefined;
  const state = license.state(now);
  return state.mode === "write" && state.perpetual ? state.limits : undefined;
}
/** Código de error de la API cuando la licencia es de otro equipo (copia del disco). */
export const LICENSE_DEVICE_CODE = "LICENSE_DEVICE_MISMATCH";
/**
 * Aviso si la licencia de pago único es de otra PC: las ventas siguen, pero las
 * altas se bloquean hasta tener una licencia para este equipo.
 */
export function licenseDeviceMessage(
  license: LocalLicense | undefined,
  now?: number,
): string | undefined {
  if (!license?.state(now).fingerprintMismatch) return undefined;
  return "Esta licencia es de otro equipo (la base se copió de otra PC). Las ventas siguen; para dar altas pida una licencia para este equipo.";
}
/**
 * Mensaje en español si una alta más dejaría el uso por encima del límite
 * (`current` es el uso antes del alta). Solo frena altas: lo ya existente sigue.
 */
export function licenseLimitMessage(
  limits: PerpetualClaims["limits"] | undefined,
  resource: LicenseLimitResource,
  current: number,
): string | undefined {
  if (!limits || current < limits[resource]) return undefined;
  const n = limits[resource];
  const [singular, plural] = LIMIT_NOUNS[resource];
  return `Tu licencia permite hasta ${n} ${n === 1 ? singular : plural}. Actualiza el plan o libera una que ya no uses.`;
}

let configured: LocalLicense | undefined;
export function localLicense() {
  if (configured) return configured;
  if (process.env.PRODUCT_LOCAL_LICENSE !== "required") return undefined;
  const directory = process.env.PRODUCT_LOCAL_LICENSE_DIR;
  const publicKey = process.env.PRODUCT_LOCAL_LICENSE_PUBLIC_KEY?.replace(
    /\\n/g,
    "\n",
  );
  const installationId = process.env.PRODUCT_LOCAL_INSTALLATION_ID;
  if (!directory || !publicKey || !installationId)
    throw new Error("Falta configurar la licencia de Norexos Local.");
  configured = new LocalLicense({
    directory,
    publicKey,
    installationId,
    tenantId: process.env.PRODUCT_LOCAL_TENANT_ID || DEFAULT_TENANT,
  });
  return configured;
}

export function localLicenseHttp(
  method: string,
  path: string,
  license: LocalLicense | undefined,
  body?: unknown,
) {
  if (!license) return { status: 0 };
  // Express no distingue mayúsculas ni barras repetidas; el guardia tampoco.
  path = path.toLowerCase().replace(/\/{2,}/g, "/");
  if (method === "GET" && path === "/api/local-license/status")
    return { status: 200, body: license.state() };
  // Los datos que el cliente le da a Norexos para pedir su licencia (no son secretos).
  if (method === "GET" && path === "/api/local-license/identity")
    return { status: 200, body: license.identity() };
  // Activación sin internet. Funciona también en solo lectura: solo acepta una
  // licencia firmada por Norexos para este equipo y esta empresa.
  if (method === "POST" && path === "/api/local-license/activate") {
    try {
      return {
        status: 200,
        body: license.activate((body as { license?: unknown })?.license),
      };
    } catch (error) {
      return {
        status: 400,
        body: {
          message:
            error instanceof Error &&
            /más reciente|ya tiene|futuro/.test(error.message)
              ? error.message
              : "La licencia no es válida para este equipo. Revisa que la copiaste completa.",
        },
      };
    }
  }
  if (
    ["GET", "HEAD", "OPTIONS"].includes(method) ||
    (method === "POST" &&
      /^\/api\/auth\/(?:login|refresh|logout)\/?$/.test(path))
  )
    return { status: 0 };
  const state = license.state();
  if (
    method === "POST" &&
    /^\/api\/sales\/sync\/?$/.test(path) &&
    state.mode === "write"
  ) {
    const sales = (body as { sales?: unknown })?.sales;
    if (!Array.isArray(sales))
      return { status: 400, body: { message: "Lote de ventas inválido." } };
    const outside = (item: unknown) => {
      const capturedAt = (item as { capturedAt?: unknown })?.capturedAt;
      return (
        typeof capturedAt !== "string" ||
        !license.canWrite(undefined, Date.parse(capturedAt))
      );
    };
    // CPC-9: una venta fuera de vigencia no atasca el lote. Esa queda en
    // revisión («conflict») y las demás se reintentan sin ella.
    if (sales.some(outside))
      return {
        status: 200,
        body: {
          results: sales.map((item) => ({
            offlineUuid: (item as { offlineUuid?: unknown })?.offlineUuid,
            ...(outside(item)
              ? {
                  status: "conflict",
                  message:
                    "Venta capturada fuera de la vigencia de la licencia; revísala antes de subirla.",
                }
              : { status: "retry" }),
          })),
        },
      };
  }
  return state.mode === "write"
    ? { status: 0 }
    : {
        status: 423,
        body: {
          message:
            "La licencia local está en solo lectura. Conéctate para renovarla o consulta al administrador.",
          reason: state.reason,
        },
      };
}
