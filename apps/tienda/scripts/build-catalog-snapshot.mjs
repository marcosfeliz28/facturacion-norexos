#!/usr/bin/env node
// Genera public/catalog.json (contrato v1) desde el sistema real, SOLO con GET.
//   node scripts/build-catalog-snapshot.mjs [--no-images] [--out DIR]
// Env: NEXORA_TOK_FILE (def. /tmp/nexora_tok), NEXORA_API (def. https://nexora-pos-web.onrender.com/api),
//      NEXORA_IMG_BASE (def. https://nexora-pos-web.onrender.com). Nunca imprime el token.
import { readFileSync, writeFileSync, mkdirSync, existsSync, statSync, readdirSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { buildCatalog, assertWhitelist, parsePhotoOverrides, parseSkuList, mergePhotoOverrides, mergeWebFiles } from "./catalog-lib.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2);
const outDir = resolve(args.includes("--out") ? args[args.indexOf("--out") + 1] : join(here, "..", "public"));
const withImages = !args.includes("--no-images");
const API = (process.env.NEXORA_API || "https://nexora-pos-web.onrender.com/api").replace(/\/+$/, "");
const IMG = (process.env.NEXORA_IMG_BASE || "https://nexora-pos-web.onrender.com").replace(/\/+$/, "");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const token = readFileSync(process.env.NEXORA_TOK_FILE || "/tmp/nexora_tok", "utf8").trim();

async function get(url, init = {}, tries = 3) {
  for (let n = 1; ; n++) {
    try {
      const r = await fetch(url, { ...init, method: "GET", signal: AbortSignal.timeout(60_000) });
      if (r.ok) return r;
      if (r.status < 500 && r.status !== 429) throw new Error(`HTTP ${r.status}`);
      throw new Error(`HTTP ${r.status}`);
    } catch (e) {
      if (n >= tries || /HTTP 4(?!29)/.test(String(e.message))) throw e;
      await sleep(500 * n);
    }
  }
}

const products = [];
for (let page = 1; ; page++) {
  const r = await get(`${API}/products?limit=200&page=${page}`, { headers: { authorization: `Bearer ${token}` } });
  const d = await r.json();
  const list = Array.isArray(d) ? d : d.items ?? d.data ?? [];
  products.push(...list);
  if (list.length < 200) break;
  await sleep(200);
}

const rd = (f) => (existsSync(join(here, f)) ? readFileSync(join(here, f), "utf8") : "");
const webFiles = ["foto-overrides-web.csv", ...readdirSync(here).filter((f) => /^foto-overrides-web-.+\.csv$/.test(f)).sort()].filter((f) => existsSync(join(here, f)));
const web = mergeWebFiles(webFiles.map((f) => [f, parsePhotoOverrides(rd(f))]));
for (const c of web.conflicts) console.warn(`CONFLICTO foto web ${c.sku}: ${c.kept} gana sobre ${c.other}`);
const overrides = mergePhotoOverrides(parsePhotoOverrides(rd("foto-overrides.csv")), web.map, parsePhotoOverrides(rd("foto-overrides-real.csv")));
const quitar = parseSkuList(rd("foto-quitar.csv"));
const { catalog, stats } = buildCatalog(products, new Date(), overrides, quitar);

// Imágenes: públicas (sin sesión). Solo de productos publicados, secuencial.
let imgOk = 0, imgFail = 0, imgBytes = 0;
if (withImages) {
  for (const item of catalog.items) {
    if (!item.imageUrl) continue;
    const file = join(outDir, item.imageUrl);
    try {
      if (existsSync(file)) {
        imgBytes += statSync(file).size;
        imgOk++;
        continue;
      }
      const r = await get(IMG + item.imageUrl); // sin Authorization a propósito
      if (!(r.headers.get("content-type") || "").startsWith("image/")) throw new Error("no es imagen");
      const buf = Buffer.from(await r.arrayBuffer());
      if (buf.length > 3_000_000 || buf.length < 100) throw new Error("tamaño raro");
      mkdirSync(dirname(file), { recursive: true });
      writeFileSync(file, buf);
      imgBytes += buf.length;
      imgOk++;
      await sleep(120);
    } catch {
      item.imageUrl = null;
      imgFail++;
    }
  }
} else {
  for (const item of catalog.items) item.imageUrl = null;
}

assertWhitelist(catalog);
mkdirSync(outDir, { recursive: true });
const json = JSON.stringify(catalog);
writeFileSync(join(outDir, "catalog.json"), json);
const withPhoto = catalog.items.filter((i) => i.imageUrl).length;
console.log(
  JSON.stringify({
    leidos: stats.read,
    publicados: stats.published,
    porArea: stats.byArea,
    excluidos: stats.excluded,
    fotosForzadas: stats.photoOverrides,
    fotosQuitadas: stats.photoRemoved,
    descripcionesOcultas: stats.descriptionsHidden,
    atributosOmitidos: stats.attrsOmitted,
    catalogoBytes: Buffer.byteLength(json),
    imagenes: { descargadas: imgOk, fallidas: imgFail, bytes: imgBytes, productosConFoto: withPhoto, sinFoto: catalog.items.length - withPhoto },
  }),
);
