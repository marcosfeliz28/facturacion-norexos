import { readFileSync } from "node:fs";
import { join } from "node:path";
import { renderToString } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { EspecialesPage } from "./especiales-page";
import { ESPECIALES_URL, especialesVisibles, hayEspecialesVigentes, isVigente, loadEspeciales, mostrarEnlaceEspeciales, sanitizeEspeciales, todayDR, type Especial } from "./especiales";
import { formatRD } from "./format";
import { mockCatalog } from "./mock";
import type { Catalog } from "./types";

// Ejemplo de especial SOLO para pruebas (el JSON publicado va vacío).
const HOY = new Date("2026-12-10T15:00:00Z"); // 11:00 en Santo Domingo
const ejemplo: Especial = {
  id: "navidad-2026", titulo: "Especial de Navidad", foto: "/especiales/navidad-2026.webp",
  productos: ["labial-mate", "base-liquida", "proteina-whey"], nota: "Edición de temporada",
};
const text = (html: string) => html.replace(/<[^>]+>/g, " ").replace(/&#x27;/g, "'").replace(/\s+/g, " ");
const render = (especiales: Especial[] | null, catalog: Catalog = mockCatalog, now = HOY) => renderToString(<EspecialesPage catalog={catalog} especiales={especiales} now={now} />);

describe("precios: salen del catálogo, no del JSON", () => {
  it("muestra el precio vigente del catálogo con formato RD$", () => {
    const html = render([ejemplo]);
    expect(html).toContain(formatRD(650));
    expect(html).not.toContain("Desde " + formatRD(650));   // labial-mate
    expect(html).toContain(formatRD(1200.5));            // base-liquida
    expect(html).toContain(formatRD(2450));
    expect(html).toContain("Desde " + formatRD(2450));  // proteina-whey
  });
  it("si el catálogo cambia de precio, la página cambia con él", () => {
    const caro: Catalog = { ...mockCatalog, items: mockCatalog.items.map((p) => (p.slug === "base-liquida" ? { ...p, variants: p.variants.map((v) => ({ ...v, price: 999 })) } : p)) };
    const html = render([ejemplo], caro);
    expect(html).toContain(formatRD(999));
    expect(html).not.toContain(formatRD(1200.5));
  });
  it("un precio colado en el JSON se descarta y nunca se muestra", () => {
    const sucio = { especiales: [{ ...ejemplo, precio: 1, price: 2, descuento: 50, productos: ejemplo.productos }] };
    const limpio = sanitizeEspeciales(sucio);
    expect(JSON.stringify(limpio)).not.toMatch(/precio|price|descuento/);
    const html = render(limpio);
    expect(html).not.toContain("RD$ 1.00");
    expect(html).not.toContain("RD$ 2.00");
    expect(html).toContain(formatRD(1200.5));
  });
  it("el manifiesto publicado solo incluye campos permitidos", () => {
    const raw = readFileSync(join(import.meta.dirname, "..", "public", "especiales", "especiales.json"), "utf8");
    const parsed = JSON.parse(raw);
    expect(parsed).toEqual({ especiales: sanitizeEspeciales(parsed) });
  });
});

describe("vigencia (hora de Santo Domingo)", () => {
  it("un especial vencido no se muestra", () => {
    const vencido = { ...ejemplo, hasta: "2026-12-09" };
    expect(especialesVisibles([vencido], mockCatalog, HOY)).toHaveLength(0);
    expect(render([vencido])).toContain("No hay especiales vigentes");
    expect(render([vencido])).not.toContain("Especial de Navidad");
  });
  it("el día límite sigue vigente y el siguiente no", () => {
    const e = { ...ejemplo, hasta: "2026-12-10" };
    expect(isVigente(e, HOY)).toBe(true);
    // 2026-12-11 02:00 UTC sigue siendo 10/12 22:00 en Santo Domingo.
    expect(todayDR(new Date("2026-12-11T02:00:00Z"))).toBe("2026-12-10");
    expect(isVigente(e, new Date("2026-12-11T02:00:00Z"))).toBe(true);
    expect(isVigente(e, new Date("2026-12-11T04:30:00Z"))).toBe(false);
  });
  it("sin «hasta» no vence", () => {
    expect(isVigente(ejemplo, new Date("2035-01-01T00:00:00Z"))).toBe(true);
  });
  it("muestra «Hasta el» con la fecha", () => {
    expect(text(render([{ ...ejemplo, hasta: "2026-12-24" }]))).toContain("Hasta el 24/12/2026");
  });
});

describe("productos del especial", () => {
  it("un slug que ya no existe se omite sin romper la página", () => {
    const html = render([{ ...ejemplo, productos: ["labial-mate", "ya-no-existe-abc123", "base-liquida"] }]);
    expect(html).toContain("Labial mate");
    expect(html).toContain("Base líquida");
    expect(html).not.toContain("ya-no-existe");
  });
  it("si no queda ningún producto, el especial no se muestra", () => {
    const html = render([{ ...ejemplo, productos: ["no-existe-1", "no-existe-2"] }]);
    expect(html).toContain("No hay especiales vigentes");
  });
  it("un producto agotado se muestra como agotado y no se puede añadir", () => {
    const agotado: Catalog = { ...mockCatalog, items: mockCatalog.items.map((p) => (p.slug === "base-liquida" ? { ...p, variants: p.variants.map((v) => ({ ...v, availability: "agotado" as const })) } : p)) };
    const html = render([{ ...ejemplo, productos: ["base-liquida"] }], agotado);
    expect(html).toContain("Agotado");
    expect(html).toMatch(/<button[^>]*disabled[^>]*>No disponible<\/button>/);
    expect(html).not.toContain("Añadir a plataforma");
  });
  it("producto de una sola opción: botón de añadir; con varias opciones: enlace a la ficha", () => {
    const html = render([{ ...ejemplo, productos: ["base-liquida", "labial-mate"] }]);
    expect(html).toContain("Añadir a plataforma");
    expect(html).toContain("Elegir opción");
    expect(html).toContain('href="/p/labial-mate"');
    expect(html).toContain('href="/p/base-liquida"');
  });
  it("muestra foto, título y nota del especial", () => {
    const html = render([ejemplo]);
    expect(html).toContain('src="/especiales/navidad-2026.webp"');
    expect(html).toContain("Especial de Navidad");
    expect(html).toContain("Edición de temporada");
  });
});

describe("estados y accesibilidad", () => {
  it("estado vacío amable", () => {
    expect(text(render([]))).toContain("No hay especiales vigentes");
  });
  it("mientras carga no dice «No hay especiales vigentes»", () => {
    const html = render(null);
    expect(html).not.toContain("No hay especiales vigentes");
    expect(text(html)).toContain("Cargando especiales");
  });
});

describe("el enlace del menú coincide con la página", () => {
  it("con catálogo cargado, un especial vigente cuyos slugs ya no existen NO muestra el enlace", () => {
    const huerfano = { ...ejemplo, productos: ["ya-no-existe-1"] };
    expect(hayEspecialesVigentes([huerfano], HOY)).toBe(true);
    expect(mostrarEnlaceEspeciales([huerfano], mockCatalog, HOY)).toBe(false);
    expect(mostrarEnlaceEspeciales([huerfano, ejemplo], mockCatalog, HOY)).toBe(true);
  });
  it("mientras el catálogo carga, basta con un especial vigente", () => {
    expect(mostrarEnlaceEspeciales([ejemplo], undefined, HOY)).toBe(true);
    expect(mostrarEnlaceEspeciales([], undefined, HOY)).toBe(false);
    expect(mostrarEnlaceEspeciales([{ ...ejemplo, hasta: "2026-01-01" }], mockCatalog, HOY)).toBe(false);
  });
});

describe("carga del JSON", () => {
  it("lee con GET y sin credenciales, y sanea", async () => {
    const fetchImpl = vi.fn().mockResolvedValue({ ok: true, json: async () => ({ especiales: [{ ...ejemplo, precio: 5 }] }) });
    const lista = await loadEspeciales(fetchImpl as unknown as typeof fetch);
    expect(fetchImpl).toHaveBeenCalledWith(ESPECIALES_URL, expect.objectContaining({ method: "GET", credentials: "omit" }));
    expect(lista).toEqual([ejemplo]);
  });
  it("si falla o viene roto, devuelve lista vacía sin lanzar", async () => {
    expect(await loadEspeciales(vi.fn().mockRejectedValue(new Error("red")) as unknown as typeof fetch)).toEqual([]);
    expect(await loadEspeciales(vi.fn().mockResolvedValue({ ok: false }) as unknown as typeof fetch)).toEqual([]);
    expect(await loadEspeciales(vi.fn().mockResolvedValue({ ok: true, json: async () => "basura" }) as unknown as typeof fetch)).toEqual([]);
  });
  it("descarta entradas con foto fuera de /especiales/<id>.webp, ids repetidos y sin productos", () => {
    const lista = sanitizeEspeciales({ especiales: [
      { ...ejemplo, foto: "https://malo.com/x.jpg" },
      { ...ejemplo, id: "a", foto: "/especiales/a.webp" },
      { ...ejemplo, id: "a", foto: "/especiales/a.webp" },
      { ...ejemplo, id: "b", foto: "/especiales/b.webp", productos: [] },
    ] });
    expect(lista.map((e) => e.id)).toEqual(["a"]);
  });
});

it("una fecha imposible no convierte la oferta en permanente", () => {
  expect(sanitizeEspeciales([{ ...ejemplo, hasta: "2026-02-31" }])).toEqual([]);
});
