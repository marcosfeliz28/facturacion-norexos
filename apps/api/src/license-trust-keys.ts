import { createHash, createPublicKey, type KeyObject } from "node:crypto";

/**
 * Claves de CONFIANZA de licencias, por `kid`, leídas del entorno (paso 1 de
 * docs/producto/DISENO_SERVIDOR_LICENCIAS.md §5.2). Sólo claves PÚBLICAS Ed25519:
 * la API de la plataforma nunca tiene la privada (la firma vive en un servicio
 * aparte, decisión 4 de DECISIONES_LICENCIAS_28NOV.md). Una PEM privada hace
 * fallar el arranque. Ningún mensaje de error incluye el valor de la clave.
 *
 * Entorno: LICENSE_TRUSTED_PUBLIC_KEYS = JSON {"<kid>": "<PEM público>", ...}
 * (en la PEM, los saltos de línea pueden venir como \n literal).
 */
export const LICENSE_TRUSTED_KEYS_ENV = "LICENSE_TRUSTED_PUBLIC_KEYS";
export const KID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9_.-]{0,63}$/;
const PUBLIC_PEM = /^-----BEGIN PUBLIC KEY-----\n[A-Za-z0-9+/=\n]+\n-----END PUBLIC KEY-----$/;
const ANY_PRIVATE = /PRIVATE KEY/i;

export type TrustedLicenseKey = {
  kid: string;
  publicKeyPem: string;
  /** sha256 hex del SPKI DER: misma fórmula que huellaClaveEmisora (licencia-emitir.mjs). */
  fingerprint: string;
  publicKey: KeyObject;
};

export class LicenseKeyConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "LicenseKeyConfigError";
  }
}
export class UnknownLicenseKeyError extends Error {
  constructor() {
    super("kid de licencia desconocido.");
    this.name = "UnknownLicenseKeyError";
  }
}

function parsePublicKey(kid: string, value: unknown): TrustedLicenseKey {
  if (typeof value !== "string" || !value.trim())
    throw new LicenseKeyConfigError(`Clave de confianza «${kid}»: se esperaba un texto PEM.`);
  const pem = value.replaceAll("\\n", "\n").replaceAll("\r\n", "\n").trim();
  if (ANY_PRIVATE.test(pem))
    throw new LicenseKeyConfigError(
      `Clave de confianza «${kid}»: es una clave PRIVADA; la API sólo admite claves públicas.`,
    );
  if (!PUBLIC_PEM.test(pem))
    throw new LicenseKeyConfigError(`Clave de confianza «${kid}»: debe ser exactamente un bloque PEM «PUBLIC KEY».`);
  let publicKey: KeyObject;
  try {
    publicKey = createPublicKey(pem);
  } catch {
    throw new LicenseKeyConfigError(`Clave de confianza «${kid}»: PEM inválida.`);
  }
  if (publicKey.type !== "public" || publicKey.asymmetricKeyType !== "ed25519")
    throw new LicenseKeyConfigError(`Clave de confianza «${kid}»: debe ser Ed25519.`);
  const fingerprint = createHash("sha256")
    .update(publicKey.export({ type: "spki", format: "der" }))
    .digest("hex");
  return { kid, publicKeyPem: pem, fingerprint, publicKey };
}

/** Carga y valida todas las claves; cualquier error falla todo (no se acepta una configuración a medias). */
export function loadTrustedLicenseKeys(
  env: Record<string, string | undefined> = process.env,
): Map<string, TrustedLicenseKey> {
  const raw = env[LICENSE_TRUSTED_KEYS_ENV];
  const keys = new Map<string, TrustedLicenseKey>();
  if (raw === undefined || !raw.trim()) return keys;
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new LicenseKeyConfigError(`${LICENSE_TRUSTED_KEYS_ENV} no es JSON válido.`);
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed))
    throw new LicenseKeyConfigError(`${LICENSE_TRUSTED_KEYS_ENV} debe ser un objeto {kid: PEM}.`);
  const seen = new Map<string, string>();
  for (const [kid, value] of Object.entries(parsed)) {
    if (!KID_PATTERN.test(kid))
      throw new LicenseKeyConfigError("Una clave de confianza tiene un kid con formato inválido.");
    const key = parsePublicKey(kid, value);
    const duplicate = seen.get(key.fingerprint);
    if (duplicate)
      throw new LicenseKeyConfigError(`Las claves «${duplicate}» y «${kid}» son la misma clave pública.`);
    seen.set(key.fingerprint, kid);
    keys.set(kid, key);
  }
  return keys;
}

/** Busca por kid; un kid ausente o con formato inválido es el mismo error. */
export function trustedKeyFor(keys: ReadonlyMap<string, TrustedLicenseKey>, kid: unknown): TrustedLicenseKey {
  const key = typeof kid === "string" && KID_PATTERN.test(kid) ? keys.get(kid) : undefined;
  if (!key) throw new UnknownLicenseKeyError();
  return key;
}
