// Post-build: escribe dist/robots.txt y dist/sitemap.xml según VITE_INDEXABLE / VITE_SITE_URL.
// Sin VITE_SITE_URL válida no genera sitemap y robots queda en Disallow.
import { readFileSync, writeFileSync, rmSync, existsSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { robotsTxt, sitemapXml, isIndexable } from "./seo-lib.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const dist = join(root, "dist");
const { VITE_INDEXABLE, VITE_SITE_URL } = process.env;
const catalog = JSON.parse(readFileSync(join(root, "public", "catalog.json"), "utf8"));

writeFileSync(join(dist, "robots.txt"), robotsTxt(VITE_INDEXABLE, VITE_SITE_URL));
const xml = isIndexable(VITE_INDEXABLE, VITE_SITE_URL) ? sitemapXml(catalog, VITE_SITE_URL) : null;
const out = join(dist, "sitemap.xml");
if (xml) writeFileSync(out, xml);
else if (existsSync(out)) rmSync(out);
console.log(xml ? `seo: sitemap.xml con ${catalog.items.length + 4} URLs` : "seo: cerrado (sin sitemap, robots Disallow)");
