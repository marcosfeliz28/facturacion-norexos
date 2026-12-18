import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const photos = JSON.parse(readFileSync(join(root, "src/ropa-fotos.json"), "utf8"));

for (const url of photos) {
  if (typeof url !== "string" || !url.endsWith(".webp")) throw new Error(`Ruta de Ropa inválida: ${url}`);
  const source = join(root, "public", url);
  for (const width of [400, 640]) {
    const target = source.replace(/\.webp$/, `-${width}.webp`);
    // Mantiene el lienzo cuadrado y el perfil sRGB; solo reduce resolución.
    execFileSync("magick", [source, "-filter", "Lanczos", "-resize", `${width}x${width}`, "-quality", "82", "-define", "webp:method=6", target]);
  }
}

console.log(`Generados ${photos.length * 2} derivados WebP sin reemplazar ${photos.length} originales.`);
