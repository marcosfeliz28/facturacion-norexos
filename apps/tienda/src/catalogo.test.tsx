import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { renderToString } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { PAGE_SIZE, filterProducts, filtersToSearch, rangeLabel, readFilters, readReturnState, visibleCount } from "./catalogView";
import { mockCatalog } from "./mock";
import { CatalogPage } from "./pages";
import type { Catalog, Product } from "./types";

const base = mockCatalog.items[1]!;
const makeCatalog = (n: number, category = "Rostro"): Catalog => ({
  updatedAt: "2026-11-25T12:00:00Z",
  items: Array.from({ length: n }, (_, i): Product => ({ ...base, id: `t-${i + 1}`, slug: `producto-${i + 1}`, name: `Producto ${String(i + 1).padStart(2, "0")}`, area: "maquillaje", category })),
});
const render = (n: number) => renderToString(<CatalogPage catalog={makeCatalog(n)} area="maquillaje" />).replace(/<!-- -->/g, "");
const cards = (html: string) => (html.match(/<li class="card"/g) ?? []).length;
const moreButton = (html: string) => /<button[^>]*class="btn"[^>]*>Cargar más/.test(html);

describe("#51B Cargar más: cantidades 0, 1, 12, 13 y 24", () => {
  it("0 resultados: mensaje, sin tarjetas ni botón", () => {
    const html = render(0);
    expect(cards(html)).toBe(0);
    expect(html).toContain("No hay productos con ese filtro.");
    expect(html).toContain("0 productos con este filtro");
    expect(moreButton(html)).toBe(false);
  });
  it("1 resultado: una tarjeta, aviso final y sin botón", () => {
    const html = render(1);
    expect(cards(html)).toBe(1);
    expect(html).toContain("Mostrando los 1 producto");
    expect(html).toContain("Llegaste al final: viste los 1 producto.");
    expect(moreButton(html)).toBe(false);
  });
  it("12 resultados: las 12 sin botón", () => {
    const html = render(12);
    expect(cards(html)).toBe(12);
    expect(html).toContain("Mostrando los 12 productos");
    expect(moreButton(html)).toBe(false);
  });
  it("13 resultados: 12 tarjetas, botón y conteo sobre el total filtrado", () => {
    const html = render(13);
    expect(cards(html)).toBe(12);
    expect(html).toContain("Mostrando 1–12 de 13 productos");
    expect(moreButton(html)).toBe(true);
    expect(html).toContain("(1 más, quedan 1)");
    expect(html).not.toContain("Producto 13");
  });
  it("24 resultados: 12 tarjetas y botón; 25 mantiene 12", () => {
    const html = render(24);
    expect(cards(html)).toBe(12);
    expect(html).toContain("Mostrando 1–12 de 24 productos");
    expect(html).toContain("(12 más, quedan 12)");
    expect(cards(render(25))).toBe(12);
  });
});

describe("#51B lógica de cantidad visible", () => {
  it("sube de 12 en 12 hasta el total, sin duplicados ni saltos", () => {
    const items = makeCatalog(30).items;
    let requested = PAGE_SIZE;
    const seen: string[][] = [];
    for (let guard = 0; guard < 5; guard += 1) {
      const count = visibleCount(items.length, requested);
      seen.push(items.slice(0, count).map((p) => p.id));
      if (count >= items.length) break;
      requested = count + PAGE_SIZE;
    }
    expect(seen.map((s) => s.length)).toEqual([12, 24, 30]);
    const last = seen.at(-1)!;
    expect(new Set(last).size).toBe(30);
    expect(last).toEqual(items.map((p) => p.id));
  });
  it("mínimo 12, nunca más que el total, entradas raras se normalizan", () => {
    expect(visibleCount(100, 0)).toBe(12);
    expect(visibleCount(100, NaN)).toBe(12);
    expect(visibleCount(5, 12)).toBe(5);
    expect(visibleCount(0, 12)).toBe(0);
    expect(visibleCount(100, 36.9)).toBe(36);
  });
  it("el total sale de los resultados filtrados, no del catálogo ni de una cifra fija", () => {
    const items = [...makeCatalog(20, "Rostro").items, ...makeCatalog(5, "Labios").items.map((p) => ({ ...p, id: `l-${p.id}` }))];
    expect(filterProducts(items, { q: "", cat: "" })).toHaveLength(25);
    expect(filterProducts(items, { q: "", cat: "Labios" })).toHaveLength(5);
    expect(filterProducts(items, { q: "producto 03", cat: "" })).toHaveLength(2);
    expect(rangeLabel(5, 5)).toBe("Mostrando los 5 productos");
    expect(rangeLabel(12, 25)).toBe("Mostrando 1–12 de 25 productos");
  });
  it("956 no está fijado en el código de la tienda", () => {
    const dir = __dirname;
    for (const f of readdirSync(dir).filter((x) => /\.(ts|tsx)$/.test(x) && !x.includes(".test."))) {
      expect(readFileSync(join(dir, f), "utf8"), f).not.toMatch(/\b956\b/);
    }
  });
});

describe("#51B filtros en la URL", () => {
  const cats = ["Labios", "Rostro"];
  it("lee y escribe q y cat; ignora categorías inexistentes", () => {
    expect(readFilters("?q=base&cat=Rostro", cats)).toEqual({ q: "base", cat: "Rostro" });
    expect(readFilters("?cat=Zapatos", cats)).toEqual({ q: "", cat: "" });
    expect(readFilters("", cats)).toEqual({ q: "", cat: "" });
    expect(filtersToSearch({ q: "", cat: "" })).toBe("");
    expect(filtersToSearch({ q: "ba se", cat: "Rostro" })).toBe("?q=ba+se&cat=Rostro");
    expect(readFilters(filtersToSearch({ q: "ñandú & más", cat: "Labios" }), cats)).toEqual({ q: "ñandú & más", cat: "Labios" });
  });
});

describe("#51B retorno desde la ficha", () => {
  const state = { tienda51b: { key: "/maquillaje?cat=Rostro", visible: 36, originId: "t-30", scrollY: 1840 } };
  it("restaura cantidad, tarjeta de origen y posición solo para la misma URL", () => {
    expect(readReturnState(state, "/maquillaje?cat=Rostro")).toEqual({ key: "/maquillaje?cat=Rostro", visible: 36, originId: "t-30", scrollY: 1840 });
    expect(readReturnState(state, "/maquillaje")).toBeNull();
    expect(readReturnState(null, "/maquillaje")).toBeNull();
    expect(readReturnState({ tienda51b: { key: "k", visible: 3, originId: null, scrollY: 0 } }, "k")).toBeNull();
    expect(readReturnState({ tienda51b: { key: "k", visible: "x" } }, "k")).toBeNull();
  });
  it("las tarjetas llevan el id del producto para devolver el foco", () => {
    expect(render(3)).toContain('data-product-id="t-1"');
  });
  it("el código restaura primero la cantidad (estado inicial), luego foco y por último la posición, sin animación", () => {
    const src = readFileSync(join(__dirname, "pages.tsx"), "utf8");
    expect(src).toMatch(/useState\(restore\?\.visible \?\? PAGE_SIZE\)/);
    const focus = src.indexOf("focus({ preventScroll: true });\n    window.scrollTo");
    expect(focus).toBeGreaterThan(0);
    expect(src).toContain('behavior: "instant"');
    const catalogSrc = src.slice(src.indexOf("export function CatalogPage"), src.indexOf("export function ProductPage"));
    expect(catalogSrc).not.toMatch(/smooth|scrollIntoView/);
  });
});

describe("#51B controles táctiles y movimiento reducido", () => {
  const css = readFileSync(join(__dirname, "styles.css"), "utf8");
  it("el botón Cargar más reutiliza .btn (≥44 px) y los campos del filtro también", () => {
    expect(css).toMatch(/button, \.btn \{ min-height: 44px;/);
    expect(css).toMatch(/input, select, textarea \{ display: block; min-height: 44px;/);
    expect(render(13)).toMatch(/<button type="button" class="btn">Cargar más/);
  });
  it("con movimiento reducido no hay desplazamiento animado", () => {
    expect(css).toMatch(/prefers-reduced-motion: reduce\) \{ html \{ scroll-behavior: auto; \} \}/);
  });
});
