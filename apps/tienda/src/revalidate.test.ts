import { describe, expect, it } from "vitest";
import type { CartLine } from "./cart";
import { formatRD } from "./format";
import { mockCatalog } from "./mock";
import { checkLines, isQuotable, noticeFor } from "./revalidate";
import type { Catalog } from "./types";

const labial = mockCatalog.items[0]!;
const saved = (o: Partial<CartLine> = {}): CartLine => ({ variantId: "v-1a", productId: "p-1", slug: "labial-mate", name: "Labial mate", label: "Rosa", price: 650, qty: 2, ...o });
const withVariant = (patch: Record<string, unknown>): Catalog => ({
  ...mockCatalog,
  items: mockCatalog.items.map((p) => (p.id === labial.id ? { ...p, variants: p.variants.map((v) => (v.id === "v-1a" ? { ...v, ...patch } : v)) } : p)),
});

describe("E-04: el carrito se contrasta con el catálogo", () => {
  it("sin cambios: la línea queda igual", () => {
    const [c] = checkLines([saved()], mockCatalog);
    expect(c).toMatchObject({ status: "ok", line: saved() });
    expect(noticeFor(c!, formatRD)).toBeNull();
  });
  it("precio cambiado: usa el vigente y recuerda el anterior", () => {
    const [c] = checkLines([saved({ price: 500 })], mockCatalog);
    expect(c).toMatchObject({ status: "precio", previousPrice: 500 });
    expect(c!.line.price).toBe(650);
    expect(isQuotable(c!)).toBe(true);
    expect(noticeFor(c!, formatRD)).toBe("El precio cambió: antes RD$ 500.00, ahora RD$ 650.00. Se usa el precio vigente.");
  });
  it("agotado: se avisa, se muestra el precio vigente y no se cotiza", () => {
    const [c] = checkLines([saved({ price: 500 })], withVariant({ price: 9999, availability: "agotado" }));
    expect(c).toMatchObject({ status: "agotado" });
    expect(c!.line.price).toBe(9999);
    expect(isQuotable(c!)).toBe(false);
    expect(noticeFor(c!, formatRD)).toContain("agotado");
  });
  it("«pocas unidades» sigue a la venta", () => {
    expect(checkLines([saved()], withVariant({ availability: "pocas" }))[0]!.status).toBe("ok");
  });
  it("producto o variante que ya no existe", () => {
    expect(checkLines([saved({ productId: "no-existe" })], mockCatalog)[0]!.status).toBe("retirado");
    expect(checkLines([saved({ variantId: "no-existe" })], mockCatalog)[0]!.status).toBe("retirado");
    expect(isQuotable(checkLines([saved({ variantId: "x" })], mockCatalog)[0]!)).toBe(false);
  });
  it("sin catálogo (todavía) no se inventa nada", () => {
    expect(checkLines([saved()], null)[0]).toMatchObject({ status: "ok", line: saved() });
  });
  it("conserva la cantidad", () => {
    expect(checkLines([saved({ qty: 7, price: 1 })], mockCatalog)[0]!.line.qty).toBe(7);
  });
});
