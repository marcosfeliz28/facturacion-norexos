import ropaPhotos from "./ropa-fotos.json";
import type { Product } from "./types";

const approvedRopaPhotos = new Set(ropaPhotos);

/** Solo deriva rutas que corresponden a los 25 originales aprobados. */
export function ropaImageSources(product: Product): { srcSet: string; sizes: string } | null {
  const url = product.imageUrl;
  if (product.area !== "ropa" || !url || !approvedRopaPhotos.has(url)) return null;
  const base = url.replace(/\.webp$/, "");
  return {
    srcSet: `${base}-400.webp 400w, ${base}-640.webp 640w, ${url} 1000w`,
    sizes: "(min-width: 1280px) 281px, (min-width: 1081px) calc(25vw - 28px), (min-width: 768px) calc(33.333vw - 40px), (min-width: 301px) calc(50vw - 22px), calc(100vw - 32px)",
  };
}
