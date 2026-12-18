// robots.txt y <meta robots>: cerrados (noindex) hasta el lanzamiento oficial.
// VITE_INDEXABLE=1 los abre.
export const isIndexable = (v: string | undefined) => v === "1";

export function robotsTxt(indexable: boolean, siteUrl?: string): string {
  if (!indexable) return "User-agent: *\nDisallow: /\n";
  const base = (siteUrl ?? "").replace(/\/+$/, "");
  return (
    "User-agent: *\nAllow: /\nDisallow: /carrito\nDisallow: /cotizacion/\n" +
    (/^https?:\/\//.test(base) ? `Sitemap: ${base}/sitemap.xml\n` : "")
  );
}

export const robotsMeta = (indexable: boolean) =>
  `<meta name="robots" content="${indexable ? "index,follow" : "noindex,nofollow"}" />`;

// Dominio real por defecto; VITE_SITE_URL lo reemplaza (p. ej. un dominio de pruebas).
export const DEFAULT_SITE_URL = "https://macgen.store";
// Sitemap base de Vite; scripts/create-spa-fallbacks.mjs lo reemplaza después del build con todas las fichas.
export function sitemapXml(siteUrl?: string): string {
  const raw = (siteUrl ?? "").replace(/\/+$/, "");
  const base = /^https?:\/\//.test(raw) ? raw : DEFAULT_SITE_URL;
  const urls = ["/", "/maquillaje", "/suplementos", "/fajas-tenis", "/ropa"]
    .map((p) => `  <url><loc>${base}${p}</loc></url>`)
    .join("\n");
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls}\n</urlset>\n`;
}
