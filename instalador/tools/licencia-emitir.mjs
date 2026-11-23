#!/usr/bin/env node
// Emite la licencia de pago único (versión 3) de un equipo. La clave privada Ed25519
// vive SOLO en el equipo de quien emite (nunca en el repositorio, el instalador ni el
// chat). El cliente entrega installationId, tenantId y deviceHash desde su pantalla
// «Licencia»; el resultado es un texto que el cliente pega para activar sin internet.
//
// Uso:
//   node instalador/tools/licencia-emitir.mjs --key privada.pem --installation ID \
//     --tenant UUID --device HASH --branches 1 --boxes 3 --users 10 \
//     --support-until 2027-11-23 [--revoked]
import { Buffer } from "node:buffer";
import console from "node:console";
import { createPrivateKey, sign } from "node:crypto";
import { readFileSync } from "node:fs";
import process from "node:process";
import { pathToFileURL } from "node:url";

/** Debe producir exactamente lo mismo que licensePayload() de apps/api/src/local-license.ts (una prueba lo exige). */
export function perpetualPayload(c) {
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
}

export function emitLicense({
  privateKeyPem,
  installationId,
  tenantId,
  deviceHash,
  limits,
  supportUntil,
  revoked = false,
  now = Date.now(),
}) {
  if (!installationId || !tenantId || !/^[0-9a-f]{64}$/.test(deviceHash ?? ""))
    throw new Error(
      "Faltan installationId, tenantId o un deviceHash de 64 caracteres hexadecimales.",
    );
  for (const key of ["branches", "boxes", "users"])
    if (
      !Number.isInteger(limits?.[key]) ||
      limits[key] < 1 ||
      limits[key] > 1000
    )
      throw new Error(`El límite «${key}» debe ser un entero de 1 a 1000.`);
  const issuedAt = new Date(now).toISOString();
  const until = new Date(supportUntil);
  if (Number.isNaN(until.getTime()) || until.getTime() <= now)
    throw new Error(
      "supportUntil debe ser una fecha futura (por ejemplo 2027-11-23).",
    );
  const claims = {
    version: 3,
    tenantId,
    deviceHash,
    installationId,
    issuedAt,
    supportUntil: until.toISOString(),
    limits: { ...limits },
    status: revoked ? "revoked" : "active",
  };
  const key = createPrivateKey(privateKeyPem);
  if (key.asymmetricKeyType !== "ed25519")
    throw new Error("La clave privada debe ser Ed25519.");
  const signature = sign(
    null,
    Buffer.from(perpetualPayload(claims)),
    key,
  ).toString("base64url");
  return Buffer.from(JSON.stringify({ claims, signature })).toString(
    "base64url",
  );
}

function main(argv) {
  const get = (name) => {
    const i = argv.indexOf(`--${name}`);
    return i >= 0 ? argv[i + 1] : undefined;
  };
  const keyPath = get("key");
  if (!keyPath)
    throw new Error(
      "Indica --key con la ruta del archivo de la clave privada.",
    );
  const text = emitLicense({
    privateKeyPem: readFileSync(keyPath, "utf8"),
    installationId: get("installation"),
    tenantId: get("tenant"),
    deviceHash: get("device"),
    limits: {
      branches: Number(get("branches")),
      boxes: Number(get("boxes")),
      users: Number(get("users")),
    },
    supportUntil: get("support-until"),
    revoked: argv.includes("--revoked"),
  });
  console.log(text);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  try {
    main(process.argv.slice(2));
  } catch (error) {
    console.error(error.message);
    process.exit(1);
  }
}
