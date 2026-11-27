import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { renderToString } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { addToCart, emptyCarts, groupTotal, loadCarts, removeProduct, selectionCount, setQty, MAX_SELECTION } from "./cart";
import { formatRD } from "./format";
import { mockCatalog } from "./mock";
import { submitQuote, validateCustomer } from "./orders";
import { HomePage, ProductCard, ProductPage } from "./pages";
import { productJsonLd } from "./seo";

const [labial, , whey, , faja] = mockCatalog.items;

describe("carrito por área", () => {
  it("añade solo al carrito de su área", () => {
    expect(addToCart(emptyCarts(), "suplementos", labial!, "v-1a")).toEqual({ ok: false, reason: "area" });
    const r = addToCart(emptyCarts(), "maquillaje", labial!, "v-1a");
    expect(r.ok && r.carts.maquillaje).toHaveLength(1);
    expect(r.ok && r.carts.suplementos).toHaveLength(0);
  });
  it("agotado no se añade", () => {
    expect(addToCart(emptyCarts(), "maquillaje", labial!, "v-1c")).toEqual({ ok: false, reason: "agotado" });
    expect(addToCart(emptyCarts(), "suplementos", whey!, "v-3c")).toEqual({ ok: false, reason: "agotado" });
  });
  it("variante inexistente o cantidad inválida se rechaza", () => {
    expect(addToCart(emptyCarts(), "maquillaje", labial!, "nope").ok).toBe(false);
    expect(addToCart(emptyCarts(), "maquillaje", labial!, "v-1a", 0).ok).toBe(false);
  });
  it("suma precio x cantidad por grupo, independiente", () => {
    let c = emptyCarts();
    for (const [g, p, v, q] of [["suplementos", whey!, "v-3a", 2], ["fajas-tenis", faja!, "v-5a", 1], ["suplementos", whey!, "v-3b", 1]] as const) {
      const r = addToCart(c, g, p, v, q);
      if (r.ok) c = r.carts;
    }
    expect(groupTotal(c.suplementos)).toBe(2450 * 3);
    expect(groupTotal(c["fajas-tenis"])).toBe(1800);
    expect(groupTotal(c.maquillaje)).toBe(0);
    expect(groupTotal(setQty(c, "suplementos", "v-3b", 0).suplementos)).toBe(4900);
  });
  it("evita errores de coma flotante y formatea RD$", () => {
    const l = { variantId: "x", productId: "x", slug: "x", name: "x", label: "x", price: 0.1, qty: 3 };
    expect(groupTotal([l])).toBe(0.3);
    expect(formatRD(1200.5)).toBe("RD$ 1,200.50");
  });
  it("la plataforma admite 20 selecciones distintas, permite quitar y reinsertar, y rechaza la 21", () => {
    let carts = emptyCarts();
    for (let index = 0; index < MAX_SELECTION; index += 1) {
      const product = { ...labial!, id: `producto-${index}`, slug: `producto-${index}`, variants: [{ ...labial!.variants[0]!, id: `variante-${index}` }] };
      const result = addToCart(carts, "maquillaje", product, `variante-${index}`);
      expect(result.ok).toBe(true);
      if (result.ok) carts = result.carts;
    }
    expect(selectionCount(carts)).toBe(20);
    const extra = { ...labial!, id: "producto-21", slug: "producto-21", variants: [{ ...labial!.variants[0]!, id: "variante-21" }] };
    expect(addToCart(carts, "maquillaje", extra, "variante-21")).toEqual({ ok: false, reason: "limite" });
    expect(addToCart(carts, "maquillaje", { ...labial!, id: "producto-0", variants: [{ ...labial!.variants[0]!, id: "variante-0" }] }, "variante-0").ok).toBe(true);
    carts = setQty(carts, "maquillaje", "variante-0", 0);
    expect(selectionCount(carts)).toBe(19);
    expect(addToCart(carts, "maquillaje", extra, "variante-21").ok).toBe(true);
  });
  it("carga segura si el almacenamiento está corrupto o falla", () => {
    expect(loadCarts({ getItem: () => "{no json" })).toEqual(emptyCarts());
    expect(loadCarts({ getItem: () => { throw new Error("bloqueado"); } })).toEqual(emptyCarts());
  });
  it("cuenta un producto con dos variantes una vez y lo quita completo", () => {
    const first = addToCart(emptyCarts(), "maquillaje", labial!, "v-1a");
    expect(first.ok).toBe(true);
    if (!first.ok) return;
    const second = addToCart(first.carts, "maquillaje", labial!, "v-1b");
    expect(second.ok).toBe(true);
    if (!second.ok) return;
    expect(selectionCount(second.carts)).toBe(1);
    expect(second.carts.maquillaje).toHaveLength(2);
    expect(selectionCount(removeProduct(second.carts, labial!.id))).toBe(0);
  });
  it("limita una selección guardada de más de 20 productos", () => {
    const lines = Array.from({ length: 22 }, (_, index) => ({
      variantId: `v-${index}`, productId: `p-${index}`, slug: `p-${index}`,
      name: `Producto ${index}`, label: "Única", price: 100, qty: 1,
    }));
    const stored = loadCarts({ getItem: () => JSON.stringify({ ...emptyCarts(), maquillaje: lines }) });
    expect(selectionCount(stored)).toBe(20);
    expect(stored.maquillaje).toHaveLength(20);
  });
});

describe("cotización", () => {
  it("valida nombre y teléfono", () => {
    expect(validateCustomer({ name: "", phone: "abc", note: "" })).toMatchObject({ name: expect.any(String), phone: expect.any(String) });
    expect(validateCustomer({ name: "Ana", phone: "809-555-0100", note: "" })).toEqual({});
  });
  it("submitQuote con número de prueba queda en configuración pendiente", async () => {
    const r = await submitQuote("maquillaje", [], { name: "Ana", phone: "8095550100", note: "" }, "whatsapp");
    expect(r.configPending).toBe(true);
    expect(r.whatsappUrl).toBeUndefined();
  });
});

describe("contrato y SEO", () => {
  it("completa los destacados de Inicio con productos sin foto", () => {
    const html = renderToString(<HomePage catalog={mockCatalog} />);
    for (const product of mockCatalog.items) expect(html).toContain(`href="/p/${product.slug}"`);
  });

  it("muestra Agotado en la acción cuando ninguna variante está disponible", () => {
    const item = { ...labial!, variants: labial!.variants.map((variant) => ({ ...variant, availability: "agotado" as const })) };
    const html = renderToString(<ProductPage catalog={{ ...mockCatalog, items: [item] }} slug={item.slug} />);
    expect(html).toMatch(/<button\b[^>]*disabled[^>]*>Agotado<\/button>/);
  });

  it("el JSON-LD y la tarjeta usan solo campos del contrato", () => {
    const ld = JSON.stringify(productJsonLd(whey!));
    expect(ld).toContain('"@type":"Product"');
    expect(ld).toContain("InStock");
    const html = renderToString(<ProductCard p={labial!} />);
    expect(html).toContain("Sin foto");
    expect(html).toContain("RD$ 650.00");
  });
  it("exige elegir variante cuando hay talla o tono", () => {
    const card = renderToString(<ProductCard p={labial!} />);
    expect(card).toContain("Elegir opción");
    expect(card).not.toContain("<button class=\"card-select\"");
    const detail = renderToString(<ProductPage catalog={mockCatalog} slug={labial!.slug} />);
    expect(detail).toContain("Elige una opción");
    expect(detail).toContain("disabled");
  });
  it("ninguna clave prohibida aparece en el código fuente", () => {
    const dir = __dirname;
    const files = readdirSync(dir).filter((f) => /\.(ts|tsx)$/.test(f) && !f.includes(".test."));
    const bad = /costAvg|wholesalePrice|supplier|\bcost\b|\blots?\b/i;
    for (const f of files) expect(readFileSync(join(dir, f), "utf8"), f).not.toMatch(bad);
    expect(files.length).toBeGreaterThan(8);
  });
});
