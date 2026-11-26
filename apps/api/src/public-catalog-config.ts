// Tienda online (F1): qué categorías del sistema se publican y en qué área.
// Constante a propósito: cambiar qué se publica es una decisión de negocio y
// se revisa en el código. Categoría sin entrada aquí = NO se publica.
export const PUBLIC_AREAS = [
  "maquillaje",
  "suplementos",
  "fajas-tenis",
] as const;
export type PublicArea = (typeof PUBLIC_AREAS)[number];

// Clave: nombre de categoría en minúsculas y sin tildes.
export const AREA_BY_CATEGORY: Record<string, PublicArea> = {
  maquillaje: "maquillaje",
  suplementos: "suplementos",
  fajas: "fajas-tenis",
  tenis: "fajas-tenis",
  calzado: "fajas-tenis",
};

// «pocas» cuando lo vendible es 1..LOW_STOCK_MAX unidades. No sale de
// Product.minStock (ese dato es interno y no se expone ni se usa aquí).
export const LOW_STOCK_MAX = 3;
export const CACHE_TTL_MS = 45_000;
export const CACHE_CONTROL = "public, max-age=30, stale-while-revalidate=60";
// Mientras se sirve el valor anterior (la base falló) el borde no debe guardarlo.
export const STALE_CACHE_CONTROL = "public, max-age=5";
