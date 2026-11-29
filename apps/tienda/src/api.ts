import { mockCatalog } from "./mock";
import type { Catalog, Product } from "./types";

const URL_BASE: string = import.meta.env.VITE_CATALOG_URL || "/catalog.json";
// Mock en pruebas, en desarrollo sin VITE_CATALOG_URL, o con VITE_USE_MOCK=1.
const USE_MOCK =
  import.meta.env.VITE_USE_MOCK === "1" || import.meta.env.MODE === "test" || (import.meta.env.DEV && !import.meta.env.VITE_CATALOG_URL);

let cache: Promise<Catalog> | null = null;

export function fetchCatalog(): Promise<Catalog> {
  if (USE_MOCK) return Promise.resolve(mockCatalog);
  cache ??= fetch(URL_BASE, { headers: { accept: "application/json" } })
    .then((r) => {
      if (!r.ok) throw new Error(`Catálogo no disponible (${r.status})`);
      return r.json() as Promise<Catalog>;
    })
    .catch((e) => {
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
