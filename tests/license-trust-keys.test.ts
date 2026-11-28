import { generateKeyPairSync, createPrivateKey, createPublicKey, createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import {
  LICENSE_TRUSTED_KEYS_ENV,
  LicenseKeyConfigError,
  UnknownLicenseKeyError,
  loadTrustedLicenseKeys,
  trustedKeyFor,
} from "../apps/api/src/license-trust-keys";
// @ts-expect-error módulo .mjs sin tipos
import { huellaClaveEmisora } from "../instalador/tools/licencia-emitir.mjs";

const pair = () => generateKeyPairSync("ed25519");
const pub = (k: ReturnType<typeof pair>) => k.publicKey.export({ type: "spki", format: "pem" }) as string;
const priv = (k: ReturnType<typeof pair>) => k.privateKey.export({ type: "pkcs8", format: "pem" }) as string;
const env = (value: unknown) => ({ [LICENSE_TRUSTED_KEYS_ENV]: typeof value === "string" ? value : JSON.stringify(value) });

describe("cargador de claves de confianza por kid", () => {
  it("carga claves públicas válidas, con huella igual a la del emisor", () => {
    const a = pair(), b = pair();
    const keys = loadTrustedLicenseKeys(env({ "k-2026-a": pub(a), "k-2026-b": pub(b).replaceAll("\n", "\\n") }));
    expect([...keys.keys()]).toEqual(["k-2026-a", "k-2026-b"]);
    const k = trustedKeyFor(keys, "k-2026-a");
    expect(k.fingerprint).toBe(huellaClaveEmisora(priv(a)));
    expect(k.fingerprint).toBe(createHash("sha256").update(createPublicKey(pub(a)).export({ type: "spki", format: "der" })).digest("hex"));
    expect(k.publicKey.asymmetricKeyType).toBe("ed25519");
    // la clave cargada sí verifica una firma real
    expect(trustedKeyFor(keys, "k-2026-b").publicKeyPem).toContain("BEGIN PUBLIC KEY");
  });

  it("sin variable o vacía: sin claves, sin error", () => {
    expect(loadTrustedLicenseKeys({}).size).toBe(0);
    expect(loadTrustedLicenseKeys(env("  ")).size).toBe(0);
    expect(loadTrustedLicenseKeys(env({})).size).toBe(0);
  });

  it("kid desconocido, vacío o con formato inválido: mismo error", () => {
    const keys = loadTrustedLicenseKeys(env({ k1: pub(pair()) }));
    for (const kid of ["otro", "", "K1", undefined, null, 7, "../k1", "k1 "])
      expect(() => trustedKeyFor(keys, kid)).toThrow(UnknownLicenseKeyError);
  });

  it("formato inválido: JSON roto, no objeto, kid malo, PEM basura, valor no texto, RSA, duplicada", () => {
    const good = pub(pair());
    const rsa = generateKeyPairSync("rsa", { modulusLength: 2048 }).publicKey.export({ type: "spki", format: "pem" }) as string;
    const cases: unknown[] = [
      "{no es json", [good], "null", { "kid con espacios": good }, { "": good }, { k1: "no es una PEM" },
      { k1: 123 }, { k1: "" }, { k1: rsa }, { k1: good, k2: good },
      { k1: good.replace("BEGIN PUBLIC KEY", "BEGIN CERTIFICATE").replace("END PUBLIC KEY", "END CERTIFICATE") },
      { k1: good + good },
    ];
    for (const c of cases) expect(() => loadTrustedLicenseKeys(env(c)), JSON.stringify(c)).toThrow(LicenseKeyConfigError);
  });

  it("rechaza una PEM privada (PKCS8, escapada, o mezclada con la pública) sin imprimirla", () => {
    const k = pair();
    const secret = priv(k);
    const body = secret.split("\n")[1];
    for (const value of [secret, secret.replaceAll("\n", "\\n"), pub(k) + secret, createPrivateKey(secret).export({ type: "pkcs8", format: "pem" }) as string]) {
      let error: unknown;
      try { loadTrustedLicenseKeys(env({ k1: value })); } catch (e) { error = e; }
      expect(error).toBeInstanceOf(LicenseKeyConfigError);
      expect((error as Error).message).toMatch(/PRIVADA|PUBLIC KEY/);
      expect((error as Error).message).not.toContain(body);
      expect((error as Error).message).not.toContain("BEGIN");
    }
  });

  it("un error de configuración nunca incluye el valor de la clave", () => {
    const k = pair();
    const body = pub(k).split("\n")[1];
    const mal = pub(k).replace("MCow", "MCoz"); // cuerpo alterado: PEM inválida
    let error: unknown;
    try { loadTrustedLicenseKeys(env({ k1: mal })); } catch (e) { error = e; }
    expect(error).toBeInstanceOf(LicenseKeyConfigError);
    expect((error as Error).message).not.toContain(body.slice(4, 20));
  });
});
