#!/usr/bin/env node
// Emite y administra las licencias de pago único (versión 3) de los equipos. La clave
// privada Ed25519 vive SOLO en el equipo de quien emite (nunca en el repositorio, el
// instalador ni el chat). El cliente entrega installationId, tenantId y deviceHash desde
// su pantalla «Licencia»; el resultado es un texto que el cliente pega para activar sin
// internet.
//
// Cada licencia firmada se anota en un registro JSONL local (fuera del repositorio): fecha,
// cliente, plan, límites, supportUntil, identificadores del equipo, id y huella sha256 del
// texto entregado. Nunca se guardan la clave privada ni el texto de la licencia.
//
// Uso:
//   node instalador/tools/licencia-emitir.mjs [emitir] --key privada.pem --cliente "Nombre" \
//     --installation ID --tenant UUID --device HASH --plan pro --support-until 2027-11-23 \
//     [--registro ruta.jsonl] [--revoked]
//   node instalador/tools/licencia-emitir.mjs renovar --key privada.pem --installation ID
//   node instalador/tools/licencia-emitir.mjs mejorar --key privada.pem --installation ID --plan premium
//   node instalador/tools/licencia-emitir.mjs reemitir --key privada.pem --installation ID
//   node instalador/tools/licencia-emitir.mjs listar [--cliente texto] [--por-vencer]
//   node instalador/tools/licencia-emitir.mjs respaldar-registro <carpeta> [--registro ruta.jsonl]
//
// Sin --plan, los límites se indican con --branches, --boxes y --users.
// El registro por defecto es ./licencias-emitidas.jsonl (o NEXORA_LICENCIAS_REGISTRO).
import { Buffer } from "node:buffer";
import console from "node:console";
import {
  createHash,
  createPrivateKey,
  createPublicKey,
  sign,
} from "node:crypto";
import {
  appendFileSync,
  copyFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  unlinkSync,
} from "node:fs";
import { join } from "node:path";
import process from "node:process";
import { pathToFileURL } from "node:url";

const DIA = 86400000;
export const REGISTRO_POR_DEFECTO = "licencias-emitidas.jsonl";

/** Límites de cada plan instalado (docs/coordinacion/PRECIOS_INSTALADO_23NOV.md). */
export const PLANES = {
  autoservicio: { branches: 1, boxes: 1, users: 2 },
  basico: { branches: 1, boxes: 2, users: 3 },
  pro: { branches: 2, boxes: 6, users: 10 },
  premium: { branches: 5, boxes: 20, users: 30 },
};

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

/** Huella sha256 (hex) del texto entregado al cliente. Sirve para comprobar que es el mismo. */
export function huellaDe(texto) {
  return createHash("sha256").update(texto).digest("hex");
}

/** Huella sha256 de la clave pública que firma (SPKI DER): dice con qué clave se emitió cada licencia. */
export function huellaClaveEmisora(privateKeyPem) {
  const publica = createPublicKey(createPrivateKey(privateKeyPem));
  return createHash("sha256")
    .update(publica.export({ type: "spki", format: "der" }))
    .digest("hex");
}

/** Suma un año en UTC a una fecha ISO. */
export function sumarUnAnio(iso) {
  const fecha = new Date(iso);
  fecha.setUTCFullYear(fecha.getUTCFullYear() + 1);
  return fecha.toISOString();
}

export function leerRegistro(ruta) {
  if (!existsSync(ruta)) return [];
  return readFileSync(ruta, "utf8")
    .split("\n")
    .filter((linea) => linea.trim() !== "")
    .map((linea) => JSON.parse(linea));
}

export function anotarRegistro(ruta, entrada) {
  appendFileSync(ruta, `${JSON.stringify(entrada)}\n`);
}

/** Última entrada de cada equipo (el registro es solo de añadir, así que la última es la vigente). */
export function ultimoPorEquipo(registros) {
  const porEquipo = new Map();
  for (const entrada of registros)
    porEquipo.set(entrada.installationId, entrada);
  return porEquipo;
}

/** Firma, anota en el registro y devuelve el texto. Si no se puede anotar, no se entrega la licencia. */
export function emitirRegistrada({
  registro,
  privateKeyPem,
  cliente,
  plan,
  limits,
  installationId,
  tenantId,
  deviceHash,
  supportUntil,
  operacion,
  revoked = false,
  now,
}) {
  const texto = emitLicense({
    privateKeyPem,
    installationId,
    tenantId,
    deviceHash,
    limits,
    supportUntil,
    revoked,
    now,
  });
  const huella = huellaDe(texto);
  const entrada = {
    fecha: new Date(now).toISOString(),
    operacion,
    cliente,
    plan,
    limites: { ...limits },
    supportUntil: new Date(supportUntil).toISOString(),
    installationId,
    tenantId,
    deviceHash,
    licenciaId: huella.slice(0, 16),
    huella,
    estado: revoked ? "revocada" : "activa",
    claveEmisora: huellaClaveEmisora(privateKeyPem),
  };
  anotarRegistro(registro, entrada);
  return { texto, entrada };
}

function vigenteDe(registro, installationId) {
  const previo = ultimoPorEquipo(leerRegistro(registro)).get(installationId);
  if (!previo)
    throw new Error(
      `No hay licencias registradas para la instalación ${installationId}.`,
    );
  if (previo.estado === "revocada")
    throw new Error(
      "La última licencia de este equipo está revocada. Emita una nueva con emitir.",
    );
  return previo;
}

/** Renovación anual: desde el vencimiento si llega a tiempo, desde hoy si llega tarde. Conserva límites y plan. */
export function renovarLicencia({
  registro,
  privateKeyPem,
  installationId,
  now,
}) {
  const previo = vigenteDe(registro, installationId);
  const vencimiento = Date.parse(previo.supportUntil);
  const base =
    now <= vencimiento ? previo.supportUntil : new Date(now).toISOString();
  return emitirRegistrada({
    registro,
    privateKeyPem,
    cliente: previo.cliente,
    plan: previo.plan,
    limits: previo.limites,
    installationId,
    tenantId: previo.tenantId,
    deviceHash: previo.deviceHash,
    supportUntil: sumarUnAnio(base),
    operacion: "renovacion",
    now,
  });
}

/**
 * Reemisión sin cambios de plan ni de soporte: para rotar la clave de emisión. Con el soporte
 * vencido no se puede (la API rechaza una licencia cuyo supportUntil es anterior a issuedAt):
 * primero se renueva.
 */
export function reemitirLicencia({
  registro,
  privateKeyPem,
  installationId,
  now,
}) {
  const previo = vigenteDe(registro, installationId);
  if (Date.parse(previo.supportUntil) <= now)
    throw new Error(
      "El soporte de este equipo ya venció. Renueve primero y luego reemita.",
    );
  return emitirRegistrada({
    registro,
    privateKeyPem,
    cliente: previo.cliente,
    plan: previo.plan,
    limits: previo.limites,
    installationId,
    tenantId: previo.tenantId,
    deviceHash: previo.deviceHash,
    supportUntil: previo.supportUntil,
    operacion: "reemision",
    now,
  });
}

/** Cambio de plan: límites nuevos y el mismo supportUntil. */
export function mejorarLicencia({
  registro,
  privateKeyPem,
  installationId,
  plan,
  now,
}) {
  if (!PLANES[plan])
    throw new Error(
      `Plan desconocido «${plan}». Use uno de: ${Object.keys(PLANES).join(", ")}.`,
    );
  const previo = vigenteDe(registro, installationId);
  if (Date.parse(previo.supportUntil) <= now)
    throw new Error(
      "El soporte de este equipo ya venció. Renueve primero y luego cambie el plan.",
    );
  return emitirRegistrada({
    registro,
    privateKeyPem,
    cliente: previo.cliente,
    plan,
    limits: PLANES[plan],
    installationId,
    tenantId: previo.tenantId,
    deviceHash: previo.deviceHash,
    supportUntil: previo.supportUntil,
    operacion: "mejora",
    now,
  });
}

/** Licencias vigentes (una por equipo). Con porVencer: soporte que vence en 30 días o ya venció. */
export function listarLicencias(
  registros,
  { cliente, porVencer = false, now },
) {
  return [...ultimoPorEquipo(registros).values()].filter((entrada) => {
    if (
      cliente &&
      !entrada.cliente.toLowerCase().includes(cliente.toLowerCase())
    )
      return false;
    if (porVencer && Date.parse(entrada.supportUntil) > now + 30 * DIA)
      return false;
    return true;
  });
}

/**
 * Copia el registro a `carpeta` con fecha y hora en el nombre, y verifica que la copia
 * tiene el mismo sha256 que el original. Si no coincide, borra la copia y falla.
 */
export function respaldarRegistro({ registro, carpeta, now }) {
  if (!existsSync(registro))
    throw new Error(`No existe el registro ${registro}.`);
  const iso = new Date(now).toISOString();
  const nombre = `licencias-emitidas-${iso.slice(0, 10)}-${iso.slice(11, 19).replaceAll(":", "")}.jsonl`;
  mkdirSync(carpeta, { recursive: true });
  const destino = join(carpeta, nombre);
  const hashOriginal = createHash("sha256")
    .update(readFileSync(registro))
    .digest("hex");
  copyFileSync(registro, destino);
  const hashCopia = createHash("sha256")
    .update(readFileSync(destino))
    .digest("hex");
  if (hashCopia !== hashOriginal) {
    unlinkSync(destino);
    throw new Error(
      "La copia no coincide con el registro; se borró. Reintente.",
    );
  }
  return { destino, sha256: hashOriginal };
}

function main(argv) {
  const ordenes = [
    "emitir",
    "listar",
    "renovar",
    "mejorar",
    "reemitir",
    "respaldar-registro",
  ];
  const orden = ordenes.includes(argv[0]) ? argv[0] : "emitir";
  const args = ordenes.includes(argv[0]) ? argv.slice(1) : argv;
  const get = (name) => {
    const i = args.indexOf(`--${name}`);
    return i >= 0 ? args[i + 1] : undefined;
  };
  const registro =
    get("registro") ??
    process.env.NEXORA_LICENCIAS_REGISTRO ??
    REGISTRO_POR_DEFECTO;
  const now = Date.now();

  if (orden === "respaldar-registro") {
    const carpeta = args.find(
      (a, i) => !a.startsWith("--") && args[i - 1] !== "--registro",
    );
    if (!carpeta)
      throw new Error(
        "Indica la carpeta de destino: respaldar-registro <carpeta>.",
      );
    const { destino, sha256 } = respaldarRegistro({ registro, carpeta, now });
    console.error(`Respaldo verificado: ${destino}`);
    console.log(`sha256 ${sha256}`);
    return;
  }

  if (orden === "listar") {
    const filas = listarLicencias(leerRegistro(registro), {
      cliente: get("cliente"),
      porVencer: args.includes("--por-vencer"),
      now,
    });
    for (const f of filas)
      console.log(
        [
          f.cliente,
          f.plan,
          `${f.limites.branches}/${f.limites.boxes}/${f.limites.users}`,
          `soporte hasta ${f.supportUntil.slice(0, 10)}`,
          f.estado,
          `equipo ${f.installationId}`,
          `clave ${f.claveEmisora?.slice(0, 8) ?? "sin registrar"}`,
        ].join(" | "),
      );
    console.error(`${filas.length} licencia(s) vigente(s) en ${registro}.`);
    return;
  }

  const keyPath = get("key");
  if (!keyPath)
    throw new Error(
      "Indica --key con la ruta del archivo de la clave privada.",
    );
  const privateKeyPem = readFileSync(keyPath, "utf8");
  const installationId = get("installation");

  let resultado;
  if (orden === "reemitir") {
    resultado = reemitirLicencia({
      registro,
      privateKeyPem,
      installationId,
      now,
    });
  } else if (orden === "renovar") {
    resultado = renovarLicencia({
      registro,
      privateKeyPem,
      installationId,
      now,
    });
  } else if (orden === "mejorar") {
    resultado = mejorarLicencia({
      registro,
      privateKeyPem,
      installationId,
      plan: get("plan"),
      now,
    });
  } else {
    const cliente = get("cliente");
    if (!cliente)
      throw new Error(
        "Indica --cliente con el nombre del cliente (queda en el registro).",
      );
    const plan = get("plan");
    if (plan && (get("branches") || get("boxes") || get("users")))
      throw new Error("Use --plan o los límites, no ambos.");
    if (plan && !PLANES[plan])
      throw new Error(
        `Plan desconocido «${plan}». Use uno de: ${Object.keys(PLANES).join(", ")}.`,
      );
    resultado = emitirRegistrada({
      registro,
      privateKeyPem,
      cliente,
      plan: plan ?? "personalizado",
      limits: plan
        ? PLANES[plan]
        : {
            branches: Number(get("branches")),
            boxes: Number(get("boxes")),
            users: Number(get("users")),
          },
      installationId,
      tenantId: get("tenant"),
      deviceHash: get("device"),
      supportUntil: get("support-until"),
      operacion: "emision",
      revoked: args.includes("--revoked"),
      now,
    });
  }
  console.error(
    `Licencia (${resultado.entrada.operacion}) para «${resultado.entrada.cliente}», id ${resultado.entrada.licenciaId}, anotada en ${registro}.`,
  );
  console.log(resultado.texto);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  try {
    main(process.argv.slice(2));
  } catch (error) {
    console.error(error.message);
    process.exit(1);
  }
}
