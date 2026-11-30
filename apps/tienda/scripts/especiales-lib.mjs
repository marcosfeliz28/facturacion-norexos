// Lógica de scripts/build-especiales.mjs. Sin red. Dos fases: primero se VALIDA todo y se convierte
// a una carpeta temporal; solo si todo salió bien se copia a public/especiales y se escribe el JSON.
// Si algo falla no se escribe nada en la carpeta de salida.
import { execFile } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { promisify } from "node:util";

const run = promisify(execFile);

export const LIMITES = {
  /** Foto original que entrega Marcos. */
  maxOriginalBytes: 15 * 1024 * 1024,
  /** Foto ya convertida: debe ser ligera. */
  maxWebpBytes: 400 * 1024,
  maxAncho: 1200,
  calidades: [82, 72, 62, 52],
  maxProductos: 12,
  maxTitulo: 80,
  maxNota: 200,
};

const ID = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const SLUG = ID;
const CLAVES_META = new Set(["titulo", "productos", "nota", "hasta"]);
const EXT_FOTO = /\.(jpe?g|png|webp)$/i;

export const validDate = (t) => /^\d{4}-\d{2}-\d{2}$/.test(t) && !Number.isNaN(new Date(`${t}T00:00:00Z`).getTime()) && new Date(`${t}T00:00:00Z`).toISOString().slice(0, 10) === t;

const DR_DAY = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Santo_Domingo", year: "numeric", month: "2-digit", day: "2-digit" });
export const hoyDR = (now) => DR_DAY.format(now);

/** Primeros bytes → tipo real de imagen (no se confía en la extensión). */
export function tipoImagen(buf) {
  if (buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return "jpg";
  if (buf.length >= 8 && buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return "png";
  if (buf.length >= 12 && buf.subarray(0, 4).toString("latin1") === "RIFF" && buf.subarray(8, 12).toString("latin1") === "WEBP") return "webp";
  return null;
}

/** Valida los datos de un especial (los de `<id>.json`). Devuelve { meta, errores }. */
export function validarMeta(id, raw, { slugsCatalogo, hoy }) {
  const errores = [];
  const e = (m) => errores.push(`[${id}] ${m}`);
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return { errores: [`[${id}] los datos deben ser un objeto con titulo y productos`] };
  for (const k of Object.keys(raw)) {
    if (!CLAVES_META.has(k)) {
      e(/prec|price|descuent|oferta|\$/i.test(k)
        ? `el campo «${k}» no se permite: los especiales NO llevan precios ni descuentos (el precio sale del catálogo)`
        : `campo desconocido «${k}» (solo se permiten titulo, productos, nota, hasta)`);
    }
  }
  const { titulo, productos, nota, hasta } = raw;
  if (typeof titulo !== "string" || !titulo.trim()) e("falta el titulo");
  else if (titulo.trim().length > LIMITES.maxTitulo) e(`el titulo pasa de ${LIMITES.maxTitulo} caracteres`);
  if (!Array.isArray(productos) || productos.length === 0) e("la foto no tiene productos: pon al menos un slug en «productos»");
  else {
    if (productos.length > LIMITES.maxProductos) e(`máximo ${LIMITES.maxProductos} productos por especial (trae ${productos.length})`);
    const vistos = new Set();
    for (const s of productos) {
      if (typeof s !== "string" || !SLUG.test(s)) { e(`slug inválido: ${JSON.stringify(s)}`); continue; }
      if (vistos.has(s)) { e(`slug repetido: ${s}`); continue; }
      vistos.add(s);
      if (!slugsCatalogo.has(s)) e(`el producto «${s}» no existe en catalog.json`);
    }
  }
  if (nota !== undefined && (typeof nota !== "string" || nota.length > LIMITES.maxNota)) e(`la nota debe ser texto de hasta ${LIMITES.maxNota} caracteres`);
  if (hasta !== undefined) {
    if (typeof hasta !== "string" || !validDate(hasta)) e(`«hasta» debe ser una fecha real AAAA-MM-DD (trae ${JSON.stringify(hasta)})`);
    else if (hasta < hoy) e(`«hasta» (${hasta}) ya pasó: el especial nacería vencido`);
  }
  if (errores.length) return { errores };
  const meta = { titulo: titulo.trim(), productos: [...productos] };
  if (typeof nota === "string" && nota.trim()) meta.nota = nota.trim();
  if (hasta) meta.hasta = hasta;
  return { meta, errores };
}

/** Conversor por defecto: ImageMagick (`magick`; `convert` solo fuera de Windows, donde es otra utilidad). */
export async function convertirConImageMagick(src, dst, { ancho, calidad }) {
  const args = [`${src}[0]`, "-auto-orient", "-strip", "-resize", `${ancho}x>`, "-define", "webp:method=6", "-quality", String(calidad), `webp:${dst}`];
  const candidatos = process.platform === "win32" ? ["magick"] : ["magick", "convert"];
  for (const bin of candidatos) {
    try { await run(bin, args, { windowsHide: true, timeout: 120_000 }); return; } catch (err) {
      if (err && err.code === "ENOENT") { continue; }
      throw new Error(`falló la conversión con ${bin}: ${String(err.stderr || err.message).trim().slice(0, 300)}`);
    }
  }
  throw new Error(`no se encontró ImageMagick (${candidatos.join(" ni ")}). Instálalo para convertir fotos a webp.`);
}

/** Solo los campos del contrato: un `precio` u otro campo puesto a mano en el JSON no se vuelve a escribir. */
const limpiarEntrada = (e) => ({ id: e.id, titulo: e.titulo, foto: e.foto, productos: e.productos, ...(e.nota ? { nota: e.nota } : {}), ...(e.hasta ? { hasta: e.hasta } : {}) });

function leerJson(ruta, que, errores) {
  try { return JSON.parse(readFileSync(ruta, "utf8")); } catch (err) {
    errores.push(`${que} no es JSON válido (${err.message})`);
    return undefined;
  }
}

/**
 * @param {object} o
 * @param {string} o.incoming carpeta con `<id>.jpg|png|webp` y `<id>.json`
 * @param {string} o.out carpeta de salida (public/especiales)
 * @param {string} o.catalogPath catalog.json
 * @param {Date} [o.now]
 * @param {string[]} [o.quitar] ids a quitar
 * @param {boolean} [o.dryRun]
 * @param {Function} [o.convertir] (src, dst, {ancho, calidad}) => Promise<void>
 * @returns {Promise<{ok:boolean, errores:string[], avisos:string[], escritos:string[], especiales:object[]}>}
 */
export async function construirEspeciales(o) {
  const now = o.now ?? new Date();
  const hoy = hoyDR(now);
  const convertir = o.convertir ?? convertirConImageMagick;
  const errores = [];
  const avisos = [];
  const fallo = () => ({ ok: false, errores, avisos, escritos: [], especiales: [] });

  // Catálogo (solo lectura).
  let slugsCatalogo = new Set();
  if (!existsSync(o.catalogPath)) errores.push(`no existe el catálogo: ${o.catalogPath}`);
  else {
    const cat = leerJson(o.catalogPath, "catalog.json", errores);
    if (cat) {
      if (!Array.isArray(cat.items)) errores.push("catalog.json no tiene la lista «items»");
      else slugsCatalogo = new Set(cat.items.map((i) => i?.slug).filter((s) => typeof s === "string"));
    }
  }

  // Especiales ya publicados.
  const rutaJson = join(o.out, "especiales.json");
  let existentes = [];
  if (existsSync(rutaJson)) {
    const ya = leerJson(rutaJson, "especiales.json existente", errores);
    if (ya !== undefined) {
      if (!ya || !Array.isArray(ya.especiales)) errores.push("especiales.json existente no tiene la lista «especiales»");
      else existentes = ya.especiales;
    }
  }
  if (errores.length) return fallo();

  const porId = new Map(existentes.map((e) => [e.id, e]));
  const quitar = [...new Set(o.quitar ?? [])];
  for (const id of quitar) if (!porId.has(id)) errores.push(`--quitar: no hay un especial «${id}»`);

  // Entradas de la carpeta incoming.
  const fotos = new Map(); // id -> { ruta, nombre }
  const metas = new Map(); // id -> { ruta }
  if (o.incoming && existsSync(o.incoming)) {
    for (const nombre of readdirSync(o.incoming).sort()) {
      if (nombre.startsWith(".")) continue;
      const ruta = join(o.incoming, nombre);
      if (!statSync(ruta).isFile()) continue;
      if (/\.json$/i.test(nombre)) {
        const id = nombre.replace(/\.json$/i, "");
        if (!ID.test(id)) errores.push(`«${nombre}»: el nombre (id del especial) debe ir en minúsculas, números y guiones`);
        else metas.set(id, ruta);
      } else if (EXT_FOTO.test(nombre)) {
        const id = nombre.replace(EXT_FOTO, "");
        if (!ID.test(id)) { errores.push(`«${nombre}»: el nombre sin extensión es el id del especial y debe ir en minúsculas, números y guiones (ej. dia-de-las-madres.jpg)`); continue; }
        if (fotos.has(id)) { errores.push(`[${id}] hay dos fotos con el mismo nombre (${fotos.get(id).nombre} y ${nombre})`); continue; }
        fotos.set(id, { ruta, nombre });
      } else errores.push(`«${nombre}»: tipo de archivo no admitido (solo .jpg, .jpeg, .png, .webp y el .json con los datos)`);
    }
  }
  for (const id of quitar) if (fotos.has(id) || metas.has(id)) errores.push(`[${id}] no se puede quitar y subir en la misma corrida`);

  const ids = [...new Set([...fotos.keys(), ...metas.keys()])];
  const trabajos = []; // { id, meta, foto? }
  for (const id of ids) {
    const foto = fotos.get(id);
    const previo = porId.get(id);
    if (!foto && !previo) { errores.push(`[${id}] hay datos pero falta la foto (${id}.jpg, .png o .webp)`); continue; }
    if (foto && !metas.has(id) && !previo) { errores.push(`[${id}] la foto no tiene productos: falta ${id}.json con titulo y productos`); continue; }
    let rawMeta;
    if (metas.has(id)) {
      rawMeta = leerJson(metas.get(id), `${id}.json`, errores);
      if (rawMeta === undefined) continue;
    } else rawMeta = { titulo: previo.titulo, productos: previo.productos, nota: previo.nota, hasta: previo.hasta };
    const { meta, errores: eMeta } = validarMeta(id, rawMeta, { slugsCatalogo, hoy });
    errores.push(...eMeta);
    if (foto) {
      const buf = readFileSync(foto.ruta);
      if (buf.length > LIMITES.maxOriginalBytes) errores.push(`[${id}] la foto pesa ${(buf.length / 1048576).toFixed(1)} MB; el máximo es ${LIMITES.maxOriginalBytes / 1048576} MB`);
      else if (!tipoImagen(buf)) errores.push(`[${id}] «${foto.nombre}» no es una imagen jpg, png o webp válida`);
    }
    if (meta) trabajos.push({ id, meta, foto });
  }
  if (errores.length) return fallo();

  // Avisos sobre lo ya publicado que no se toca.
  for (const e of existentes) {
    if (trabajos.some((t) => t.id === e.id) || quitar.includes(e.id)) continue;
    if (e.hasta && e.hasta < hoy) avisos.push(`[${e.id}] está vencido (${e.hasta}); la tienda no lo muestra. Quítalo con --quitar ${e.id}`);
    for (const s of e.productos ?? []) if (!slugsCatalogo.has(s)) avisos.push(`[${e.id}] el producto «${s}» ya no está en catalog.json; la tienda lo omite`);
  }

  // Fase de conversión a carpeta temporal (nada de la salida se toca todavía).
  const tmp = mkdtempSync(join(tmpdir(), "especiales-"));
  try {
    for (const t of trabajos) {
      if (!t.foto) continue;
      const dst = join(tmp, `${t.id}.webp`);
      let ok = false;
      for (const calidad of LIMITES.calidades) {
        try { await convertir(resolve(t.foto.ruta), dst, { ancho: LIMITES.maxAncho, calidad }); } catch (err) {
          errores.push(`[${t.id}] ${err.message}`);
          break;
        }
        if (!existsSync(dst)) { errores.push(`[${t.id}] la conversión no generó el archivo`); break; }
        if (statSync(dst).size <= LIMITES.maxWebpBytes) { ok = true; break; }
      }
      if (!ok && !errores.some((m) => m.startsWith(`[${t.id}]`))) errores.push(`[${t.id}] la foto sigue pesando más de ${LIMITES.maxWebpBytes / 1024} KB aun con la calidad más baja; usa una foto más sencilla o más pequeña`);
    }
    if (errores.length) return fallo();

    // Resultado: existentes (menos los quitados), con los nuevos o actualizados.
    const resultado = existentes.filter((e) => !quitar.includes(e.id)).map(limpiarEntrada);
    for (const t of trabajos) {
      const nuevo = { id: t.id, titulo: t.meta.titulo, foto: `/especiales/${t.id}.webp`, productos: t.meta.productos, ...(t.meta.nota ? { nota: t.meta.nota } : {}), ...(t.meta.hasta ? { hasta: t.meta.hasta } : {}) };
      const i = resultado.findIndex((e) => e.id === t.id);
      if (i >= 0) resultado[i] = nuevo; else resultado.push(nuevo);
    }
    const escritos = [];
    if (o.dryRun) return { ok: true, errores, avisos, escritos, especiales: resultado };

    // Fase de escritura.
    mkdirSync(o.out, { recursive: true });
    for (const t of trabajos) {
      if (!t.foto) continue;
      copyFileSync(join(tmp, `${t.id}.webp`), join(o.out, `${t.id}.webp`));
      escritos.push(`${t.id}.webp`);
    }
    for (const id of quitar) {
      rmSync(join(o.out, `${id}.webp`), { force: true });
      escritos.push(`(quitado) ${id}.webp`);
    }
    const tmpJson = `${rutaJson}.tmp`;
    writeFileSync(tmpJson, `${JSON.stringify({ especiales: resultado }, null, 2)}\n`);
    renameSync(tmpJson, rutaJson);
    escritos.push("especiales.json");
    return { ok: true, errores, avisos, escritos, especiales: resultado };
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
}
