// Funciones puras de SEO de build: robots.txt, <meta robots> y sitemap.xml.
// Todo apagado mientras VITE_INDEXABLE != 1 o falte VITE_SITE_URL (valida http/https).
const AREAS = ["maquillaje", "suplementos", "fajas-tenis"];

/** Base del sitio sin barra final, o "" si falta/no es http(s). */
export function siteBase(siteUrl) {
  const b = String(siteUrl ?? "").trim().replace(/\/+$/, "");
  return /^https?:\/\/[^\s/]+(\/[^\s]*)?$/.test(b) ? b : "";
}

/** Abierto a buscadores solo con VITE_INDEXABLE=1 Y una VITE_SITE_URL válida. */
export const isIndexable = (indexable, siteUrl) => indexable === "1" && siteBase(siteUrl) !== "";

export function robotsTxt(indexable, siteUrl) {
  if (!isIndexable(indexable, siteUrl)) return "User-agent: *\nDisallow: /\n";
  return `User-agent: *\nAllow: /\nDisallow: /carrito\nDisallow: /cotizacion/\nSitemap: ${siteBase(siteUrl)}/sitemap.xml\n`;
}

export const robotsMeta = (open) => `<meta name="robots" content="${open ? "index,follow" : "noindex,nofollow"}" />`;

const esc = (s) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** sitemap.xml o null si no hay URL base válida. lastmod = catalog.updatedAt. */
export function sitemapXml(catalog, siteUrl) {
  const base = siteBase(siteUrl);
  if (!base) return null;
  const d = new Date(catalog.updatedAt);
  const lastmod = Number.isNaN(d.getTime()) ? "" : `<lastmod>${d.toISOString()}</lastmod>`;
  const paths = ["/", ...AREAS.map((a) => `/${a}`), ...catalog.items.map((p) => `/p/${encodeURIComponent(p.slug)}`)];
  const urls = paths.map((p) => `  <url><loc>${esc(base + (p === "/" ? "/" : p))}</loc>${lastmod}</url>`);
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.join("\n")}\n</urlset>\n`;
}
