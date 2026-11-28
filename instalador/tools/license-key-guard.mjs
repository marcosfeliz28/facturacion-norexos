// Paso 5 de DISENO_SERVIDOR_LICENCIAS.md §3.3: el instalador final solo puede
// llevar claves publicas cuya HUELLA este en la lista blanca versionada
// (license-trusted-keys.json). No mira la variable CI: GitHub Actions siempre
// la fija, asi que depender de ella dejaba pasar la clave de pruebas.
// Uso: node license-key-guard.mjs <clave.pem> [--keys lista.json]
import { createHash, createPublicKey } from "node:crypto";
import { readFileSync } from "node:fs";
import process from "node:process";
import console from "node:console";
import { fileURLToPath, pathToFileURL } from "node:url";

export const CI_LICENSE_KEY = "MCowBQYDK2VwAyEA2c54TsrWgQdX58TVC3FOxHEEmoX3LZhHw9IghUUWhzw=";
export const CI_LICENSE_FINGERPRINT = "991d29f175e807822adaa3ebcc230071f5991722a547883a4a189f2e90b6e4ff";
export const DEFAULT_KEYS_FILE = fileURLToPath(new URL("./license-trusted-keys.json", import.meta.url));
const STATUSES = ["active", "retired", "compromised", "test"];
const ACCEPTED = ["active", "retired"];
const PEM_BLOCK = /-----BEGIN PUBLIC KEY-----[\s\S]*?-----END PUBLIC KEY-----/g;

/** Huella: SHA-256 (hex) del SPKI DER. Lanza si no es una clave publica Ed25519. */
export function fingerprintOf(pem) {
  const key = createPublicKey(pem);
  if (key.asymmetricKeyType !== "ed25519") throw new Error("la clave no es Ed25519");
  return createHash("sha256").update(key.export({ type: "spki", format: "der" })).digest("hex");
}

export function extractPems(text) {
  return String(text).match(PEM_BLOCK) ?? [];
}

/** Valida la lista y devuelve [{kid, fingerprint, status}]. Lanza ante cualquier defecto. */
export function parseTrustedList(text) {
  let data;
  try { data = JSON.parse(text); } catch { throw new Error("lista de claves: JSON invalido"); }
  const keys = data && !Array.isArray(data) ? data.keys : undefined;
  if (!Array.isArray(keys) || keys.length === 0) throw new Error("lista de claves: falta 'keys' (arreglo no vacio)");
  const kids = new Set();
  const prints = new Set();
  for (const k of keys) {
    if (!k || typeof k !== "object") throw new Error("lista de claves: entrada invalida");
    if (typeof k.kid !== "string" || !k.kid.trim()) throw new Error("lista de claves: kid vacio");
    if (typeof k.fingerprint !== "string" || !/^[0-9a-f]{64}$/.test(k.fingerprint)) throw new Error(`lista de claves: huella invalida en ${k.kid}`);
    if (!STATUSES.includes(k.status)) throw new Error(`lista de claves: estado invalido en ${k.kid}`);
    if (kids.has(k.kid)) throw new Error(`lista de claves: kid repetido ${k.kid}`);
    if (prints.has(k.fingerprint)) throw new Error(`lista de claves: huella repetida en ${k.kid}`);
    if (k.fingerprint === CI_LICENSE_FINGERPRINT && k.status !== "test") throw new Error("lista de claves: la huella de pruebas solo puede tener estado 'test'");
    if (k.status === "test" && k.fingerprint !== CI_LICENSE_FINGERPRINT) throw new Error(`lista de claves: 'test' solo se permite para la huella de pruebas (${k.kid})`);
    kids.add(k.kid);
    prints.add(k.fingerprint);
  }
  return keys.map(({ kid, fingerprint, status }) => ({ kid, fingerprint, status }));
}

export function loadTrustedKeys(file = DEFAULT_KEYS_FILE) {
  return parseTrustedList(readFileSync(file, "utf8"));
}

/** Comprueba el texto PEM (uno o varios bloques) contra la lista. */
export function checkKeys(pemText, trusted) {
  const errors = [];
  const pems = extractPems(pemText);
  if (!pems.length) return { ok: false, errors: ["no hay ninguna clave publica PEM"], fingerprints: [] };
  const fingerprints = [];
  let active = 0;
  for (const pem of pems) {
    let fp;
    try { fp = fingerprintOf(pem); } catch (e) { errors.push(`clave invalida: ${e.message}`); continue; }
    fingerprints.push(fp);
    const found = trusted.find((k) => k.fingerprint === fp);
    if (fp === CI_LICENSE_FINGERPRINT || found?.status === "test") errors.push(`la clave de pruebas (${fp.slice(0, 16)}) no puede ir en un instalador final`);
    else if (!found) errors.push(`huella desconocida ${fp}`);
    else if (!ACCEPTED.includes(found.status)) errors.push(`clave ${found.kid} en estado ${found.status}`);
    else if (found.status === "active") active += 1;
  }
  if (!errors.length && active === 0) errors.push("ninguna clave embebida esta activa (solo retiradas)");
  return { ok: errors.length === 0, errors, fingerprints };
}

/** Compatibilidad: true si el PEM lleva la clave de pruebas. Ya no depende de CI. */
export function rejectsTestKey(pem) {
  return String(pem).replace(/\s+/g, "").includes(CI_LICENSE_KEY);
}

export function parseArgs(argv) {
  const out = { target: undefined, keys: DEFAULT_KEYS_FILE };
  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i] === "--keys") out.keys = argv[++i];
    else out.target ??= argv[i];
  }
  return out;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const { target, keys } = parseArgs(process.argv.slice(2));
  try {
    const result = checkKeys(readFileSync(target, "utf8"), loadTrustedKeys(keys));
    if (!result.ok) {
      console.error(`Guardia de licencias: ${result.errors.join("; ")}`);
      process.exit(1);
    }
    console.log(`Guardia de licencias: ${result.fingerprints.length} clave(s) de confianza.`);
  } catch (e) {
    console.error(`Guardia de licencias: ${e.message}`);
    process.exit(1);
  }
}
