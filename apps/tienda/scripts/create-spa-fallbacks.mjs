import { applyRopa } from "./ropa-build.mjs";
import { access, mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const dist = join(root, "dist");
const index = await readFile(join(dist, "index.html"));
const catalogPath = join(dist, "catalog.json");
const base = JSON.parse(await readFile(catalogPath, "utf8"));
const catalog = applyRopa(base, process.env, process.argv.includes("--ropa") || process.env.MACGEN_ROPA_ACTIVE === "1");
if (catalog !== base) {
  const images = new Set(catalog.items.filter(p => p.area === "ropa").map(p => p.imageUrl));
  await Promise.all([...images].map(url => access(join(dist, url))));
  await writeFile(catalogPath, JSON.stringify(catalog));
}

const routes = new Set([
  "buscar",
  "maquillaje",
  "suplementos",
  "fajas-tenis",
  "ropa",
  "cotizacion/ropa",
  "especiales",
  "carrito",
  "mi-espacio",
  "cotizacion/maquillaje",
  "cotizacion/suplementos",
  "cotizacion/fajas-tenis",
]);

for (const item of catalog.items ?? []) {
  if (typeof item.slug === "string" && item.slug.length > 0) routes.add(`p/${item.slug}`);
}

for (const route of routes) {
  const directory = join(dist, ...route.split("/"));
  await mkdir(directory, { recursive: true });
  await writeFile(join(directory, "index.html"), index);
}

console.log(`Generated ${routes.size} static SPA entry points.`);
