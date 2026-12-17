import { describe, expect, it } from "vitest";
import { whatsappFor, whatsappTargets } from "./whatsapp";
import { buildProformaPdf } from "./proforma-pdf";

const numeros = { ropa: "", maquillaje: "+1 809 555 0101", suplementos: "+1 809 555 0102", "fajas-tenis": "+1 809 555 0103" } as const;
const linea = { variantId: "v1", productId: "p1", slug: "s", name: "Base Mate Fit Me", label: "Beige", price: 1234.5, qty: 2 };
const cliente = { name: "Ana", phone: "809-555-0100", note: "" };

describe("elegir a qué WhatsApp va la cotización (pedido de Marcos, 16-dic)", () => {
  it("solo ofrece las áreas con número configurado", () => {
    expect(whatsappTargets(numeros)).toEqual(["maquillaje", "suplementos", "fajas-tenis"]);
    expect(whatsappTargets({ ...numeros, suplementos: "+1 000 000 0000" })).toEqual(["maquillaje", "fajas-tenis"]);
  });
  it("manda la cotización del área al número elegido, con el mismo texto", () => {
    const propio = whatsappFor("maquillaje", [linea], cliente, "WEB-1", "maquillaje", numeros);
    const otro = whatsappFor("maquillaje", [linea], cliente, "WEB-1", "suplementos", numeros);
    if (!("url" in propio) || !("url" in otro)) throw new Error("sin url");
    expect(propio.url.startsWith("https://wa.me/18095550101?text=")).toBe(true);
    expect(otro.url.startsWith("https://wa.me/18095550102?text=")).toBe(true);
    expect(otro.url.split("?text=")[1]).toBe(propio.url.split("?text=")[1]);
  });
  it("si el número elegido no está activo, queda pendiente", () => {
    expect(whatsappFor("maquillaje", [linea], cliente, "WEB-1", "suplementos", { ...numeros, suplementos: "" })).toEqual({ pending: true });
  });
});

describe("PDF de Cotización / Proforma", () => {
  const pdf = buildProformaPdf({ orderNumber: "WEB-261216-1234", date: new Date(2026, 11, 16), area: "Maquillaje", lines: [linea, { ...linea, variantId: "v2", name: "Pestañina (rímel) ñandú", qty: 1, price: 500 }] });
  const text = new TextDecoder("latin1").decode(pdf);
  it("es un PDF válido con su tabla de referencias bien apuntada", () => {
    expect(text.startsWith("%PDF-1.4")).toBe(true);
    expect(text.trimEnd().endsWith("%%EOF")).toBe(true);
    const start = Number(text.match(/startxref\s+(\d+)/)![1]);
    expect(text.slice(start, start + 4)).toBe("xref");
    [...text.slice(start).matchAll(/(\d{10}) 00000 n /g)].forEach((m, i) => {
      const off = Number(m[1]);
      expect(text.slice(off, off + `${i + 1} 0 obj`.length)).toBe(`${i + 1} 0 obj`);
    });
  });
  it("lleva MACGEN, número, fecha, líneas, total y el aviso; acentos en WinAnsi", () => {
    for (const t of ["MACGEN", "Cotización / Proforma", "WEB-261216-1234", "16/12/2026", "Base Mate Fit Me (Beige)", "Pestañina (rímel) ñandú", "RD$ 2,969.00", "no fiscal"]) {
      const escaped = t.replace(/[()\\]/g, (m) => `\\${m}`);
      expect(text).toContain(escaped);
    }
  });
  it("no lleva datos personales del cliente y pesa poco", () => {
    expect(text).not.toContain("809-555-0100");
    expect(pdf.length).toBeLessThan(8000);
  });
  it("con muchos productos agrega páginas", () => {
    const muchas = Array.from({ length: 70 }, (_, i) => ({ ...linea, variantId: `v${i}`, name: `Producto ${i + 1}` }));
    const t = new TextDecoder("latin1").decode(buildProformaPdf({ orderNumber: "WEB-1", date: new Date(), area: "Suplementos", lines: muchas }));
    expect(t.match(/\/Type \/Page\b/g)!.length).toBeGreaterThan(1);
    expect(t).toContain("Producto 70");
  });
});
