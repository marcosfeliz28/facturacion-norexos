import { createHash, randomBytes } from "node:crypto";

// Piezas puras de las cuentas de la tienda (sin base de datos ni red).

export const PASSWORD_MIN = 10;
/** bcrypt solo lee los primeros 72 bytes: más largo se rechaza, no se recorta en silencio. */
export const PASSWORD_MAX_BYTES = 72;
export const VERIFY_TTL_MS = 24 * 3600_000;
export const RESET_TTL_MS = 60 * 60_000;
export const SESSION_TTL_MS = 7 * 24 * 3600_000;
export const ACCOUNT_CONSENT_VERSION = "cuentas-v1";
export const ACCOUNT_CONSENT_TEXT =
  "Acepto que MACGEN guarde los datos de mi cuenta y mis cotizaciones para mostrármelos y permitir que los repita.";
/** Propuesta pendiente de revisión legal; borrado automático apagado por defecto. */
export const PROPOSED_QUOTE_RETENTION_MONTHS = 12;
export const MAX_FAILED_LOGINS = 5;
export const LOCK_MS = 15 * 60_000;

export const normalizeEmail = (value: unknown) =>
  typeof value === "string" ? value.trim().toLowerCase() : "";

export const isEmail = (value: string) =>
  value.length <= 254 &&
  /^[^\s@<>()[\]\\,;:"]+@[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/.test(
    value,
  );

/** Formato nacional o con prefijo 1. No truncar otros prefijos ni extensiones. */
export function phoneKey(phone: unknown) {
  const raw = String(phone ?? "").trim();
  if (!/^\+?[0-9 ().-]+$/.test(raw)) return null;
  const digits = raw.replace(/\D/g, "");
  if (/^1\d{10}$/.test(digits)) return digits.slice(1);
  return !raw.startsWith("+") && digits.length === 10 ? digits : null;
}

/** Teléfono de RD (809/829/849 + 7 dígitos, con o sin +1): devuelve su llave de 10 dígitos o null. */
export function rdPhoneKey(phone: unknown) {
  const key = phoneKey(phone);
  return key && /^(809|829|849)\d{7}$/.test(key) ? key : null;
}

const COMMON = new Set([
  "1234567890",
  "0123456789",
  "12345678910",
  "password12",
  "password123",
  "contrasena1",
  "contrasena123",
  "qwertyuiop",
  "abcdefghij",
  "1q2w3e4r5t",
  "macgen1234",
  "macgen12345",
]);
/** Devuelve el motivo si la contraseña no sirve; null si sirve. */
export function passwordProblem(password: unknown, email = "") {
  if (typeof password !== "string") return "Escribe una contraseña.";
  if ([...password].length < PASSWORD_MIN)
    return `Usa al menos ${PASSWORD_MIN} caracteres.`;
  if (Buffer.byteLength(password, "utf8") > PASSWORD_MAX_BYTES)
    return `Usa como máximo ${PASSWORD_MAX_BYTES} caracteres.`;
  const lower = password.toLowerCase();
  if (new Set(lower).size < 4) return "Usa una contraseña menos repetitiva.";
  if (COMMON.has(lower)) return "Esa contraseña es demasiado común.";
  const local = email.split("@")[0]?.toLowerCase();
  if (email && (lower === email.toLowerCase() || (local && lower === local)))
    return "La contraseña no puede ser tu correo.";
  return null;
}

/** Token aleatorio de 256 bits; en la base solo vive su huella. */
export function newToken() {
  const token = randomBytes(32).toString("base64url");
  return { token, hash: hashToken(token) };
}
export const hashToken = (token: string) =>
  createHash("sha256").update(token).digest("hex");
/** Huella para cubos de límite: el correo nunca se usa en claro como clave. */
export const emailKey = (email: string) =>
  createHash("sha256")
    .update("store-email\u0000" + email)
    .digest("hex");
