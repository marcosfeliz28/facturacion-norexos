// Prerender de SEO tras `vite build`: dist/p/<slug>/index.html con título, descripción,
// canónica, Open Graph y JSON-LD ya escritos, y dist/sitemap.xml. Solo toca dist/.
// La app React monta igual (createRoot): #root llega vacío y useHead reemplaza #ld-json.
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { buildSitemap, normalizeSiteUrl, renderHomeHtml, renderProductHtml } from "./seo-lib.mjs";

const dist = join(dirname(fileURLToPath(import.meta.url)), "..", "dist");
const rawSite = process.env.SITE_URL;
const base = normalizeSiteUrl(rawSite);
if (rawSite && !base) console.warn("[seo] SITE_URL no es un origen http(s) válido: se ignora.");

const template = await readFile(join(dist, "index.html"), "utf8");
const catalog = JSON.parse(await readFile(join(dist, "catalog.json"), "utf8"));
const items = catalog.items ?? [];

await writeFile(join(dist, "index.html"), renderHomeHtml(template));

let pages = 0;
for (const p of items) {
  if (typeof p.slug !== "string" || !/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(p.slug) || p.slug.includes("..")) {
    console.warn(`[seo] slug no válido, se omite: ${JSON.stringify(p.slug)}`);
    continue;
  }
  const dir = join(dist, "p", p.slug);
  await mkdir(dir, { recursive: true });
  await writeFile(join(dir, "index.html"), renderProductHtml(template, p, base));
  pages++;
}
console.log(`[seo] ${pages} páginas de producto prerenderizadas${base ? ` (canónica ${base})` : " (sin SITE_URL: sin canónica ni og:url)"}.`);

if (base) {
  const xml = buildSitemap(items, base, catalog.updatedAt);
  await writeFile(join(dist, "sitemap.xml"), xml);
  console.log(`[seo] sitemap.xml: ${(xml.match(/<url>/g) ?? []).length} URLs (home + productos no agotados).`);
} else {
  console.warn("[seo] SITE_URL no definida: NO se genera sitemap.xml (no se inventa dominio).");
}
