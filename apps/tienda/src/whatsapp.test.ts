import { describe, expect, it } from "vitest";
import { directChat, buildSummary, buildSummaryDetailed, buildWhatsAppUrl, isPlaceholderNumber } from "./whatsapp";
import { robotsMeta, robotsTxt } from "../scripts/robots";
import { FEATURES, WHATSAPP_BY_AREA } from "./config";

const line = (n: number, name = "Base Mate") => ({
  variantId: `v${n}`, productId: "p", slug: "s", name, label: "Beige", price: 1234.5, qty: 2,
});
const cust = { name: "Ana Pérez", phone: "809-555-0100", note: "Entrega mañana & rápido" };

describe("WhatsApp", () => {
  it("URL wa.me con solo dígitos y texto codificado", () => {
    const url = buildWhatsAppUrl("+1 (809) 555-0100", buildSummary("maquillaje", [line(1)], cust, "WEB-1"));
    expect(url.startsWith("https://wa.me/18095550100?text=")).toBe(true);
    expect(url).not.toMatch(/\s/);
    const text = decodeURIComponent(url.split("?text=")[1]);
    expect(text).toContain("Base Mate (Beige) x2");
    expect(text).toContain("RD$ 2,469.00");
    expect(text).toContain("Total: RD$ 2,469.00");
    expect(text).toContain("Cotización / Proforma, no fiscal, ITBIS incluido, sujeto a disponibilidad.");
    expect(text).toContain("Ana Pérez");
  });
  it("caracteres especiales (&, #, ñ, acentos, saltos) sobreviven", () => {
    const url = buildWhatsAppUrl("18095550100", buildSummary("maquillaje", [line(1, "Piña & Coco #1 ¿?")], cust, "WEB-1"));
    expect(url.split("?text=")[1]).not.toMatch(/[&# ]/);
    expect(decodeURIComponent(url.split("?text=")[1])).toContain("Piña & Coco #1 ¿?");
  });
  it("carrito grande se recorta con aviso", () => {
    const many = Array.from({ length: 80 }, (_, i) => line(i, "Producto largo número " + i));
    const s = buildSummary("suplementos", many, cust, "WEB-1");
    expect(encodeURIComponent(s).length).toBeLessThanOrEqual(1800);
    expect(s).toMatch(/y \d+ producto\(s\) más/);
    expect(s).toContain("Total: RD$ 197,520.00");
  });
  it("número de prueba = configuración pendiente", () => {
    expect(isPlaceholderNumber("+1-000-000-0001", "maquillaje")).toBe(true);
    expect(isPlaceholderNumber("", "maquillaje")).toBe(true);
    expect(isPlaceholderNumber("+1 809 555 0100", "maquillaje")).toBe(false);
    for (const n of Object.values(WHATSAPP_BY_AREA)) expect(isPlaceholderNumber(n)).toBe(true);
  });
  it("transferencia y pago por internet ocultos por defecto", () => {
    expect(FEATURES.transferencia).toBe(false);
    expect(FEATURES.pagoInternet).toBe(false);
  });
});

describe("robots", () => {
  it("cerrado por defecto y abierto con VITE_INDEXABLE", () => {
    expect(robotsTxt(false)).toBe("User-agent: *\nDisallow: /\n");
    expect(robotsMeta(false)).toContain("noindex");
    expect(robotsTxt(true, "https://x.com/")).toContain("Sitemap: https://x.com/sitemap.xml");
    expect(robotsTxt(true)).not.toContain("Sitemap");
    expect(robotsMeta(true)).toContain("index,follow");
  });
});

describe("E-06: límites de la cotización y del enlace de WhatsApp", () => {
  const heavy = (n: number) => ({ ...cust, name: "Ñ".repeat(n), note: "😀".repeat(n) });
  it("recorta nombre (80) y nota (500) aunque lleguen más largos y avisa", () => {
    const r = buildSummaryDetailed("maquillaje", [line(1)], { name: "a".repeat(300), phone: "8095550100", note: "b".repeat(2000) }, "WEB-1");
    expect(r.trimmed).toBe(true);
    expect(r.text).not.toContain("a".repeat(81));
    expect(r.text).not.toContain("b".repeat(501));
  });
  it("un mensaje normal no se marca como recortado", () => {
    expect(buildSummaryDetailed("maquillaje", [line(1)], cust, "WEB-1").trimmed).toBe(false);
  });
  it("la URL completa nunca pasa de 2000 caracteres, ni con emojis ni con 80 productos", () => {
    const many = Array.from({ length: 80 }, (_, i) => line(i, "Producto 😀 largo número " + i));
    for (const [lines, customer] of [[[line(1)], heavy(5000)], [many, heavy(5000)], [[line(1, "🧴".repeat(500))], heavy(80)]] as const) {
      const r = buildSummaryDetailed("suplementos", [...lines], customer, "WEB-1");
      const url = buildWhatsAppUrl("+1 809 555 0100", r.text);
      expect(url.length).toBeLessThanOrEqual(2000);
      expect(r.trimmed).toBe(true);
    }
  });
  it("conserva el total y el aviso legal aunque recorte", () => {
    const r = buildSummaryDetailed("maquillaje", [line(1)], heavy(5000), "WEB-1");
    expect(r.text).toContain("Total: RD$ 2,469.00");
    expect(r.text).toContain("sujeto a disponibilidad");
  });
});

describe("Consulta directa desde Caja", () => {
  it("abre solo un borrador con variante, cantidad y precio", () => {
    const chat = directChat("maquillaje", [line(1,"Sol & Mar")], "8092345678")!;
    const url = new URL(chat.url!);
    expect(url.host).toBe("wa.me");
    expect(url.pathname).toBe("/18092345678");
    expect(url.searchParams.get("text")).toContain("Sol & Mar (Beige) × 2");
    expect(chat.text).toContain("RD$ 2,469.00");
  });
  it("sin número válido solo ofrece el texto y sin líneas no ofrece nada", () => {
    expect(directChat("suplementos", [line(1)], "+1-000-000-0002")?.url).toBeNull();
    expect(directChat("suplementos", [])).toBeNull();
  });
  it("conserva los 20 productos sin mandar una lista truncada", () => {
    const chat = directChat("fajas-tenis", Array.from({ length:20 }, (_,i)=>line(i,"Prenda larga ".repeat(10)+i)), "8292345678")!;
    expect(chat.url).toBe("https://wa.me/18292345678");
    expect(chat.text).toContain("20. Prenda larga");
    expect(chat.long).toBe(true);
  });
});
