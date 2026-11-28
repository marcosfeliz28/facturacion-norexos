// Verifica la SALIDA compilada (carpeta payload de build.ps1 o cualquier carpeta
// que contenga runtime/license-public-key.pem): extrae las claves publicas
// embebidas y comprueba su huella contra la lista blanca. No mira CI.
// Uso: node verify-license-artifact.mjs <carpeta|clave.pem> [--keys lista.json]
// Limite: el .exe de NSIS va comprimido; se verifica el payload que NSIS empaqueta.
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join, extname } from "node:path";
import process from "node:process";
import console from "node:console";
import { pathToFileURL } from "node:url";
import { CI_LICENSE_KEY, checkKeys, extractPems, loadTrustedKeys, parseArgs } from "./license-key-guard.mjs";

const TEXT_EXT = new Set([".pem", ".json", ".env", ".ps1", ".psm1", ".mjs", ".cjs", ".js", ".nsi", ".nsh", ".txt", ".md", ".cfg", ".ini", ".yml", ".yaml"]);
const MAX_TEXT = 4 * 1024 * 1024;

function* walk(dir) {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    const st = statSync(p);
    if (st.isDirectory()) yield* walk(p);
    else yield { path: p, size: st.size };
  }
}

export function verifyArtifact(target, trusted) {
  if (!existsSync(target)) return { ok: false, errors: [`no existe ${target}`], fingerprints: [] };
  const isDir = statSync(target).isDirectory();
  const keyFile = isDir ? join(target, "runtime", "license-public-key.pem") : target;
  if (!existsSync(keyFile)) return { ok: false, errors: ["el artefacto no embebe license-public-key.pem"], fingerprints: [] };
  const result = checkKeys(readFileSync(keyFile, "utf8"), trusted);
  const errors = [...result.errors];
  if (isDir) {
    // Ningun otro archivo de texto puede llevar la clave de pruebas ni otra clave PEM no listada.
    for (const f of walk(target)) {
      if (f.path === keyFile || f.size > MAX_TEXT || !TEXT_EXT.has(extname(f.path).toLowerCase())) continue;
      const text = readFileSync(f.path, "utf8");
      if (text.replace(/\s+/g, "").includes(CI_LICENSE_KEY)) errors.push(`clave de pruebas encontrada en ${f.path}`);
      else if (extractPems(text).length) {
        const other = checkKeys(text, trusted);
        if (!other.ok) errors.push(`clave publica no permitida en ${f.path}: ${other.errors.join("; ")}`);
      }
    }
  }
  return { ok: errors.length === 0, errors, fingerprints: result.fingerprints };
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const { target, keys } = parseArgs(process.argv.slice(2));
  try {
    if (!target) throw new Error("uso: verify-license-artifact.mjs <carpeta|clave.pem> [--keys lista.json]");
    const result = verifyArtifact(target, loadTrustedKeys(keys));
    if (!result.ok) {
      console.error(`Verificacion del artefacto: ${result.errors.join("; ")}`);
      process.exit(1);
    }
    console.log(`Verificacion del artefacto: OK (${result.fingerprints.join(", ")})`);
  } catch (e) {
    console.error(`Verificacion del artefacto: ${e.message}`);
    process.exit(1);
  }
}
