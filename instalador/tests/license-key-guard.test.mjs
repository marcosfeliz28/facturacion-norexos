import { test } from "node:test";
import assert from "node:assert/strict";
import { generateKeyPairSync } from "node:crypto";
import { mkdtempSync, mkdirSync, writeFileSync, rmSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";
import { CI_LICENSE_KEY, CI_LICENSE_FINGERPRINT, fingerprintOf, parseTrustedList, checkKeys, rejectsTestKey } from "../tools/license-key-guard.mjs";
import { verifyArtifact } from "../tools/verify-license-artifact.mjs";

const TEST_PEM = `-----BEGIN PUBLIC KEY-----\n${CI_LICENSE_KEY}\n-----END PUBLIC KEY-----\n`;
const newPem = () => generateKeyPairSync("ed25519").publicKey.export({ type: "spki", format: "pem" });
const prod = newPem();
const other = newPem();
const entry = (pem, status, kid = "k-" + status) => ({ kid, fingerprint: fingerprintOf(pem), status });
const list = (...entries) => JSON.stringify({ keys: entries });
const trusted = () => parseTrustedList(list(entry(prod, "active", "prod-2026-1"), entry(TEST_PEM, "test", "ci-test")));

function withDir(fn) {
  const dir = mkdtempSync(join(tmpdir(), "lic-guard-"));
  try { return fn(dir); } finally { rmSync(dir, { recursive: true, force: true }); }
}
const payload = (dir, pem) => {
  mkdirSync(join(dir, "runtime"), { recursive: true });
  if (pem !== undefined) writeFileSync(join(dir, "runtime", "license-public-key.pem"), pem);
};

test("el archivo versionado es válido y marca la clave de pruebas como test", () => {
  const real = parseTrustedList(readFileSync(new URL("../tools/license-trusted-keys.json", import.meta.url), "utf8"));
  const t = real.find((k) => k.fingerprint === CI_LICENSE_FINGERPRINT);
  assert.equal(t?.status, "test");
  assert.equal(fingerprintOf(TEST_PEM), CI_LICENSE_FINGERPRINT);
});

test("huella de producción activa: aceptada", () => {
  const r = checkKeys(prod, trusted());
  assert.equal(r.ok, true, r.errors.join("; "));
});

test("huella retirada se acepta durante la gracia si hay una activa", () => {
  const t = parseTrustedList(list(entry(prod, "active"), entry(other, "retired")));
  assert.equal(checkKeys(prod + other, t).ok, true);
  assert.equal(checkKeys(other, t).ok, false, "solo retirada: falta una activa");
});

for (const ci of ["true", undefined]) {
  test(`huella test rechazada con CI=${ci}`, () => {
    const saved = process.env.CI;
    if (ci === undefined) delete process.env.CI; else process.env.CI = ci;
    try {
      assert.equal(checkKeys(TEST_PEM, trusted()).ok, false);
      assert.equal(checkKeys(prod + TEST_PEM, trusted()).ok, false);
      assert.equal(rejectsTestKey(TEST_PEM), true);
    } finally {
      if (saved === undefined) delete process.env.CI; else process.env.CI = saved;
    }
  });
}

test("la clave de pruebas se rechaza aunque la lista la marque active", () => {
  assert.throws(() => parseTrustedList(list(entry(TEST_PEM, "active"))));
  // y aunque alguien evite el analisis de la lista, checkKeys la rechaza por huella fija
  assert.equal(checkKeys(TEST_PEM, [entry(TEST_PEM, "active")]).ok, false);
});

test("huella desconocida y clave comprometida: rechazadas", () => {
  assert.equal(checkKeys(prod + other, trusted()).ok, false);
  const t = parseTrustedList(list(entry(prod, "active"), entry(other, "compromised")));
  assert.equal(checkKeys(prod + other, t).ok, false);
});

test("clave que no es Ed25519 o sin PEM: rechazada", () => {
  const rsa = generateKeyPairSync("rsa", { modulusLength: 2048 }).publicKey.export({ type: "spki", format: "pem" });
  assert.equal(checkKeys(rsa, trusted()).ok, false);
  assert.equal(checkKeys("basura", trusted()).ok, false);
  assert.equal(checkKeys("", trusted()).ok, false);
});

test("lista malformada: rechazada", () => {
  const good = entry(prod, "active");
  const bad = [
    "no es json", "[]", "{}", JSON.stringify({ keys: [] }), JSON.stringify({ keys: "x" }),
    list({ ...good, fingerprint: "abc" }),
    list({ ...good, status: "raro" }),
    list({ ...good, kid: "" }),
    list(good, { ...entry(other, "retired"), kid: good.kid }),
    list(good, { ...entry(other, "retired"), fingerprint: good.fingerprint }),
    list(entry(TEST_PEM, "retired")),
  ];
  for (const text of bad) assert.throws(() => parseTrustedList(text), undefined, text);
});

test("artefacto: carpeta con clave de producción pasa", () => withDir((dir) => {
  payload(dir, prod);
  const r = verifyArtifact(dir, trusted());
  assert.equal(r.ok, true, r.errors.join("; "));
}));

test("artefacto sin clave embebida: rechazado", () => withDir((dir) => {
  payload(dir);
  assert.equal(verifyArtifact(dir, trusted()).ok, false);
  assert.equal(verifyArtifact(join(dir, "no-existe"), trusted()).ok, false);
}));

test("artefacto con clave de pruebas o desconocida: rechazado", () => {
  for (const pem of [TEST_PEM, other, prod + TEST_PEM]) {
    withDir((dir) => { payload(dir, pem); assert.equal(verifyArtifact(dir, trusted()).ok, false); });
  }
});

test("artefacto: la clave de pruebas escondida en otro archivo de texto se detecta", () => withDir((dir) => {
  payload(dir, prod);
  writeFileSync(join(dir, "runtime", "extra.env"), `NEXORA_LICENSE_PUBLIC_KEY=${CI_LICENSE_KEY}\n`);
  assert.equal(verifyArtifact(dir, trusted()).ok, false);
}));

test("CLI: sale con 1 sin CI y con CI=true ante la clave de pruebas; 0 con producción", () => withDir((dir) => {
  const keys = join(dir, "keys.json");
  writeFileSync(keys, list(entry(prod, "active"), entry(TEST_PEM, "test")));
  payload(dir, TEST_PEM);
  const tool = fileURLToPath(new URL("../tools/verify-license-artifact.mjs", import.meta.url));
  for (const CI of ["true", ""]) {
    const env = { ...process.env, CI }; if (!CI) delete env.CI;
    assert.equal(spawnSync(process.execPath, [tool, dir, "--keys", keys], { env }).status, 1);
  }
  payload(dir, prod);
  assert.equal(spawnSync(process.execPath, [tool, dir, "--keys", keys]).status, 0);
}));
