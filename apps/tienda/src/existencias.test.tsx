import { readFileSync } from "node:fs";
import { renderToString } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { loadCatalog, sanitizeCatalog } from "./catalog-live";
import { productQuantityLabel, variantQuantityLabel } from "./existencias";
import { mockCatalog } from "./mock";
import { ProductCard, ProductPage } from "./pages";
import type { Catalog, Product, Variant } from "./types";

const v = (o: Partial<Variant> = {}): Variant => ({ id: "v", label: "Rojo", attributes: {}, price: 100, availability: "disponible", ...o });
const p = (variants: Variant[]): Product => ({ id: "p", slug: "p-1", name: "Labial", brand: "M", description: "d", area: "maquillaje", category: "Labios", imageUrl: null, variants });

describe("etiquetas de cantidad", () => {
  it("variante: «Quedan N», singular y tope 99+", () => {
    expect(variantQuantityLabel(v({ quantity: 7 }))).toBe("Quedan 7");
    expect(variantQuantityLabel(v({ quantity: 1, availability: "pocas" }))).toBe("Queda 1");
    expect(variantQuantityLabel(v({ quantity: 99 }))).toBe("Quedan 99+");
  });
  it("sin número no se inventa nada: sin quantity, agotado o 0 no hay etiqueta", () => {
    expect(variantQuantityLabel(v())).toBeNull();
    expect(variantQuantityLabel(v({ quantity: 0, availability: "agotado" }))).toBeNull();
    expect(variantQuantityLabel(v({ quantity: 5, availability: "agotado" }))).toBeNull();
  });
  it("producto: total disponible, solo si TODAS las variantes con existencia traen número", () => {
    expect(productQuantityLabel(p([v({ quantity: 3 }), v({ id: "w", quantity: 4 })]))).toBe("7 disponibles");
    expect(productQuantityLabel(p([v({ quantity: 1, availability: "pocas" })]))).toBe("1 disponible");
    expect(productQuantityLabel(p([v({ quantity: 3 }), v({ id: "w", quantity: 0, availability: "agotado" })]))).toBe("3 disponibles");
    expect(productQuantityLabel(p([v({ quantity: 3 }), v({ id: "w" })]))).toBeNull();
    expect(productQuantityLabel(p([v({ quantity: 0, availability: "agotado" })]))).toBeNull();
  });
  it("producto: el tope 99 de cualquier variante o la suma >= 99 muestra 99+", () => {
    expect(productQuantityLabel(p([v({ quantity: 99 }), v({ id: "w", quantity: 2 })]))).toBe("99+ disponibles");
    expect(productQuantityLabel(p([v({ quantity: 60 }), v({ id: "w", quantity: 60 })]))).toBe("99+ disponibles");
  });
});

describe("contrato en vivo: quantity", () => {
  const raw = (variant: Record<string, unknown>) => ({
    updatedAt: "2026-11-30T12:00:00.000Z",
    items: [{ id: "p1", slug: "labial-p1", name: "Labial", brand: "M", description: "", area: "maquillaje", category: "Maquillaje", imageUrl: null, variants: [{ id: "v1", label: "Rojo", attributes: {}, price: 10, availability: "disponible", ...variant }] }],
  });
  const first = (c: Catalog | null) => c!.items[0]!.variants[0]!;
  it("acepta enteros 0..99 y los copia", () => {
    expect(first(sanitizeCatalog(raw({ quantity: 7 }))).quantity).toBe(7);
    expect(first(sanitizeCatalog(raw({ quantity: 99, availability: "disponible" }))).quantity).toBe(99);
    expect(first(sanitizeCatalog(raw({ quantity: 0, availability: "agotado" }))).quantity).toBe(0);
  });
  it("valor inválido descarta SOLO el campo (la variante se conserva)", () => {
    for (const bad of [-1, 100, 2.5, "7", null, Number.NaN, Infinity, {}, []]) {
      const c = sanitizeCatalog(raw({ quantity: bad }));
      expect(first(c).id).toBe("v1");
      expect("quantity" in first(c)).toBe(false);
    }
  });
  it("incoherente con la disponibilidad (agotado con cantidad, o disponible con 0): no se muestra número", () => {
    expect("quantity" in first(sanitizeCatalog(raw({ quantity: 5, availability: "agotado" })))).toBe(false);
    expect("quantity" in first(sanitizeCatalog(raw({ quantity: 0, availability: "disponible" })))).toBe(false);
  });
  it("no deja pasar campos de inventario extra", () => {
    const c = sanitizeCatalog(raw({ quantity: 3, stock: 3, sku: "X", costAvg: 1, lots: [] }));
    expect(Object.keys(first(c)).sort()).toEqual(["attributes", "availability", "id", "label", "price", "quantity"]);
  });
  it("si la API en vivo falla, el respaldo estático NO trae cantidades", async () => {
    const stat = readFileSync(new URL("../public/catalog.json", import.meta.url), "utf8");
    expect(stat).not.toContain('"quantity"');
    const f = vi.fn(async (url: string | URL | Request) => {
      if (String(url) === "/catalog.json") return new Response(stat, { status: 200 });
      throw new TypeError("sin red");
    }) as unknown as typeof fetch;
    const c = await loadCatalog({ apiUrl: "https://api.test/api/public/catalog", staticUrl: "/catalog.json", timeoutMs: 50, fetchImpl: f });
    for (const item of c.items) for (const variant of item.variants) expect("quantity" in variant).toBe(false);
    expect(productQuantityLabel(c.items[0]!)).toBeNull();
  });
});

describe("ficha y listado", () => {
  const withQty = (): Catalog => ({
    ...mockCatalog,
    items: mockCatalog.items.map((it) => (it.id === "p-1"
      ? { ...it, variants: it.variants.map((x) => ({ ...x, quantity: x.availability === "agotado" ? 0 : x.availability === "pocas" ? 2 : 40 })) }
      : it)),
  });
  it("ficha: «Quedan N» por variante y conserva el sello de disponibilidad", () => {
    const html = renderToString(<ProductPage catalog={withQty()} slug="labial-mate" />);
    expect(html).toContain("Quedan 40");
    expect(html).toContain("Quedan 2");
    expect(html).toContain("Disponibilidad consultada");
    expect(html.match(/Quedan/g)).toHaveLength(2); // la agotada no lleva número
  });
  it("ficha sin cantidades (respaldo): solo disponible/pocas/agotado, sin números", () => {
    const html = renderToString(<ProductPage catalog={mockCatalog} slug="labial-mate" />);
    expect(html).not.toMatch(/Quedan?\s/);
    expect(html).toContain("Pocas unidades");
  });
  it("tarjeta: total disponible del producto; sin cantidades no hay número", () => {
    const html = renderToString(<ProductCard p={withQty().items[0]!} />);
    expect(html).toContain("42 disponibles");
    expect(renderToString(<ProductCard p={mockCatalog.items[0]!} />)).not.toContain("disponibles");
  });
});
