// Las vistas previas y servicios de validación nunca heredan la indexación pública.
export const isIndexable = (v: string | undefined, service?: string, preview?: string) =>
  preview !== "true" && (service ? service === "macgen-tienda" : v === "1");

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
