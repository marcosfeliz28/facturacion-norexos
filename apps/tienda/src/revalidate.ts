import type { CartLine } from "./cart";
import type { Catalog } from "./types";

/** Estado de una línea del carrito frente al catálogo cargado. */
export type LineStatus = "ok" | "precio" | "agotado" | "retirado";

export interface CheckedLine {
  /** Línea tal como se guardó. */
  saved: CartLine;
  /** Línea con precio y nombre vigentes del catálogo (igual a `saved` si no se encontró). */
  line: CartLine;
  status: LineStatus;
  /** Precio guardado, solo si cambió. */
  previousPrice?: number;
}

/**
 * Contrasta cada línea con el catálogo cargado: precio vigente, disponibilidad y si el producto
 * o la variante siguen existiendo. No modifica el carrito guardado; quien muestra o cotiza usa `line`.
 * `retirado` = el producto o la variante ya no están en el catálogo.
 */
export function checkLines(lines: readonly CartLine[], catalog: Catalog | null | undefined): CheckedLine[] {
  if (!catalog) return lines.map((saved) => ({ saved, line: saved, status: "ok" as const }));
  return lines.map((saved): CheckedLine => {
    const product = catalog.items.find((p) => p.id === saved.productId);
    const variant = product?.variants.find((v) => v.id === saved.variantId);
    if (!product || !variant) return { saved, line: saved, status: "retirado" };
    const line: CartLine = { ...saved, name: product.name, label: variant.label, slug: product.slug, price: variant.price };
    if (variant.availability === "agotado") return { saved, line, status: "agotado", ...(variant.price !== saved.price ? { previousPrice: saved.price } : {}) };
    if (variant.price !== saved.price) return { saved, line, status: "precio", previousPrice: saved.price };
    return { saved, line, status: "ok" };
  });
}

/** Una línea cuenta para la cotización si sigue a la venta. */
export const isQuotable = (c: CheckedLine): boolean => c.status === "ok" || c.status === "precio";

export function noticeFor(c: CheckedLine, money: (n: number) => string): string | null {
  switch (c.status) {
    case "precio": return `El precio cambió: antes ${money(c.previousPrice!)}, ahora ${money(c.line.price)}. Se usa el precio vigente.`;
    case "agotado": return "Este producto está agotado: no se incluye en la cotización.";
    case "retirado": return "Este producto ya no está en el catálogo: no se incluye en la cotización.";
    default: return null;
  }
}
