// N1-023 (sintético): cesta guardada frente al catálogo sincronizado.
// Cadena completa: copia estática + feed (fusionar) → checkLines → total,
// WhatsApp y PDF. Ningún dato real. Pensada para la tienda vigente (nexora-cloud).
import { renderToString } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { groupTotal, type CartLine } from "./cart";
import { fusionar } from "./catalogo-vivo-politica";
import { QuoteView } from "./pages";
import { buildProformaPdf } from "./proforma-pdf";
import { checkLines, isQuotable } from "./revalidate";
import type { Catalog, Product } from "./types";
import { whatsappFor } from "./whatsapp";

const numeros = { ropa: "", maquillaje: "+1 809 555 0101", suplementos: "+1 809 555 0102", "fajas-tenis": "+1 809 555 0103" } as const;
const cliente = { name: "Ana", phone: "809-555-0100", note: "" };
const prod = (id: string, name: string, area: Product["area"], variants: [string, number, "disponible" | "agotado"][]): Product => ({
  id, slug: `${id}-slug`, name, brand: "Marca", description: "", area, category: "Cat", imageUrl: null,
  variants: variants.map(([vid, price, availability]) => ({ id: vid, label: vid, attributes: {}, price, availability })),
});
const estatico: Catalog = {
  updatedAt: "2026-12-21T10:00:00.000Z",
  items: [
    prod("pc", "Control Disponible", "suplementos", [["vc", 1000, "disponible"]]),
    prod("pa", "Recien Agotado", "suplementos", [["va", 2000, "disponible"]]),
    prod("pr", "Prenda Sintetica", "ropa", [["vr", 1500, "disponible"]]),
  ],
};
const feed = (agotar: string[]) => ({
  updatedAt: "2026-12-21T11:00:00.000Z",
  items: estatico.items.filter((p) => p.area !== "ropa").map((p) => ({
    ...p, variants: p.variants.map((v) => ({ ...v, availability: agotar.includes(v.id) ? "agotado" : "disponible" })),
  })),
});
const sincronizado = (agotar: string[]) => {
  const r = fusionar(estatico, feed(agotar), { aprobados: new Set(), precioEnVivo: true, disponibilidadEnVivo: true });
  expect(r.origen).toBe("vivo");
  return r.catalogo;
};
// Cesta guardada ANTES del cambio: las dos líneas estaban disponibles.
const linea = (p: Product, qty: number): CartLine => ({ variantId: p.variants[0].id, productId: p.id, slug: p.slug, name: p.name, label: p.variants[0].label, price: p.variants[0].price, qty });
const cesta = [linea(estatico.items[0], 2), linea(estatico.items[1], 1)];
const textoPdf = (lines: CartLine[]) => new TextDecoder("latin1").decode(buildProformaPdf({ orderNumber: "WEB-1", date: new Date(2026, 11, 21), area: "Suplementos", lines }));

describe("N1-023 · cesta guardada con un producto recién agotado", () => {
  const catalogo = sincronizado(["va"]);
  const revisada = checkLines(cesta, catalogo);
  const cotizables = revisada.filter(isQuotable).map((c) => c.line);

  it("el agotado se marca y queda fuera; el control sigue", () => {
    expect(revisada.map((c) => c.status)).toEqual(["ok", "agotado"]);
    expect(cotizables.map((l) => l.variantId)).toEqual(["vc"]);
  });
  it("fuera del total", () => {
    expect(groupTotal(cotizables)).toBe(2000);
    const html = renderToString(<QuoteView group="suplementos" lines={cesta} catalog={catalogo} />);
    expect(html).toContain("está agotado");
    expect(html).toContain("RD$ 2,000.00");
    expect(html).not.toContain("RD$ 4,000.00");
  });
  it("fuera del mensaje de WhatsApp", () => {
    const w = whatsappFor("suplementos", cotizables, cliente, "WEB-1", "suplementos", numeros);
    if (!("url" in w)) throw new Error("sin url");
    const texto = decodeURIComponent(w.url.split("?text=")[1]);
    expect(texto).toContain("Control Disponible");
    expect(texto).not.toContain("Recien Agotado");
  });
  it("fuera del PDF", () => {
    const pdf = textoPdf(cotizables);
    expect(pdf).toContain("Control Disponible");
    expect(pdf).not.toContain("Recien Agotado");
  });
});

describe("N1-023 · todo agotado bloquea la cotización", () => {
  const catalogo = sincronizado(["va", "vc"]);
  it("no queda nada cotizable y la vista muestra 0 productos y total 0", () => {
    expect(checkLines(cesta, catalogo).filter(isQuotable)).toHaveLength(0);
    const html = renderToString(<QuoteView group="suplementos" lines={cesta} catalog={catalogo} />);
    expect(html).toMatch(/0<!-- --> <!-- -->productos/);
    expect(html).toContain("RD$ 0.00");
  });
  it("Ropa (sin WhatsApp activo) no ofrece proforma cuando todo está agotado", () => {
    const soloRopaAgotada: Catalog = { ...catalogo, items: catalogo.items.map((p) => p.area === "ropa" ? { ...p, variants: p.variants.map((v) => ({ ...v, availability: "agotado" as const })) } : p) };
    const html = renderToString(<QuoteView group="ropa" lines={[linea(estatico.items[2], 1)]} catalog={soloRopaAgotada} />);
    expect(html).toContain("No hay prendas disponibles para la proforma.");
  });
});
