import { loadCatalog } from "./catalog-live";
import { mockCatalog } from "./mock";
import type { Catalog, Product } from "./types";

const URL_BASE: string = import.meta.env.VITE_CATALOG_URL || "/catalog.json";
// API pública de solo lectura (GET /api/public/catalog). Sin esta variable la
// tienda usa solo la copia estática, como antes.
export const API_URL: string = (import.meta.env.VITE_CATALOG_API_URL || "").trim();
// Mock en pruebas, en desarrollo sin catálogo configurado, o con VITE_USE_MOCK=1.
const USE_MOCK =
  import.meta.env.VITE_USE_MOCK === "1" ||
  import.meta.env.MODE === "test" ||
  (import.meta.env.DEV && !import.meta.env.VITE_CATALOG_URL && !API_URL);

let cache: Promise<Catalog> | null = null;

export function fetchCatalog(): Promise<Catalog> {
  if (USE_MOCK) return Promise.resolve(mockCatalog);
  cache ??= loadCatalog({ apiUrl: API_URL, staticUrl: URL_BASE }).catch((e) => {
    cache = null;
    throw e;
  });
  return cache;
}

/** Busca por slug (`nombre-<6 id>`). Tolera mayúsculas y espacios alrededor. */
export function findProduct(catalog: Catalog, slug: string): Product | null {
  const key = slug.trim().toLowerCase();
  if (!key) return null;
  return catalog.items.find((p) => p.slug === key) ?? null;
}

export async function getProduct(slug: string): Promise<Product | null> {
  return findProduct(await fetchCatalog(), slug);
}
