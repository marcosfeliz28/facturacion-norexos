import type { Product, Variant } from "./types";

// Cantidades en vivo (decisión de Marcos, 30-nov-2026). Solo la API pública en
// vivo trae `quantity`; si cae, el respaldo estático no lo trae y la tienda
// muestra únicamente disponible/pocas/agotado, sin inventar números.

/** Tope de visualización: la API nunca manda más de 99. */
export const QUANTITY_CAP = 99;

const shown = (n: number) => (n >= QUANTITY_CAP ? `${QUANTITY_CAP}+` : String(n));

/** ¿La variante tiene un número que se pueda mostrar con honestidad? */
const countable = (v: Variant): v is Variant & { quantity: number } =>
  v.availability !== "agotado" && typeof v.quantity === "number" && v.quantity > 0;

/** «Quedan 7», «Queda 1», «Quedan 99+»; null si no hay número fiable o está agotada. */
export function variantQuantityLabel(v: Variant): string | null {
  if (!countable(v)) return null;
  return `${v.quantity === 1 ? "Queda" : "Quedan"} ${shown(v.quantity)}`;
}

/**
 * Total disponible del producto para el listado. Solo si TODAS las variantes
 * con existencia traen número (si falta alguna, el total sería inventado).
 */
export function productQuantityLabel(p: Product): string | null {
  const inStock = p.variants.filter((v) => v.availability !== "agotado");
  if (!inStock.length || !inStock.every(countable)) return null;
  const total = inStock.reduce((sum, v) => sum + (v as Variant & { quantity: number }).quantity, 0);
  return `${shown(total)} ${total === 1 ? "disponible" : "disponibles"}`;
}
