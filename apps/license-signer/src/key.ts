import { createHash, createPrivateKey, createPublicKey, sign, type KeyObject } from "node:crypto";

/**
 * Clave de firma Ed25519 derivada de una semilla de 32 bytes (LICENSE_SIGNING_SEED, base64).
 * La privada vive solo en memoria de este proceso: no se exporta, no se escribe a disco y
 * ningún mensaje de error incluye la semilla.
 */
export const KID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9_.-]{0,63}$/;
// Prefijo PKCS8 DER de una clave privada Ed25519; los 32 bytes siguientes son la semilla.
const PKCS8_ED25519_PREFIX = Buffer.from("302e020100300506032b657004220420", "hex");
const BASE64 = /^[A-Za-z0-9+/_-]+={0,2}$/;

export class SignerConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "SignerConfigError";
  }
}

export type SigningKey = {
  kid: string;
  publicKeyPem: string;
  /** sha256 hex del SPKI DER: misma fórmula que license-trust-keys.ts y license-trusted-keys.json. */
  fingerprint: string;
  signBytes(payload: string): string;
};

export function loadSigningKey(env: Record<string, string | undefined>): SigningKey {
  const kid = env.LICENSE_SIGNING_KID?.trim() ?? "";
  if (!KID_PATTERN.test(kid))
    throw new SignerConfigError("LICENSE_SIGNING_KID falta o tiene un formato inválido.");
  const rawSeed = env.LICENSE_SIGNING_SEED?.trim() ?? "";
  if (!rawSeed) throw new SignerConfigError("LICENSE_SIGNING_SEED falta: el firmador no arranca sin la semilla.");
  const seed = BASE64.test(rawSeed) ? Buffer.from(rawSeed, "base64") : Buffer.alloc(0);
  if (seed.length !== 32)
    throw new SignerConfigError("LICENSE_SIGNING_SEED debe ser base64 de exactamente 32 bytes.");
  let privateKey: KeyObject;
  try {
    privateKey = createPrivateKey({ key: Buffer.concat([PKCS8_ED25519_PREFIX, seed]), format: "der", type: "pkcs8" });
  } finally {
    seed.fill(0);
  }
  const publicKey = createPublicKey(privateKey);
  return {
    kid,
    publicKeyPem: publicKey.export({ type: "spki", format: "pem" }).toString().trim(),
    fingerprint: createHash("sha256").update(publicKey.export({ type: "spki", format: "der" })).digest("hex"),
    signBytes: (payload) => sign(null, Buffer.from(payload, "utf8"), privateKey).toString("base64url"),
  };
}
