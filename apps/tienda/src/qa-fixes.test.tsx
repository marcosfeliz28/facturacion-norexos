import { readFileSync } from "node:fs";
import { renderToString } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { MAX_QUERY, PAGE_SIZE, filterProducts, foldText } from "./catalogView";
import { CartView, NotFoundPage, ProductPage, QuoteView, SearchPage } from "./pages";
import { emptyCarts, type CartLine } from "./cart";
import { mockCatalog } from "./mock";
import type { Catalog, Product } from "./types";

const product = (i: number, name: string): Product => ({
  id: `p${i}`, slug: `p${i}`, name, brand: "Marca", description: "", area: "maquillaje", category: "Labios", imageUrl: null,
  variants: [{ id: `v${i}`, label: "Único", attributes: {}, price: 100, availability: "disponible" }],
});
const big = (n: number, name = (i: number) => `Producto ${i}`): Catalog => ({ updatedAt: "2026-11-29T18:00:00Z", items: Array.from({ length: n }, (_, i) => product(i, name(i))) });
const count = (html: string, needle: string) => html.split(needle).length - 1;
const plain = (html: string) => html.replace(/<!-- -->/g, "").replace(/<[^>]+>/g, "");

describe("E-07: la búsqueda ignora acentos y mayúsculas", () => {
  it("foldText", () => {
    expect(foldText("Génesis")).toBe("genesis");
    expect(foldText("GENESIS")).toBe("genesis");
    expect(foldText("Ñandú Pásta")).toBe("nandu pasta");
  });
  const items = [product(1, "Génesis Gloss"), product(2, "Labial Mate"), product(3, "Genesis Pro")];
  it("«genesis» encuentra «Génesis» y viceversa, y conserva el orden del catálogo", () => {
    expect(filterProducts(items, { q: "genesis", cat: "" }).map((p) => p.id)).toEqual(["p1", "p3"]);
    expect(filterProducts(items, { q: "GÉNESIS", cat: "" }).map((p) => p.id)).toEqual(["p1", "p3"]);
  });
  it("una búsqueda sin acentos que ya funcionaba sigue igual", () => {
    expect(filterProducts(items, { q: "labial", cat: "" }).map((p) => p.id)).toEqual(["p2"]);
    expect(filterProducts(items, { q: "", cat: "" })).toHaveLength(3);
  });
  it("la página de búsqueda también", () => {
    const html = renderToString(<SearchPage catalog={{ ...mockCatalog, items: [product(1, "Génesis Gloss")] }} query="GENESIS" />);
    expect(html).toContain("Génesis Gloss");
    expect(html).toContain("1 productos para");
  });
});

describe("E-08 / E-09: /buscar con textos enormes y muchos resultados", () => {
  it("recorta la consulta mostrada a 120 caracteres y no la pinta entera", () => {
    const html = renderToString(<SearchPage catalog={big(3)} query={"a".repeat(10000)} />);
    expect(html).not.toContain("a".repeat(MAX_QUERY + 1));
    expect(html).toContain("a".repeat(MAX_QUERY));
    expect(html).toContain("search-summary");
  });
  it("monta solo 12 tarjetas y ofrece «Cargar más»", () => {
    const html = renderToString(<SearchPage catalog={big(100)} query="producto" />);
    expect(count(html, 'class="card"')).toBe(PAGE_SIZE);
    expect(html).toContain("Mostrando 1–12 de 100 productos");
    expect(html).toContain("Cargar más");
    expect(html).not.toContain("Llegaste al final");
  });
  it("con 12 o menos resultados no hay botón y sale el aviso final", () => {
    const html = renderToString(<SearchPage catalog={big(5)} query="producto" />);
    expect(count(html, 'class="card"')).toBe(5);
    expect(html).not.toContain("Cargar más");
    expect(plain(html)).toContain("Llegaste al final: viste los 5 productos.");
  });
  it("sin resultados o sin consulta, como antes", () => {
    expect(renderToString(<SearchPage catalog={big(5)} query="zzz" />)).toContain("No hay productos con ese nombre.");
    expect(renderToString(<SearchPage catalog={big(5)} query="   " />)).toContain("Escribe un producto");
  });
});

describe("E-10: página no encontrada", () => {
  it("tiene un h1", () => {
    const html = renderToString(<NotFoundPage />);
    expect(count(html, "<h1")).toBe(1);
    expect(html).toContain("Página no encontrada");
    expect(html).toContain('href="/"');
  });
  it("un producto inexistente también tiene h1", () => {
    const html = renderToString(<ProductPage catalog={mockCatalog} slug="no-existe" />);
    expect(html).toContain("<h1");
    expect(html).toContain("Producto no encontrado");
  });
});

describe("E-14: sin JavaScript hay un mensaje", () => {
  const html = readFileSync(new URL("../index.html", import.meta.url), "utf8");
  it("index.html trae un <noscript> en español dentro del body", () => {
    const m = /<body>[\s\S]*<noscript>([\s\S]*?)<\/noscript>/.exec(html);
    expect(m).not.toBeNull();
    expect(m![1]).toContain("JavaScript");
    expect(m![1]).toMatch(/WhatsApp|tienda/i);
  });
});

describe("E-04 en pantalla: carrito y cotización con precio vigente", () => {
  const stale: CartLine = { variantId: "v-1a", productId: "p-1", slug: "labial-mate", name: "Labial mate", label: "Rosa", price: 500, qty: 2 };
  const soldOut: CartLine = { variantId: "v-1c", productId: "p-1", slug: "labial-mate", name: "Labial mate", label: "Nude", price: 650, qty: 1 };
  it("el carrito avisa del cambio de precio y muestra el vigente", () => {
    const html = renderToString(<CartView carts={{ ...emptyCarts(), maquillaje: [stale] }} catalog={mockCatalog} />);
    expect(html).toContain("El precio cambió: antes RD$ 500.00, ahora RD$ 650.00");
    expect(plain(html)).toContain("Total Maquillaje: RD$ 1,300.00");
  });
  it("el carrito avisa de un agotado y no lo suma", () => {
    const html = renderToString(<CartView carts={{ ...emptyCarts(), maquillaje: [stale, soldOut] }} catalog={mockCatalog} />);
    expect(html).toContain("está agotado");
    expect(plain(html)).toContain("Total Maquillaje: RD$ 1,300.00");
  });
  it("cada línea tiene botón Quitar y el campo de cantidad ya no admite 0", () => {
    const html = renderToString(<CartView carts={{ ...emptyCarts(), maquillaje: [stale] }} catalog={mockCatalog} />);
    expect(html).toContain("Quitar");
    expect(html).toMatch(/type="number"[^>]*min="1"/);
  });
  it("la cotización usa el precio vigente y excluye lo agotado", () => {
    const html = renderToString(<QuoteView group="maquillaje" lines={[stale, soldOut]} catalog={mockCatalog} />);
    expect(html).toContain("El precio cambió");
    expect(html).toContain("está agotado");
    expect(html).toContain("RD$ 1,300.00");
    expect(html).not.toContain("RD$ 1,950.00");
  });
  it("la cotización limita nombre (80), teléfono y nota (500)", () => {
    const html = renderToString(<QuoteView group="maquillaje" lines={[stale]} catalog={mockCatalog} />);
    expect(html).toContain('maxLength="80"');
    expect(html).toContain('maxLength="500"');
  });
});
