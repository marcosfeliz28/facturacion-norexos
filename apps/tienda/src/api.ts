import { mockCatalog } from "./mock";
import type { Catalog, Product } from "./types";

const URL_BASE: string = import.meta.env.VITE_CATALOG_URL || "/api/public/catalog";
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

export async function fetchProduct(slug: string): Promise<Product | undefined> {
  return (await fetchCatalog()).items.find((p) => p.slug === slug);
}
