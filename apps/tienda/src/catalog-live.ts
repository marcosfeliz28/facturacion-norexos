import { QUANTITY_CAP } from "./existencias";
import { AREAS, type Area, type Availability, type Catalog, type Product, type Variant } from "./types";

// Lectura en vivo del catálogo público (solo GET). Todo lo que llega de la red
// pasa por `sanitizeCatalog`: se COPIA campo por campo (lista blanca), así que
// nada fuera del contrato v1 llega a la tienda aunque la API lo mandara.

const AVAILABILITIES: readonly Availability[] = ["disponible", "pocas", "agotado"];
const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
// Solo estas claves de atributo se muestran (misma lista que la API pública).
const ATTR_KEYS = new Set([
  "tono", "color", "talla", "tamano", "size", "sabor", "flavor", "presentacion", "peso", "volumen", "modelo", "material", "variante",
  "shade", "tone", "weight", "volume", "model", "variant",
]);
const fold = (k: string) => k.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const str = (v: unknown): v is string => typeof v === "string";

function cleanVariant(raw: unknown): Variant | null {
  if (!isObj(raw)) return null;
  const { id, label, attributes, price, availability, quantity } = raw;
  if (!str(id) || !id || !str(label) || !label.trim()) return null;
  if (typeof price !== "number" || !Number.isFinite(price) || price < 0) return null;
  if (!AVAILABILITIES.includes(availability as Availability)) return null;
  const attrs: Record<string, string> = {};
  if (isObj(attributes))
    for (const [k, v] of Object.entries(attributes))
      if (str(v) && v.trim() && ATTR_KEYS.has(fold(k))) attrs[k] = v;
  const out: Variant = { id, label, attributes: attrs, price, availability: availability as Availability };
  // Cantidad: solo entero 0..99 y coherente con la disponibilidad. Si no, se
  // descarta únicamente el número (nunca la variante) y no se inventa otro.
  if (typeof quantity === "number" && Number.isInteger(quantity) && quantity >= 0 && quantity <= QUANTITY_CAP && (quantity === 0) === (availability === "agotado"))
    out.quantity = quantity;
  return out;
}

function cleanProduct(raw: unknown): Product | null {
  if (!isObj(raw)) return null;
  const { id, slug, name, brand, description, area, category, imageUrl, variants } = raw;
  if (!str(id) || !id || !str(slug) || !SLUG.test(slug)) return null;
  if (!str(name) || !name.trim() || !str(brand) || !str(category) || !category.trim()) return null;
  if (!AREAS.includes(area as Area) || !Array.isArray(variants)) return null;
  const vs: Variant[] = [];
  const seen = new Set<string>();
  for (const v of variants) {
    const c = cleanVariant(v);
    if (c && !seen.has(c.id)) { seen.add(c.id); vs.push(c); }
  }
  if (!vs.length) return null;
  return {
    id, slug, name, brand,
    description: str(description) ? description : "",
    area: area as Area,
    category,
    imageUrl: str(imageUrl) && imageUrl.trim() ? imageUrl : null,
    variants: vs,
  };
}

/**
 * Valida y copia un catálogo recibido. Devuelve null si la raíz no sirve
 * (no es objeto, `updatedAt` inválido, sin lista, o sin ningún producto válido).
 * Los productos/variantes inválidos o repetidos se descartan uno a uno.
 */
export function sanitizeCatalog(raw: unknown): Catalog | null {
  if (!isObj(raw) || !str(raw.updatedAt) || Number.isNaN(new Date(raw.updatedAt).getTime()) || !Array.isArray(raw.items)) return null;
  const items: Product[] = [];
  const ids = new Set<string>();
  const slugs = new Set<string>();
  for (const r of raw.items) {
    const p = cleanProduct(r);
    if (!p || ids.has(p.id) || slugs.has(p.slug)) continue;
    ids.add(p.id);
    slugs.add(p.slug);
    items.push(p);
  }
  return items.length ? { updatedAt: raw.updatedAt, items } : null;
}

const isAbsoluteHttp = (u: string) => /^https?:\/\/\S+$/i.test(u);

/**
 * La API en vivo manda precio, disponibilidad y textos; las FOTOS vienen de la
 * copia estática (curadas, servidas desde la propia tienda, que es lo que
 * permite la política de seguridad de contenido). Un producto solo presente en
 * vivo usa su imagen únicamente si es una URL absoluta; una ruta relativa del
 * POS no resolvería en el dominio de la tienda y se deja sin foto.
 */
export function mergeImages(live: Catalog, fallback: Catalog | null): Catalog {
  const photo = new Map((fallback?.items ?? []).map((p) => [p.id, p.imageUrl]));
  return {
    updatedAt: live.updatedAt,
    items: live.items.map((p) => {
      const own = photo.get(p.id);
      if (p.area === "ropa") {
        // Solo rutas internas verificadas para esta colección. Nunca inferir la foto por nombre.
        const imageUrl = [p.imageUrl, own].find(url => url && ropaPhotos.has(url)) ?? null;
        return { ...p, imageUrl };
      }
      const imageUrl = own ?? (p.imageUrl && isAbsoluteHttp(p.imageUrl) ? p.imageUrl : null);
      return imageUrl === p.imageUrl ? p : { ...p, imageUrl };
    }),
  };
}

// Solo la copia estática puede declarar un lote aprobado para un origen sin Ropa.
// La fecha de esa copia no cambia cuando se actualizan las demás áreas.
const selections = new WeakMap<Catalog, { apiUrl: string; date: string }>();
export function ropaSnapshotDate(c: Catalog) {
  return selections.get(c)?.date;
}

function staticCatalog(raw: unknown): Catalog | null {
  const c = sanitizeCatalog(raw);
  if (!c || !isObj(raw)) return c;
  const policy = raw.ropaSelection;
  if (!isObj(policy)) return c;
  const ids = new Set(Array.isArray(policy.ids) ? policy.ids.filter(str) : []);
  c.items = c.items.filter(p => p.area !== "ropa" ||
    (ids.has(p.id) && p.category === "Ropa deportiva" && p.imageUrl && ropaPhotos.has(p.imageUrl)));
  for (const p of c.items) {
    if (p.area === "ropa") for (const v of p.variants) delete v.quantity;
  }
  const day = policy.exportDate;
  const validDay = str(day) && /^\d{4}-\d\d-\d\d$/.test(day) &&
    Number.isFinite(Date.parse(day)) && new Date(day).toISOString().startsWith(day);
  if (str(policy.apiUrl) && policy.apiUrl)
    selections.set(c, { apiUrl: policy.apiUrl, date: validDay ? day : c.updatedAt });
  return c.items.length ? c : null;
}

function combine(live: Catalog, fallback: Catalog | null, url: string): Catalog {
  const result = mergeImages(live, fallback);
  const policy = fallback && selections.get(fallback);
  // Si el origen ya sirve Ropa, no heredar la política en refrescos posteriores.
  if (!fallback || !policy || policy.apiUrl !== url || live.items.some(p => p.area === "ropa")) return result;
  const ids = new Set(result.items.map(p => p.id));
  const slugs = new Set(result.items.map(p => p.slug));
  const variants = new Set(result.items.flatMap(p => p.variants.map(v => v.id)));
  for (const p of fallback.items) {
    if (p.area !== "ropa" || ids.has(p.id) || slugs.has(p.slug) || p.variants.some(v => variants.has(v.id))) continue;
    result.items.push(p);
    for (const v of p.variants) variants.add(v.id);
  }
  selections.set(result, policy);
  return result;
}

const backups = new WeakSet<Catalog>();
export const isBackup = (catalog: Catalog) => backups.has(catalog);

export interface LoadOptions {
  /** URL de la API pública (VITE_CATALOG_API_URL). Vacía = solo catálogo estático. */
  apiUrl?: string;
  /** Copia estática (por defecto /catalog.json). */
  staticUrl: string;
  /** Tiempo máximo de la API en vivo antes de caer al respaldo. */
  timeoutMs?: number;
  /** Tiempo máximo de la copia estática: pasado esto falla y la pantalla ofrece reintentar. */
  staticTimeoutMs?: number;
  fetchImpl?: typeof fetch;
}

export const LIVE_TIMEOUT_MS = 4000;
export const STATIC_TIMEOUT_MS = 15000;

async function getJson(fetchImpl: typeof fetch, url: string, timeoutMs?: number): Promise<unknown> {
  const ctl = timeoutMs ? new AbortController() : null;
  const timer = ctl && setTimeout(() => ctl.abort(), timeoutMs);
  try {
    // Solo GET, sin cookies ni credenciales: la ruta pública no las usa.
    const r = await fetchImpl(url, { method: "GET", headers: { accept: "application/json" }, credentials: "omit", signal: ctl?.signal });
    if (!r.ok) throw new Error(`Catálogo no disponible (${r.status})`);
    return await r.json();
  } finally {
    if (timer) clearTimeout(timer);
  }
}

/**
 * Catálogo en vivo con respaldo. Orden: API (con tope de tiempo, validada) y,
 * si falla, tarda, o trae datos inservibles, `catalog.json`. Solo falla si
 * ninguna de las dos fuentes sirve.
 */
export async function loadCatalog(o: LoadOptions): Promise<Catalog> {
  const f = o.fetchImpl ?? fetch;
  const staticP = getJson(f, o.staticUrl, o.staticTimeoutMs ?? STATIC_TIMEOUT_MS).then(staticCatalog, () => null);
  if (o.apiUrl) {
    const live = await getJson(f, o.apiUrl, o.timeoutMs ?? LIVE_TIMEOUT_MS).then(sanitizeCatalog, () => null);
    if (live) return combine(live, await staticP, o.apiUrl);
  }
  const fallback = await staticP;
  if (!fallback) throw new Error("Catálogo no disponible");
  if (o.apiUrl) backups.add(fallback);
  return fallback;
}

/** Una falla de red no debe reemplazar datos recientes por una copia antigua. */
export async function refreshCatalog(previous: Catalog, url: string, request: typeof fetch = fetch): Promise<Catalog | null> {
  const incoming = await getJson(request, url, LIVE_TIMEOUT_MS).then(sanitizeCatalog, () => null);
  if (!incoming || Date.parse(incoming.updatedAt) < Date.parse(previous.updatedAt)) return null;
  return combine(incoming, previous, url);
}

const ropaPhotos = new Set([
  "/products/fotos/fajas/bra-sq333-azul-marino.webp",
  "/products/fotos/fajas/bra-sq333-azul.webp",
  "/products/fotos/fajas/bra-sq333-blanco.webp",
  "/products/fotos/fajas/bra-sq333-lila.webp",
  "/products/fotos/fajas/bra-sq333-negro.webp",
  "/products/fotos/fajas/jumpsuit-sq3003-coffee.webp",
  "/products/fotos/fajas/jumpsuit-sq3003-gris.webp",
  "/products/fotos/fajas/jumpsuit-sq3003-negro.webp",
  "/products/fotos/fajas/jumpsuit-sq3003-rojo-cereza.webp",
  "/products/fotos/fajas/short-sq3003-beige.webp",
  "/products/fotos/fajas/short-sq3003-cafe-oscuro.webp",
  "/products/fotos/fajas/short-sq3003-negro.webp",
  "/products/fotos/fajas/short-sq3003-rojo.webp",
  "/products/fotos/fajas/short-sq3003-rosa-suave.webp",
  "/products/fotos/fajas/top-sq3003-beige.webp",
  "/products/fotos/fajas/top-sq3003-cafe-oscuro.webp",
  "/products/fotos/fajas/top-sq3003-negro.webp",
  "/products/fotos/fajas/top-sq3003-rojo.webp",
  "/products/fotos/fajas/top-sq3003-rosa-suave.webp",
]);
