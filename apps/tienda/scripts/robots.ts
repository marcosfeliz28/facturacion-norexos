import { normalizeSiteUrl } from "./seo-lib.mjs";

// robots.txt y <meta robots>: cerrados (noindex) hasta el lanzamiento oficial.
// VITE_INDEXABLE=1 los abre.
export const isIndexable = (v: string | undefined) => v === "1";

export function robotsTxt(indexable: boolean, siteUrl?: string): string {
  if (!indexable) return "User-agent: *\nDisallow: /\n";
  const base = normalizeSiteUrl(siteUrl);
  return (
    "User-agent: *\nAllow: /\nDisallow: /carrito\nDisallow: /cotizacion/\n" +
    (base ? `Sitemap: ${base}/sitemap.xml\n` : "")
  );
}

export const robotsMeta = (indexable: boolean) =>
  `<meta name="robots" content="${indexable ? "index,follow" : "noindex,nofollow"}" />`;
