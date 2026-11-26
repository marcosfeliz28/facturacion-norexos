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

// Filtro de textos internos (escaneo de la tienda real, 26-nov): lo que el
// negocio escribe para sí mismo no debe salir al público. Se compara sobre el
// texto plegado (minúsculas, sin tildes: «dueña» = «duena») y con límite de
// palabra, así «costa» o «proveedora» no coinciden con «costo» / «proveedor».
// Desactivar solo en pruebas: PUBLIC_CATALOG_TEXT_FILTER=off.
export const INTERNAL_WORDS = [
  "pendientes?",
  "duenas?",
  "ojo",
  "por confirmar",
  "por identificar",
  "costos?",
  "cbu",
  "proveedor(?:es)?",
  "bodegas?",
  "ubic\\w*",
  "no vender",
  "revisar",
];
export const INTERNAL_PATTERNS: RegExp[] = [
  new RegExp(`\\b(?:${INTERNAL_WORDS.join("|")})\\b`),
  /[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}/, // correo
  /\b\d{3}-\d{7}-\d\b|\b\d{11}\b/, // cédula
  /\b(?:\+?1[ -]?)?\(?8[024]9\)?[ -]?\d{3}[ -]?\d{4}\b/, // teléfono RD
  /\b\d{3}[-. ]\d{3}[-. ]\d{4}\b/, // teléfono
  /\bcuentas?\b\D{0,20}\d{6,}/, // número de cuenta
];
export const textFilterOn = () =>
  process.env.PUBLIC_CATALOG_TEXT_FILTER?.trim().toLowerCase() !== "off";
