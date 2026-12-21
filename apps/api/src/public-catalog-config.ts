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
  // M1 (verificador): dinero, margen, compras, inventario y cuentas.
  "margen(?:es)?",
  "ganancias?",
  "utilidad(?:es)?",
  "compras?",
  "comprad[oa]s?",
  "compramos",
  "compre",
  "mayorista",
  "mayoristas",
  "mayoreo",
  "costs?",
  "cost",
  "stock",
  "inventarios?",
  "existencias?",
  "quedan",
  "lotes?",
  "vence",
  "vencen",
  "skus?",
  "ctas?",
  "banco",
  "bancari[oa]s?",
  "precio de",
];
export const INTERNAL_PATTERNS: RegExp[] = [
  new RegExp(`\\b(?:${INTERNAL_WORDS.join("|")})\\b`),
  /[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}/, // correo
  /\b\d{3}-\d{7}-\d\b|\b\d{11}\b/, // cédula
  /\b(?:\+?1[ -]?)?\(?8[024]9\)?[ -]?\d{3}[ -]?\d{4}\b/, // teléfono RD
  /\b\d{3}[-. ]\d{3}[-. ]\d{4}\b/, // teléfono
  /\bcuentas?\b\D{0,20}\d{6,}/, // número de cuenta
  // «cuenta con vitamina C» es texto normal; solo «cuenta de/bancaria/…».
  /\bcuentas?\s+(?:de|del|bancari\w*|corriente|ahorros?|numero|nro|no)\b/,
  // Cifras de dinero: $, RD$, «RD 300», «300 pesos», «USD».
  /\$/,
  /\b(?:rd|dop|usd|us)\b\s*\$?\s*\d/,
  /\d[\d.,]*\s*(?:pesos|dolar(?:es)?|usd|dop|rd)\b/,
  // Cifras de inventario: «14 unidades», «quedan 7», «stock 3».
  /\b\d+\s*(?:unidad(?:es)?|unid|uds?|und|unds|units?|pzas?|piezas?|pcs)\b/,
  /\bquedan?\s+(?:solo\s+|solamente\s+|apenas\s+)?\d/,
];

// Atributos de variante: LISTA BLANCA de claves (plegadas: minúsculas, sin
// tildes) y valores cortos. Lo que no pase se omite; el producto se publica.
export const ATTRIBUTE_KEYS = new Set([
  "tono",
  "color",
  "talla",
  "tamano",
  "size",
  "sabor",
  "flavor",
  "presentacion",
  "peso",
  "volumen",
  "modelo",
  "material",
  "variante",
  // equivalentes en inglés
  "shade",
  "tone",
  "weight",
  "volume",
  "model",
  "variant",
]);
export const ATTRIBUTE_VALUE_MAX = 40;
// Heurística del valor (además de ATTRIBUTE_VALUE_MAX y de INTERNAL_PATTERNS):
// se rechaza si trae «%», «$», la palabra «RD», o «stock»/«lote»/«quedan».
// Los dígitos solos son válidos («Nude 02», «30 ml», «2 lb», «XL»).
export const ATTRIBUTE_VALUE_REJECT: RegExp[] = [
  /%/,
  /\$/,
  /\brd\b/,
  /\b(?:stock|lote)\b/,
];

// Tope de productos leídos por consulta (B5) y de consultas a la base por
// minuto (M2); ver docs/tienda/API_PUBLICA_CATALOGO.md.
export const MAX_PRODUCTS_DEFAULT = 5000;
export const GLOBAL_LOADS_PER_MIN_DEFAULT = 20;
export const textFilterOn = () =>
  process.env.PUBLIC_CATALOG_TEXT_FILTER?.trim().toLowerCase() !== "off";

// Vitrina de macgen.store (N1-023, preflight): APAGADA salvo
// PUBLIC_STOREFRONT_ENABLED=on. Apagada, la ruta responde 404 y el CORS es el
// de siempre. Orígenes fijos en código: cambiarlos es decisión revisada.
export const storefrontOn = () =>
  process.env.PUBLIC_STOREFRONT_ENABLED?.trim().toLowerCase() === "on";
export const STOREFRONT_ORIGINS = [
  "https://macgen.store",
  "https://www.macgen.store",
];
