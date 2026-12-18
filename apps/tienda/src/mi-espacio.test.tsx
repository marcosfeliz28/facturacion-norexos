import { renderToString as render } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { addToCart, emptyCarts, selectionCount, type Carts } from "./cart";
import { MySpaceView } from "./mi-espacio";
import { mockCatalog } from "./mock";
import { CartView, QuoteView } from "./pages";
import { focusAfterNavigation, type RouteState } from "./router";
import { AREAS, AREA_LABEL, type Area } from "./types";

// React separa los textos con comentarios; se quitan para comparar el texto visible.
const renderToString = (node: Parameters<typeof render>[0]) => render(node).replaceAll("<!-- -->", "");

// Productos de prueba repartidos por las cuatro áreas; no usan ni modifican el catálogo real.
function cartsWith(count: number): Carts {
  let carts = emptyCarts();
  for (let i = 0; i < count; i += 1) {
    const area = AREAS[i % AREAS.length]!;
    const base = area === "ropa" ? { ...mockCatalog.items[0]!, area, name: "Prueba S" } : mockCatalog.items.find((p) => p.area === area)!;
    const variant = base.variants.find((v) => v.availability !== "agotado")!;
    const product = { ...base, id: `prueba-${i}`, slug: `prueba-${i}`, name: `Producto de prueba ${i}`, variants: [{ ...variant, id: `prueba-v-${i}` }] };
    const r = addToCart(carts, area, product, `prueba-v-${i}`);
    if (!r.ok) throw new Error(`no se pudo preparar ${i}`);
    carts = r.carts;
  }
  return carts;
}

describe.each([0, 3, 4, 10, 20])("recorrido con %i productos de prueba", (count) => {
  const carts = cartsWith(count);
  const perArea = (a: Area) => carts[a].length;

  it("prepara el escenario esperado", () => {
    expect(selectionCount(carts)).toBe(count);
  });

  it("Caja agrupa las áreas con productos y permite explorar las vacías", () => {
    const html = renderToString(<CartView carts={carts} />);
    for (const a of AREAS) {
      if (count && !perArea(a)) {
        expect(html).toContain(`href="/${a}"`);
        expect(html).not.toContain(`href="/cotizacion/${a}"`);
        expect(html).not.toContain(`data-area="${a}"`);
        continue;
      }
      expect(html).toContain(`id="h-${a}"`);
      expect(html).toContain(`aria-labelledby="h-${a}"`);
      expect(html).toContain(`${AREA_LABEL[a]} (${perArea(a)})`);
      // «Pedir cotización» solo existe con productos en esa área.
      expect(html.includes(`href="/cotizacion/${a}"`)).toBe(perArea(a) > 0);
    }
    expect(html.includes("PLATAFORMA VACÍA")).toBe(count === 0);
    expect(html.includes("Aún no hay productos de")).toBe(count === 0);
  });

  it("Carrito conserva cada línea en su carrito de área", () => {
    const html = renderToString(<CartView carts={carts} />);
    for (const a of AREAS) for (const l of carts[a]) expect(html).toContain(l.name);
  });

  it("Mi espacio enlaza carrito y cotización de las cuatro áreas y deja cuenta/puntos deshabilitados", () => {
    const html = renderToString(<MySpaceView carts={carts} />);
    expect(html).toContain("<h1");
    for (const a of AREAS) {
      expect(html).toContain(`href="/carrito#h-${a}"`);
      expect(html).toContain(`href="/cotizacion/${a}"`);
    }
    expect(html).toContain(`${count} / 20`);
    for (const label of ["Crear mi cuenta · Próximamente", "Entrar con correo · Próximamente", "Mis puntos · Próximamente"]) {
      expect(html).toMatch(new RegExp(`<button[^>]*disabled[^>]*>${label}</button>`));
    }
  });

  it.each([...AREAS])("Cotización de %s tiene retorno visible al carrito de su área", (a) => {
    const html = renderToString(<QuoteView group={a} lines={carts[a]} catalog={mockCatalog} />);
    expect(html).toContain(`href="/carrito#h-${a}"`);
    expect(html).toContain("Volver al carrito");
    expect(html).toContain("<h1");
    // No hay envío durante el render: el formulario no envía y los botones son type="button".
    expect(html).not.toContain('type="submit"');
  });
});

describe("cuatro carritos independientes en Mi espacio", () => {
  it("cada área muestra solo sus unidades", () => {
    let carts = emptyCarts();
    const add = (area: Area, idx: number, qty: number) => {
      const base = area === "ropa" ? { ...mockCatalog.items[0]!, area, name: "Prueba S" } : mockCatalog.items.find((p) => p.area === area)!;
      const v = base.variants.find((x) => x.availability !== "agotado")!;
      const r = addToCart(carts, area, { ...base, id: `x${idx}`, variants: [{ ...v, id: `xv${idx}` }] }, `xv${idx}`, qty);
      if (r.ok) carts = r.carts;
    };
    add("maquillaje", 1, 2); add("suplementos", 2, 1); add("fajas-tenis", 3, 4); add("ropa", 4, 5);
    const html = renderToString(<MySpaceView carts={carts} />);
    expect(html).toContain("2 unidades");
    expect(html).toContain("1 unidad<");
    expect(html).toContain("4 unidades");
    expect(html).toContain("5 unidades");
  });
});

// Documento mínimo: la lógica de foco se prueba aquí; el navegador real se cubre en qa/mi-espacio-recorrido.mjs.
function fakeDoc(ids: string[], selectors: Record<string, string> = {}, header = 0) {
  const els = new Map<string, ReturnType<typeof el>>();
  function el(id: string, tag = "H2") {
    const attrs = new Set<string>();
    return { id, tagName: tag, hasAttribute: (n: string) => attrs.has(n), setAttribute: (n: string) => attrs.add(n), focus: vi.fn(), scrollIntoView: vi.fn(), getBoundingClientRect: () => ({ top: 500, bottom: 530 }) };
  }
  for (const id of ids) els.set(id, el(id));
  const scrollBy = vi.fn();
  const doc = {
    defaultView: { scrollBy, getComputedStyle: () => ({ display: "block" }) },
    querySelectorAll: () => ({ forEach: (fn: (e: unknown) => void) => { if (header) fn({ getBoundingClientRect: () => ({ bottom: header }) }); } }),
    getElementById: (id: string) => els.get(id) ?? null,
    querySelector: (sel: string) => (selectors[sel] ? els.get(selectors[sel]!) ?? null : null),
  };
  return { doc: doc as unknown as Document, els, scrollBy };
}
const state = (over: Partial<RouteState>): RouteState => ({ path: "/carrito", hash: "", seq: 1, kind: "push", ...over });

describe("foco tras navegar", () => {
  it("enfoca y desplaza el ancla del área aunque la página se haya montado después", () => {
    const { doc, els, scrollBy } = fakeDoc(["h-suplementos", "main"], {}, 252);
    expect(focusAfterNavigation(state({ hash: "#h-suplementos" }), doc)).toBe(true);
    expect(els.get("h-suplementos")!.focus).toHaveBeenCalledWith({ preventScroll: true });
    // Título a 500 px, cabecera de 252 px: se desplaza para dejarlo 16 px bajo la cabecera.
    expect(scrollBy).toHaveBeenCalledWith(0, 500 - 252 - 16);
  });
  it("cerrar Mi espacio gana al #ancla de la página a la que se vuelve", () => {
    const { doc, els } = fakeDoc(["account-link", "h-fajas-tenis"], { "#account-link": "account-link" });
    focusAfterNavigation(state({ hash: "#h-fajas-tenis", kind: "pop", returnFocus: "#account-link", forceReturn: true }), doc);
    expect(els.get("account-link")!.focus).toHaveBeenCalled();
    expect(els.get("h-fajas-tenis")!.focus).not.toHaveBeenCalled();
  });
  it("un regreso implícito (Atrás) a una página con ancla enfoca el ancla, no el disparador", () => {
    const { doc, els } = fakeDoc(["account-link", "h-fajas-tenis"], { "#account-link": "account-link" });
    focusAfterNavigation(state({ hash: "#h-fajas-tenis", kind: "pop", returnFocus: "#account-link" }), doc);
    expect(els.get("h-fajas-tenis")!.focus).toHaveBeenCalled();
    expect(els.get("account-link")!.focus).not.toHaveBeenCalled();
  });
  it("sin ancla, enfoca el h1 de la página y nunca BODY", () => {
    const { doc, els } = fakeDoc(["h1", "main"], { "main h1": "h1" });
    expect(focusAfterNavigation(state({ path: "/cotizacion/maquillaje" }), doc)).toBe(true);
    expect(els.get("h1")!.focus).toHaveBeenCalledWith({ preventScroll: true });
    expect(els.get("h1")!.hasAttribute("tabindex")).toBe(true);
  });
  it("sin h1 usa main", () => {
    const { doc, els } = fakeDoc(["main"]);
    expect(focusAfterNavigation(state({}), doc)).toBe(true);
    expect(els.get("main")!.focus).toHaveBeenCalled();
  });
  it("al cerrar Mi espacio devuelve el foco al disparador", () => {
    const { doc, els } = fakeDoc(["account-link", "h1"], { "#account-link": "account-link", "main h1": "h1" });
    focusAfterNavigation(state({ path: "/", returnFocus: "#account-link", kind: "pop" }), doc);
    expect(els.get("account-link")!.focus).toHaveBeenCalled();
    expect(els.get("h1")!.focus).not.toHaveBeenCalled();
  });
  it("la carga inicial sin ancla no roba el foco; con ancla sí lo mueve", () => {
    const { doc, els } = fakeDoc(["h-fajas-tenis", "h1"], { "main h1": "h1" });
    expect(focusAfterNavigation(state({ kind: "inicial", seq: 0 }), doc)).toBe(false);
    expect(focusAfterNavigation(state({ kind: "inicial", seq: 0, hash: "#h-fajas-tenis" }), doc)).toBe(true);
    expect(els.get("h-fajas-tenis")!.focus).toHaveBeenCalled();
  });
  it("un ancla inexistente cae al h1", () => {
    const { doc, els } = fakeDoc(["h1"], { "main h1": "h1" });
    expect(focusAfterNavigation(state({ hash: "#no-existe" }), doc)).toBe(true);
    expect(els.get("h1")!.focus).toHaveBeenCalled();
  });
});
