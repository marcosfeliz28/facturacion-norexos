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
  if (!str(id) || !id || !str(slug)) return null;
  const canonicalSlug = slug.replace(/-{2,}/g, "-");
  if (!SLUG.test(canonicalSlug)) return null;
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
    id, slug: canonicalSlug, name, brand,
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
  const curated = new Map((fallback?.items ?? []).map((p) => [p.id, p]));
  const reserved = new Set(fallback?.items.map(p => p.slug));
  const used = new Set<string>();
  return {
    updatedAt: live.updatedAt,
    items: live.items.map((p) => {
      const own = curated.get(p.id);
      const imageUrl = own?.imageUrl ?? (p.imageUrl && isAbsoluteHttp(p.imageUrl) ? p.imageUrl : null);
      let slug = own?.slug ?? p.slug;
      for (let i = 2; used.has(slug) || (!own && reserved.has(slug)); i++) slug = p.slug + "-" + i;
      used.add(slug);
      // El campo libre del POS contiene notas de importación, no texto editorial.
      const description = own?.description.trim() || p.name + " · " + p.category + ". " +
        (p.variants.length > 1 ? "Elige una opción para consultar su precio y disponibilidad." :
          "Consulta el precio en pesos dominicanos y confirma la disponibilidad al cotizar.");
      return { ...p, slug, description, imageUrl };
    }),
  };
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
  const staticP = getJson(f, o.staticUrl, o.staticTimeoutMs ?? STATIC_TIMEOUT_MS).then(sanitizeCatalog, () => null);
  if (o.apiUrl) {
    const live = await getJson(f, o.apiUrl, o.timeoutMs ?? LIVE_TIMEOUT_MS).then(sanitizeCatalog, () => null);
    if (live) return mergeImages(live, await staticP);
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
  return mergeImages(incoming, previous);
}
