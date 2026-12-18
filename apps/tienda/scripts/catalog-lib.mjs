// Lógica pura del snapshot del catálogo (sin red, sin disco). Contrato v1 de
// docs/coordinacion/TIENDA_ONLINE.md. Lista blanca estricta: solo se COPIAN los
// campos públicos; nada se pasa "tal cual" desde el sistema.

import ropaUrls from "../src/ropa-fotos.json" with { type: "json" };

export const LOW_STOCK_MAX = 3; // igual que apps/api/src/public-catalog-config.ts

// Categoría del sistema (plegada) -> área. Sin entrada = NO se publica
// (GV Cursos, GV Servicios, GV Productos, etc.).
export const AREA_BY_CATEGORY = {
  maquillaje: "maquillaje",
  suplementos: "suplementos",
  "ropa deportiva": "ropa",
  fajas: "fajas-tenis",
  tenis: "fajas-tenis",
  calzado: "fajas-tenis",
};

export const fold = (s) =>
  String(s ?? "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .trim();

// Textos internos (sobre texto ya plegado: minúsculas y sin tildes).
const INTERNAL = [
  /\bpendientes?\b/,
  /\bduen[oa]s?\b/,
  /\bojo\b/,
  /\bpor (confirmar|identificar)\b/,
  /\bcostos?\b/,
  /\bcbu\b/,
  /\bproveedor(es|a|as)?\b/,
  /\bbodegas?\b/,
  /\bubic\w*/,
  /\bno vender\b/,
  /\brevisar\b/,
  /\brevision\b/,
  /\bcodigo anterior\b/,
  /\bcargad[oa]s? (del|de|desde|por)\b/,
  /\bexcel\b/,
  /\bimportad[oa]s?\b/,
  /\binventario\b/,
  /\b(sku|stock)\b/,
  /\b(creado|conteo|falta)\b/,
  /\bcotizacion c\d+/,
  /[\w.+-]+@[\w-]+\.[\w.-]+/, // correo
  /\b(?:809|829|849)[\s.-]?\d{3}[\s.-]?\d{4}\b/, // teléfono RD
  /\b\d{3}-?\d{7}-?\d\b/, // cédula
  /\b\d{10,}\b/, // cuenta / número largo
  /\b\d{4}[\s-]\d{4}[\s-]\d{4}[\s-]?\d{0,4}\b/, // cuenta/tarjeta en grupos
];
export const isInternalText = (s) => {
  const t = fold(s);
  return t !== "" && INTERNAL.some((re) => re.test(t));
};

export const slugify = (s) =>
  fold(s)
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60)
    .replace(/-+$/g, "");
const idTail = (id, n = 6) =>
  fold(id)
    .replace(/[^a-z0-9]/g, "")
    .slice(-n);
// Estable: el sufijo del id va siempre (no depende de qué otros productos haya).
// No usa el SKU (dato interno).
export const slugOf = (name, id) =>
  `${slugify(name) || "producto"}-${idTail(id)}`;

export const areaOf = (categoryName) => AREA_BY_CATEGORY[fold(categoryName)] ?? null;

export const availabilityOf = (sellable) =>
  sellable <= 0 ? "agotado" : sellable <= LOW_STOCK_MAX ? "pocas" : "disponible";

// En el listado del sistema `stock` ya es lo VENDIBLE (sin lotes vencidos).
export const sellableOf = (v) => {
  const n = Number(String(v.stock ?? "0"));
  return Number.isFinite(n) ? n : 0;
};

const cleanText = (s, max) => String(s ?? "").replace(/\s+/g, " ").trim().slice(0, max);

/** Atributos públicos; omite los que traen texto interno. */
export const cleanAttributes = (raw, stats) => {
  const out = {};
  if (raw && typeof raw === "object" && !Array.isArray(raw))
    for (const [k, v] of Object.entries(raw)) {
      if ((typeof v !== "string" && typeof v !== "number") || !String(v).trim()) continue;
      if (Object.keys(out).length >= 10) break;
      if (isInternalText(k) || isInternalText(String(v))) {
        if (stats) stats.attrsOmitted++;
        continue;
      }
      out[cleanText(k, 40)] = cleanText(v, 60);
    }
  return out;
};

// Solo rutas propias /products/... (sin .. ni caracteres raros).
const SAFE_IMG = /^\/products\/[A-Za-z0-9._\-/]{1,200}\.(webp|jpe?g|png|avif)$/i;
export const safeImagePath = (url) =>
  typeof url === "string" && SAFE_IMG.test(url) && !url.includes("..") && !url.includes("//")
    ? url
    : null;

/** CSV "sku,imageUrl" -> Map(sku -> ruta segura). Líneas inválidas se ignoran. El SKU solo sirve para el cruce. */
export const parsePhotoOverrides = (text) => {
  const m = new Map();
  for (const line of String(text ?? "").split(/\r?\n/).slice(1)) {
    const [sku, url] = line.split(",").map((x) => x.trim());
    const safe = safeImagePath(url);
    if (sku && safe) m.set(sku, safe);
  }
  return m;
};

/** CSV "sku" (con cabecera) -> Set de SKU cuya foto se quita (solo si el producto está publicado). */
export const parseSkuList = (text) =>
  new Set(
    String(text ?? "")
      .split(/\r?\n/)
      .slice(1)
      .map((l) => l.split(",")[0].trim())
      .filter(Boolean),
  );

/** Une tablas de fotos: la primera gana en conflicto. */
export const mergePhotoOverrides = (...maps) => {
  const m = new Map();
  for (const x of maps) for (const [k, v] of x) if (!m.has(k)) m.set(k, v);
  return m;
};

/** Une varios CSV web ([nombre, Map] en orden): gana el primero; conflicto = mismo SKU con foto distinta. */
export const mergeWebFiles = (entries) => {
  const map = new Map();
  const conflicts = [];
  for (const [file, m] of entries)
    for (const [sku, v] of m) {
      if (!map.has(sku)) map.set(sku, { v, file });
      else if (map.get(sku).v !== v) conflicts.push({ sku, kept: map.get(sku).file, other: file });
    }
  return { map: new Map([...map].map(([k, x]) => [k, x.v])), conflicts };
};

export const newStats = () => ({
  read: 0,
  photoOverrides: { applied: 0, unpublished: [], absent: [] },
  photoRemoved: { applied: 0, unpublished: [], absent: [] },
  published: 0,
  excluded: {
    inactive: 0,
    kit: 0,
    sinMapaDeArea: 0,
    sinVariantesActivas: 0,
    nombreOMarcaInterno: 0,
  },
  descriptionsHidden: 0,
  attrsOmitted: 0,
  byArea: { maquillaje: 0, suplementos: 0, "fajas-tenis": 0, ropa: 0 },
});

/** Producto del sistema -> item público v1, o null (y cuenta el motivo). */
export function toPublicItem(p, stats = newStats(), overrides = new Map(), quitar = new Set()) {
  stats.read++;
  if (p.active === false) {
    stats.excluded.inactive++;
    return null;
  }
  if (p.isKit) {
    stats.excluded.kit++;
    return null;
  }
  const area = areaOf(p.category?.name);
  if (!area) {
    stats.excluded.sinMapaDeArea++;
    return null;
  }
  if (isInternalText(p.name) || isInternalText(p.brand)) {
    stats.excluded.nombreOMarcaInterno++;
    return null;
  }
  const variants = (p.variants ?? [])
    .filter((v) => v.active !== false && Number(String(v.price)) > 0)
    .map((v) => {
      const attributes = cleanAttributes(v.attributes, stats);
      return {
        id: String(v.id),
        label: Object.values(attributes).join(" · ") || "Único",
        attributes,
        price: Number(Number(String(v.price)).toFixed(2)),
        availability: availabilityOf(sellableOf(v)),
      };
    })
    .sort((a, b) => a.price - b.price);
  if (!variants.length) {
    stats.excluded.sinVariantesActivas++;
    return null;
  }
  const rawDesc = cleanText(p.description, 1000);
  const hide = isInternalText(rawDesc);
  if (hide) stats.descriptionsHidden++;
  stats.published++;
  stats.byArea[area]++;
  // Excepción de foto: cruce por SKU (producto o variante); el SKU no sale en el item.
  const skus = [p.sku, ...(p.variants ?? []).map((v) => v.sku)].map((x) => String(x ?? "").trim());
  const ovSku = skus.find((k) => k && overrides.has(k));
  const override = ovSku ? overrides.get(ovSku) : null;
  if (override) stats.photoOverrides.applied++;
  // foto-quitar: solo si no hay override y el producto está publicado (aquí ya lo está).
  const quitarIt = !override && skus.some((k) => k && quitar.has(k));
  if (quitarIt) stats.photoRemoved.applied++;
  const photo = override ?? (quitarIt ? null : safeImagePath(p.imageUrl));
  return {
    id: String(p.id),
    slug: slugOf(p.name, p.id),
    name: cleanText(p.name, 200),
    brand: cleanText(p.brand, 100),
    // El contrato v1 pide string: vacío cuando no se publica.
    description: hide ? "" : rawDesc,
    area,
    category: cleanText(p.category.name, 80),
    imageUrl: area === "ropa" && !ropaUrls.includes(photo) ? null : photo,
    variants,
  };
}

/** Lista del sistema -> catálogo v1 (ordenado y sin slugs repetidos). */
export function buildCatalog(products, now = new Date(), overrides = new Map(), quitar = new Set()) {
  const stats = newStats();
  const items = products.map((p) => toPublicItem(p, stats, overrides, quitar)).filter(Boolean);
  // SKU de la tabla sin producto publicado: se reporta (no se fuerza).
  const bySku = (p) => [p.sku, ...(p.variants ?? []).map((v) => v.sku)].map((x) => String(x ?? "").trim());
  const publishedIds = new Set(items.map((i) => i.id));
  for (const k of overrides.keys()) {
    const prods = products.filter((p) => bySku(p).includes(k));
    if (!prods.length) stats.photoOverrides.absent.push(k);
    else if (!prods.some((p) => publishedIds.has(String(p.id)))) stats.photoOverrides.unpublished.push(k);
  }
  for (const k of quitar) {
    const prods = products.filter((p) => bySku(p).includes(k));
    if (!prods.length) stats.photoRemoved.absent.push(k);
    else if (!prods.some((p) => publishedIds.has(String(p.id)))) stats.photoRemoved.unpublished.push(k);
  }
  const seen = new Set();
  for (const i of items) {
    let s = i.slug;
    for (let n = 8; seen.has(s); n += 2) s = `${slugify(i.name) || "producto"}-${idTail(i.id, n)}`;
    i.slug = s;
    seen.add(s);
  }
  items.sort((a, b) => a.area.localeCompare(b.area) || a.name.localeCompare(b.name, "es"));
  return { catalog: { updatedAt: now.toISOString(), items }, stats };
}

// Claves permitidas en el JSON final: cualquier otra hace fallar la validación.
const ITEM_KEYS = ["id", "slug", "name", "brand", "description", "area", "category", "imageUrl", "variants"];
const VAR_KEYS = ["id", "label", "attributes", "price", "availability"];
export function assertWhitelist(catalog) {
  const bad = (m) => {
    throw new Error("Lista blanca violada: " + m);
  };
  const eq = (o, keys, w) => {
    const ks = Object.keys(o).sort().join();
    if (ks !== [...keys].sort().join()) bad(`${w}: claves ${ks}`);
  };
  eq(catalog, ["updatedAt", "items"], "raíz");
  // El respaldo estático NO lleva cantidades: `quantity` solo existe en la API
  // pública en vivo (la tienda no inventa números si la API cae).
  const noQuantity = (o, w) => {
    if ("quantity" in o) bad(`${w}: las cantidades solo salen de la API en vivo, nunca del respaldo estático`);
  };
  for (const i of catalog.items) {
    noQuantity(i, "item");
    eq(i, ITEM_KEYS, "item");
    for (const v of i.variants) {
      noQuantity(v, "variante");
      eq(v, VAR_KEYS, "variante");
    }
  }
  const text = JSON.stringify(catalog);
  for (const k of [
    "costAvg", "wholesalePrice", "supplierId", "minStock", "maxStock", "branchId",
    "barcode", "sku", "lots", "physicalStock", "expiredStock", "stock",
  ])
    if (text.includes(`"${k}"`)) bad("clave prohibida " + k);
  return true;
}
