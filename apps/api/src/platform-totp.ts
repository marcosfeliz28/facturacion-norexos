import { createHash, createHmac, timingSafeEqual } from "node:crypto";

// Segundo factor del operador de plataforma: TOTP (RFC 6238, HMAC-SHA1, 6 dígitos,
// paso de 30 s) con node:crypto, sin dependencias. El secreto vive solo en la
// variable PLATFORM_TOTP_SECRET (base32); no hay tabla ni archivo.
export const TOTP_STEP_SECONDS = 30;
export const TOTP_DIGITS = 6;
/** Mínimo recomendado por RFC 4226 §4: 160 bits = 20 bytes. */
export const TOTP_MIN_SECRET_BYTES = 20;
/** Vigencia de la sesión canjeada con un código (decisión del dueño: cámbiala aquí). */
export const PLATFORM_SESSION_MINUTES = 30;

const ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";

/** Base32 (RFC 4648) tolerante a minúsculas, espacios y «=»; null si hay otro carácter. */
export function base32Decode(text: string): Buffer | null {
  const clean = text.replace(/[\s=]/g, "").toUpperCase();
  if (!clean) return null;
  let bits = 0;
  let value = 0;
  const out: number[] = [];
  for (const ch of clean) {
    const idx = ALPHABET.indexOf(ch);
    if (idx < 0) return null;
    value = ((value << 5) | idx) & 0xffff;
    bits += 5;
    if (bits >= 8) {
      bits -= 8;
      out.push((value >>> bits) & 0xff);
    }
  }
  return Buffer.from(out);
}

export function base32Encode(bytes: Uint8Array): string {
  let bits = 0;
  let value = 0;
  let out = "";
  for (const byte of bytes) {
    value = ((value << 8) | byte) & 0xffff;
    bits += 8;
    while (bits >= 5) {
      bits -= 5;
      out += ALPHABET[(value >>> bits) & 31];
    }
  }
  if (bits > 0) out += ALPHABET[(value << (5 - bits)) & 31];
  return out;
}

/** HOTP (RFC 4226) con la truncación dinámica; `digits` 6 a 8. */
export function hotp(
  secret: Uint8Array,
  counter: number,
  digits = TOTP_DIGITS,
): string {
  const message = Buffer.alloc(8);
  message.writeBigUInt64BE(BigInt(counter));
  const mac = createHmac("sha1", secret).update(message).digest();
  const offset = mac[mac.length - 1]! & 0x0f;
  const binary =
    ((mac[offset]! & 0x7f) << 24) |
    (mac[offset + 1]! << 16) |
    (mac[offset + 2]! << 8) |
    mac[offset + 3]!;
  return String(binary % 10 ** digits).padStart(digits, "0");
}

export const totpCounter = (nowMs: number) =>
  Math.floor(nowMs / 1000 / TOTP_STEP_SECONDS);
export const totp = (secret: Uint8Array, nowMs: number, digits = TOTP_DIGITS) =>
  hotp(secret, totpCounter(nowMs), digits);

/**
 * Valida un código con ventana ±1 paso. Recorre siempre las tres ventanas y
 * compara en tiempo constante. Devuelve el contador aceptado, o null si el
 * código es inválido o su contador no es mayor que `lastAccepted` (reutilización).
 */
export function verifyTotp(
  secret: Uint8Array,
  code: string,
  nowMs: number,
  lastAccepted = -1,
): number | null {
  const well = /^\d{6}$/.test(code);
  const given = Buffer.from(well ? code : "000000");
  const now = totpCounter(nowMs);
  let accepted: number | null = null;
  for (const counter of [now - 1, now, now + 1]) {
    const same = timingSafeEqual(given, Buffer.from(hotp(secret, counter)));
    if (
      well &&
      same &&
      counter > lastAccepted &&
      (accepted === null || counter > accepted)
    )
      accepted = counter;
  }
  return accepted;
}

export type TotpConfig =
  | { mode: "off" }
  | { mode: "on"; secret: Buffer }
  /** Falta el secreto con PLATFORM_REQUIRE_TOTP, o el secreto está mal formado: el panel queda apagado. */
  | { mode: "unavailable" };

export function totpConfig(env: NodeJS.ProcessEnv = process.env): TotpConfig {
  const raw = env.PLATFORM_TOTP_SECRET?.trim();
  const required = env.PLATFORM_REQUIRE_TOTP?.trim().toLowerCase() === "true";
  if (!raw) return required ? { mode: "unavailable" } : { mode: "off" };
  // Un secreto definido pero roto NUNCA desactiva el 2FA en silencio.
  const secret = base32Decode(raw);
  if (!secret || secret.length < TOTP_MIN_SECRET_BYTES)
    return { mode: "unavailable" };
  return { mode: "on", secret };
}

// Anti-reutilización: último contador aceptado por secreto (en memoria, por instancia).
let replay: { fingerprint: string; counter: number } | null = null;
const fingerprint = (secret: Uint8Array) =>
  createHash("sha256").update(secret).digest("hex");
const lastCounter = (secret: Uint8Array) =>
  replay?.fingerprint === fingerprint(secret) ? replay.counter : -1;

/** Verifica y, solo si es válido y nuevo, registra el contador para impedir su reutilización. */
export function consumeTotp(
  secret: Buffer,
  code: string,
  nowMs = Date.now(),
): boolean {
  const counter = verifyTotp(secret, code, nowMs, lastCounter(secret));
  if (counter === null) return false;
  replay = { fingerprint: fingerprint(secret), counter };
  return true;
}

export const resetTotpReplayState = () => {
  replay = null;
};

// Sesión sin estado: vencimiento + HMAC. La clave sale del secreto TOTP y de la
// credencial presentada, así que rotar cualquiera de las dos la invalida.
const sessionKey = (secret: Buffer, tokenDigestHex: string) =>
  createHmac("sha256", secret)
    .update(`platform-session:${tokenDigestHex}`)
    .digest();
const sessionMac = (key: Buffer, expires: number) =>
  createHmac("sha256", key).update(String(expires)).digest("hex");

export function issueSession(
  secret: Buffer,
  tokenDigestHex: string,
  nowMs = Date.now(),
) {
  const expires = nowMs + PLATFORM_SESSION_MINUTES * 60000;
  return {
    session: `${expires}.${sessionMac(sessionKey(secret, tokenDigestHex), expires)}`,
    expiresAt: new Date(expires),
  };
}

export function verifySession(
  secret: Buffer,
  tokenDigestHex: string,
  value: string,
  nowMs = Date.now(),
): boolean {
  const match = /^(\d{13})\.([a-f0-9]{64})$/.exec(value);
  const expires = match ? Number(match[1]) : 0;
  const expected = sessionMac(sessionKey(secret, tokenDigestHex), expires);
  const same = timingSafeEqual(
    Buffer.from(match?.[2] ?? "0".repeat(64)),
    Buffer.from(expected),
  );
  return (
    !!match &&
    same &&
    expires > nowMs &&
    expires - nowMs <= PLATFORM_SESSION_MINUTES * 60000
  );
}
