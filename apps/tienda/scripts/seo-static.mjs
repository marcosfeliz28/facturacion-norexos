// SEO estático después de Vite: sitemap con todas las fichas y <head> propio por ruta.
// Sin precios ni stock en el HTML estático (los precios solo los pinta la app).
// No abre la tienda a Google: eso sigue dependiendo de VITE_INDEXABLE (robots.txt y <meta robots>).

import { brandIndex } from "../src/marcas.mjs";

export const DEFAULT_SITE_URL = "https://macgen.store";

/** Mismas etiquetas que src/types.ts AREA_LABEL. */
export const AREA_LABEL = { maquillaje: "Maquillaje", suplementos: "Suplementos", "fajas-tenis": "Fajas y tenis", ropa: "Ropa" };

/** Dominio público: VITE_SITE_URL o macgen.store, sin barra final (igual que src/seo.ts). */
export function siteBase(raw) {
  const v = String(raw ?? "").trim().replace(/\/+$/, "");
  return /^https?:\/\//.test(v) ? v : DEFAULT_SITE_URL;
}

const esc = s => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const publicBrand = b => (b && !/nexora/i.test(b) ? b : "");

/** Igual que productMetaDescription de src/seo.ts: nombre, marca pública y categoría. */
export function productMetaDescription(p) {
  const brand = publicBrand(p.brand) ? ` de ${p.brand}` : "";
  return `${p.name}${brand}. ${p.category} en MACGEN.`.slice(0, 160);
}

/** Rutas que van al sitemap: portada, áreas, especiales, marcas y cada ficha. Nunca carrito, cotización, búsqueda ni Mi espacio. */
export function sitemapPaths(catalog) {
  const paths = ["/", "/maquillaje", "/suplementos", "/fajas-tenis", "/ropa", "/especiales", "/marcas", ...brandIndex(catalog?.items ?? []).map(b => `/marca/${b.slug}`)];
  const seen = new Set();
  for (const item of catalog?.items ?? []) {
    if (typeof item.slug === "string" && item.slug && !seen.has(item.slug)) {
      seen.add(item.slug);
      paths.push(`/p/${encodeURIComponent(item.slug)}`);
    }
  }
  return paths;
}

export function sitemapXml(paths, siteUrl) {
  const base = siteBase(siteUrl);
  const urls = paths.map(p => `  <url><loc>${esc(base + p)}</loc></url>`).join("\n");
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls}\n</urlset>\n`;
}

/** <head> de una ruta estática (sin barra inicial), o null si la ruta no se indexa. */
export function headFor(route, catalog) {
  if (route.startsWith("p/")) {
    const slug = route.slice(2);
    const p = (catalog?.items ?? []).find(i => i.slug === slug);
    if (!p) return null;
    const label = AREA_LABEL[p.area] ?? "";
    return {
      title: `${p.name}${label ? ` | ${label}` : ""} | MACGEN`,
      description: productMetaDescription(p),
      path: `/p/${encodeURIComponent(slug)}`,
      image: typeof p.imageUrl === "string" && p.imageUrl.startsWith("/") ? p.imageUrl : null,
      type: "product",
    };
  }
  if (route.startsWith("marca/")) {
    const brand = brandIndex(catalog?.items ?? []).find(b => `marca/${b.slug}` === route);
    return brand ? { title: `${brand.name} | MACGEN`, description: `Productos ${brand.name} en el catálogo de MACGEN.`, path: `/${route}`, image: null, type: "website" } : null;
  }
  if (route === "marcas") {
    return { title: "Marcas | MACGEN", description: "Todas las marcas del catálogo de MACGEN.", path: "/marcas", image: null, type: "website" };
  }
  if (route in AREA_LABEL) {
    return { title: `${AREA_LABEL[route]} | MACGEN`, description: `Catálogo de ${AREA_LABEL[route].toLowerCase()}.`, path: `/${route}`, image: null, type: "website" };
  }
  if (route === "especiales") {
    return { title: "Especiales | MACGEN", description: "Especiales de MACGEN: productos seleccionados con los precios del catálogo.", path: "/especiales", image: null, type: "website" };
  }
  return null;
}

const TITLE = /<title>[^<]*<\/title>/;
const DESCRIPTION = /<meta name="description" content="[^"]*"\s*\/?>/;

/** Pone título, descripción, canonical y Open Graph de la ruta en el index.html ya construido. */
export function injectHead(html, head, siteUrl) {
  if (!head) return html;
  if (!TITLE.test(html) || !DESCRIPTION.test(html) || !html.includes("</head>")) {
    throw new Error("SEO: index.html sin <title>, <meta description> o </head>");
  }
  const base = siteBase(siteUrl);
  const url = base + head.path;
  const og = [
    `<link rel="canonical" href="${esc(url)}" />`,
    `<meta property="og:type" content="${head.type}" />`,
    `<meta property="og:url" content="${esc(url)}" />`,
    `<meta property="og:title" content="${esc(head.title)}" />`,
    `<meta property="og:description" content="${esc(head.description)}" />`,
    ...(head.image ? [`<meta property="og:image" content="${esc(base + head.image)}" />`] : []),
  ].join("\n    ");
  return html
    .replace(TITLE, `<title>${esc(head.title)}</title>`)
    .replace(DESCRIPTION, `<meta name="description" content="${esc(head.description)}" />`)
    .replace("</head>", `  ${og}\n  </head>`);
}
