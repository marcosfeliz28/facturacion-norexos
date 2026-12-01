import { createHash } from "node:crypto";
import {
  compileSearch,
  d,
  quantity,
  searchHaystack,
  searchTerms,
} from "@fitstore/shared";
import {
  ATTRIBUTE_KEYS,
  ATTRIBUTE_VALUE_MAX,
  ATTRIBUTE_VALUE_REJECT,
  AREA_BY_CATEGORY,
  INTERNAL_PATTERNS,
  LOW_STOCK_MAX,
  PUBLIC_AREAS,
  textFilterOn,
  type PublicArea,
} from "./public-catalog-config";

// Lista blanca de lo que se lee de la base (sin include, sin safe()). Nada de
// costAvg, wholesalePrice, supplierId, minStock, maxStock, branchId, sku.
export const PUBLIC_PRODUCT_SELECT = {
  id: true,
  name: true,
  brand: true,
  description: true,
  imageUrl: true,
  category: { select: { name: true, requiresExpiry: true } },
  variants: {
    where: { active: true },
    orderBy: { price: "asc" },
    select: {
      id: true,
      attributes: true,
      price: true,
      // Solo para restar lo vencido, igual que catalog.ts sellable(); no sale.
      stock: true,
      lots: {
        where: { qty: { gt: 0 } },
        select: { qty: true, expiryDate: true },
      },
    },
  },
} as const;

export type PublicVariantRow = {
  id: string;
  sku?: string;
  attributes: unknown;
  price: unknown;
  stock: unknown;
  lots: { qty: unknown; expiryDate: Date | null }[];
};
export type PublicProductRow = {
  id: string;
  name: string;
  sku?: string;
  brand: string;
  description: string;
  imageUrl: string | null;
  category: { name: string; requiresExpiry: boolean };
  variants: PublicVariantRow[];
};
export type PublicAvailability = "disponible" | "pocas" | "agotado";
export type PublicVariant = {
  id: string;
  label: string;
  attributes: Record<string, string>;
  price: number;
  availability: PublicAvailability;
  /** Existencia vendible: entero 0..99 (la tienda muestra «99+» en el tope). */
  quantity: number;
};
export type PublicItem = {
  id: string;
  slug: string;
  name: string;
  brand: string;
  description: string;
  area: PublicArea;
  category: string;
  imageUrl: string | null;
  variants: PublicVariant[];
};

const fold = (s: string) =>
  s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().trim();
export const slugify = (s: string) =>
  fold(s)
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80);
export const areaOf = (categoryName: string): PublicArea | null =>
  AREA_BY_CATEGORY[fold(categoryName)] ?? null;
// El slug lleva nombre + cola del id, NUNCA el SKU interno (se vería en la URL).
export const slugOf = (name: string, id: string) =>
  `${slugify(name) || "producto"}-${fold(id)
    .replace(/[^a-z0-9]/g, "")
    .slice(-6)}`.slice(0, 90);

export const availabilityOf = (sellable: number): PublicAvailability =>
  sellable <= 0
    ? "agotado"
    : sellable <= LOW_STOCK_MAX
      ? "pocas"
      : "disponible";

// Vendible = Variant.stock (suma de los almacenes `sellable`; ver
// inventory.ts, `held = warehouse.sellable ? variant.stock : ...`) menos los
// lotes que la venta no toma (vencidos, o sin fecha si la categoría la exige),
// como catalog.ts sellable(). `unsellable` se inyecta (expiredQty de
// inventory.ts) para que este archivo siga puro.
export const sellableQty = (
  v: PublicVariantRow,
  category: { requiresExpiry: boolean },
  unsellable: (
    lots: PublicVariantRow["lots"],
    category: { requiresExpiry: boolean },
  ) => number,
) =>
  Number(
    quantity(d(String(v.stock)).minus(String(unsellable(v.lots, category)))),
  );

/** Tope de visualización de `quantity` (decisión de Marcos, 30-nov-2026). */
export const QUANTITY_CAP = 99;

/**
 * Único dato de existencias que sale a la tienda: la cantidad vendible como
 * entero (hacia abajo, nunca promete una unidad que no hay), mínimo 0 y tope
 * QUANTITY_CAP. Valor no finito = 0. Costos, SKU, proveedores y lotes siguen
 * sin salir.
 */
export const quantityOf = (sellable: number) =>
  Number.isFinite(sellable)
    ? Math.min(QUANTITY_CAP, Math.max(0, Math.floor(sellable)))
    : 0;

const safeImage = (url: string | null) =>
  url && /^(https?:\/\/[^\s\\]{1,990}|\/[^\s/\\][^\s\\]{0,989})$/i.test(url)
    ? url
    : null;

/** ¿El texto trae notas internas, datos de cuenta, teléfonos, cédulas o correos? */
export const hasInternalText = (s: string) => {
  const f = fold(s);
  return INTERNAL_PATTERNS.some((re) => re.test(f));
};

/** Conteos del filtro al construir el snapshot (sin copiar textos). */
export type TextFilterStats = {
  excluded: number;
  noDescription: number;
  noAttribute: number;
};

const cleanAttributes = (
  raw: unknown,
  filter = false,
  stats?: TextFilterStats,
): Record<string, string> => {
  const out: Record<string, string> = {};
  if (raw && typeof raw === "object" && !Array.isArray(raw))
    for (const [k, v] of Object.entries(raw as Record<string, unknown>))
      if (
        (typeof v === "string" || typeof v === "number") &&
        String(v).trim() &&
        Object.keys(out).length < 10
      ) {
        const value = String(v).trim();
        // Lista blanca: clave permitida, valor corto y sin textos internos.
        if (
          filter &&
          !(
            ATTRIBUTE_KEYS.has(fold(k)) &&
            value.length <= ATTRIBUTE_VALUE_MAX &&
            !ATTRIBUTE_VALUE_REJECT.some((re) => re.test(fold(value))) &&
            !hasInternalText(value)
          )
        ) {
          if (stats) stats.noAttribute++;
          continue;
        }
        out[k.slice(0, 40)] = value.slice(0, 60);
      }
  return out;
};

/** Construye un item público, o null si su categoría no se publica / no tiene variantes. */
export function toPublicItem(
  p: PublicProductRow,
  unsellable: Parameters<typeof sellableQty>[2],
  stats?: TextFilterStats,
): PublicItem | null {
  const area = areaOf(p.category.name);
  if (!area) return null;
  const filter = textFilterOn();
  // Nombre o marca con notas internas: el producto no se publica.
  if (filter && (hasInternalText(p.name) || hasInternalText(p.brand))) {
    if (stats) stats.excluded++;
    return null;
  }
  const variants = p.variants.map((v): PublicVariant => {
    const attributes = cleanAttributes(v.attributes, filter, stats);
    const sellable = sellableQty(v, p.category, unsellable);
    return {
      id: v.id,
      label: Object.values(attributes).join(" · ") || "Único",
      attributes,
      price: Number(Number(String(v.price)).toFixed(2)),
      availability: availabilityOf(sellable),
      quantity: quantityOf(sellable),
    };
  });
  if (!variants.length) return null;
  // Descripción con notas internas: se publica el producto sin descripción.
  const internalDesc = filter && hasInternalText(p.description);
  if (internalDesc && stats) stats.noDescription++;
  return {
    id: p.id,
    slug: slugOf(p.name, p.id),
    name: p.name,
    brand: p.brand,
    description: internalDesc ? "" : p.description.slice(0, 1000),
    area,
    category: p.category.name,
    imageUrl: safeImage(p.imageUrl),
    variants,
  };
}

/** Slug repetido o genérico: todos los que chocan llevan el sufijo del id. */
export const uniqueSlugs = (items: PublicItem[]): PublicItem[] => {
  const count = new Map<string, number>();
  for (const i of items) count.set(i.slug, (count.get(i.slug) ?? 0) + 1);
  return items.map((i) =>
    i.slug === "producto" || (count.get(i.slug) ?? 0) > 1
      ? {
          ...i,
          slug: `${i.slug}-${fold(i.id)
            .replace(/[^a-z0-9]/g, "")
            .slice(-6)}`,
        }
      : i,
  );
};

// Texto de búsqueda ya plegado, una vez por item (vive lo que viva el snapshot).
const haystacks = new WeakMap<PublicItem, string>();
const hayOf = (i: PublicItem) => {
  let h = haystacks.get(i);
  if (h === undefined) {
    h = searchHaystack(
      [i.name, i.brand, i.category, ...i.variants.map((v) => v.label)].join(
        " ",
      ),
    );
    haystacks.set(i, h);
  }
  return h;
};

export const filterItems = (
  items: PublicItem[],
  area?: string,
  terms: string[][] = [],
): PublicItem[] => {
  const test = compileSearch(terms);
  return items.filter(
    (i) => (!area || i.area === area) && (!terms.length || test(hayOf(i))),
  );
};

/**
 * `?q=` de la ruta pública: solo letras, números, espacios y . , (decimales).
 * `-`, `/` y `_` separan palabras («omega-3» = «omega 3», como en el POS); el
 * apóstrofo se borra y foldSearch ya lo pliega en el texto del producto.
 */
export const cleanQuery = (q: string) =>
  q
    .replace(/[-/_]/g, " ")
    .replace(/[^\p{L}\p{N}\s.,]/gu, "")
    .trim();

export const MAX_QUERY_CHARS = 60;
export const MAX_QUERY_TERMS = 6;
/**
 * Palabras de `?q=` (plegadas, sin repetir, máx. 6; la `q` se corta a 60
 * caracteres). Sin letra ni número («,», «.», «  ») no cuentan: sin palabras
 * = sin búsqueda. Se calcula una vez por petición.
 */
export const queryTerms = (q: string): string[][] => {
  const seen = new Set<string>();
  return searchTerms(q.slice(0, MAX_QUERY_CHARS))
    .filter((alts) => {
      const k = alts.join("|");
      if (seen.has(k) || !/[\p{L}\p{N}]/u.test(k)) return false;
      seen.add(k);
      return true;
    })
    .slice(0, MAX_QUERY_TERMS);
};
/** Clave de caché: las mismas palabras en cualquier orden o espaciado dan la misma. */
export const termsKey = (terms: string[][]) =>
  terms
    .map((alts) => alts.join("|"))
    .sort()
    .join(",");
export const queryKey = (q: string) => termsKey(queryTerms(q));

export const isPublicArea = (v: string): v is PublicArea =>
  (PUBLIC_AREAS as readonly string[]).includes(v);

export const etagOf = (body: string) =>
  '"' +
  createHash("sha256").update(body).digest("base64url").slice(0, 27) +
  '"';

/** If-None-Match: lista de etags, ignorando el prefijo débil W/ (nginx gzip). */
export const etagMatches = (header: string | undefined, etag: string) =>
  (header ?? "").split(",").some((t) => t.trim().replace(/^W\//, "") === etag);

/**
 * Caché en memoria de un solo valor con vencimiento. La carga tiene tope de
 * tiempo; si falla o se pasa, se sirve el valor anterior (stale) y se reintenta
 * en `retryMs`, pero solo hasta `maxStaleMs` desde la última carga buena: más
 * viejo que eso el error sube (precios y existencias ya no son de fiar).
 * Sin valor anterior, el error sube.
 */
export class CatalogCacheError extends Error {
  override name = "CatalogCacheError";
}

/** Qué pasó en una carga fallida (para registrar sin inundar). */
export type LoadFailure = {
  /** Primera falla seguida: la caché pasa a servir el valor viejo. */
  first: boolean;
  /** Ya no hay valor servible: la petición termina en 503. */
  tooOld: boolean;
};

export class TtlCache<T> {
  private value?: { at: number; loadedAt: number; data: T };
  private failing = false;
  private pending?: Promise<T>;
  // La consulta real, hasta que termine de verdad (el tope de tiempo no la
  // cancela): un reintento se une a ella en vez de abrir otra conexión.
  private run?: { at: number; p: Promise<T> };
  constructor(
    private readonly ttlMs: number,
    private readonly now: () => number = Date.now,
    private readonly timeoutMs = 8_000,
    private readonly retryMs = 10_000,
    private readonly maxStaleMs = 600_000,
    private readonly runCapMs = 60_000,
    private readonly onFail?: (e: unknown, info: LoadFailure) => void,
  ) {}
  private fail(e: unknown, info: LoadFailure) {
    try {
      this.onFail?.(e, info);
    } catch {
      // registrar nunca debe tumbar la respuesta
    }
  }
  /** El último valor sirve porque la última carga falló. */
  get stale() {
    return this.failing;
  }
  private tooOld() {
    return !this.value || this.now() - this.value.loadedAt > this.maxStaleMs;
  }
  async get(load: () => Promise<T>): Promise<T> {
    if (this.value && this.now() - this.value.at < this.ttlMs) {
      if (this.failing && this.tooOld()) {
        const e = new CatalogCacheError("catálogo vencido sin poder renovarse");
        this.fail(e, { first: false, tooOld: true });
        throw e;
      }
      return this.value.data;
    }
    // Una sola carga a la vez: un golpe de visitas no multiplica consultas.
    this.pending ??= this.withTimeout(this.start(load))
      .catch((e) => {
        if (!this.value) {
          this.fail(e, { first: true, tooOld: true });
          throw e;
        }
        const first = !this.failing;
        this.failing = true;
        this.value.at =
          this.now() - this.ttlMs + Math.min(this.retryMs, this.ttlMs);
        const tooOld = this.tooOld();
        this.fail(e, { first, tooOld });
        if (tooOld) throw e;
        return this.value.data;
      })
      .finally(() => {
        this.pending = undefined;
      });
    return this.pending;
  }
  private start(load: () => Promise<T>) {
    // Pasado `runCapMs` se da por perdida y se permite otra.
    if (this.run && this.now() - this.run.at < this.runCapMs) return this.run.p;
    const r = { at: this.now(), p: undefined as unknown as Promise<T> };
    r.p = load()
      .then((data) => {
        // Una consulta perdida (más de runCapMs) que termina tarde no pisa
        // el valor de la que la reemplazó.
        if (this.run !== r) return data;
        this.value = { at: this.now(), loadedAt: this.now(), data };
        this.failing = false;
        return data;
      })
      .finally(() => {
        if (this.run === r) this.run = undefined;
      });
    this.run = r;
    return r.p;
  }
  private withTimeout(p: Promise<T>) {
    let timer: ReturnType<typeof setTimeout>;
    return Promise.race([
      p,
      new Promise<never>((_, rej) => {
        timer = setTimeout(
          () => rej(new CatalogCacheError("tiempo de carga agotado")),
          this.timeoutMs,
        );
      }),
    ]).finally(() => clearTimeout(timer));
  }
}

/** IPv6 se agrupa por /64 (un cliente recibe un /64 entero); IPv4 igual. */
export const limitKey = (ip: string) => {
  if (!ip.includes(":") || ip.includes(".")) return ip;
  const [head, tail = ""] = ip.split("::");
  const h = head ? head.split(":") : [];
  const t = ip.includes("::") && tail ? tail.split(":") : [];
  const groups = ip.includes("::")
    ? [...h, ...Array(Math.max(0, 8 - h.length - t.length)).fill("0"), ...t]
    : h;
  return (
    groups
      .slice(0, 4)
      .map((g) => (parseInt(g, 16) || 0).toString(16))
      .join(":") + "::/64"
  );
};

/** Respuestas ya serializadas (cuerpo + ETag) por clave; sale la más antigua. */
export class ReplyCache {
  private readonly m = new Map<
    string,
    { text: string; etag: string; bytes: number }
  >();
  private bytes = 0;
  // Tope en claves Y en bytes: una respuesta grande (el catálogo entero) no
  // debe multiplicarse por 200 en la memoria de la caja.
  constructor(
    private readonly max = 200,
    private readonly maxBytes = 8 * 1024 * 1024,
  ) {}
  get(key: string) {
    const v = this.m.get(key);
    if (v) {
      this.m.delete(key);
      this.m.set(key, v);
    }
    return v;
  }
  set(key: string, text: string) {
    // El ETag no cuenta `updatedAt` (cambia con cada renovación del snapshot):
    // mientras los items no cambien, el 304 sigue sirviendo.
    const v = {
      text,
      etag: etagOf(text.replace(/^\{"updatedAt":"[^"]*",/, "{")),
      bytes: Buffer.byteLength(text),
    };
    if (v.bytes > this.maxBytes) return v; // no cabe: se sirve sin guardar
    this.drop(key);
    this.m.set(key, v);
    this.bytes += v.bytes;
    while (this.m.size > this.max || this.bytes > this.maxBytes)
      this.drop(this.m.keys().next().value as string);
    return v;
  }
  private drop(key: string) {
    const old = this.m.get(key);
    if (old) this.bytes -= old.bytes;
    this.m.delete(key);
  }
  get size() {
    return this.m.size;
  }
}

export const parseOrigins = (value: string | undefined) =>
  (value ?? "")
    .split(",")
    .map((o) => o.trim().replace(/\/+$/, ""))
    .filter((o) => /^https?:\/\/[^\s*]+$/i.test(o));
