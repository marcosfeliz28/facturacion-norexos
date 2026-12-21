import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { sanitizeCatalog } from "./catalog-live";
import { filterProducts } from "./catalogView";
import { loadHighlights, matchHighlights } from "./destacados";
import { brandIndex, brandOf } from "./marcas.mjs";
import { BrandPage, BrandsPage } from "./marcas-page";
import { ProductCard } from "./pages";
import type { Catalog, Product } from "./types";

const prod = (id: string, name: string, brand = "", price = 100, availability: "disponible" | "agotado" = "disponible"): Product => ({
  id, slug: id, name, brand, description: "", area: "suplementos", category: "Suplementos", imageUrl: null,
  variants: [{ id: `v-${id}`, label: "Única", attributes: {}, price, availability }],
});
const catalog = (...items: Product[]): Catalog => ({ updatedAt: "2026-12-21T00:00:00.000Z", items });

describe("marcas", () => {
  it("usa el campo y, si falta o es interno, el nombre", () => {
    expect(brandOf({ brand: "MUSCLETECH", name: "x" })).toBe("MuscleTech");
    expect(brandOf({ brand: "Nexora", name: "Tenis New Balance 9060 Gris" })).toBe("");
    expect(brandOf({ brand: "Nexora", name: "New Balance 9060 Gris" })).toBe("New Balance");
    expect(brandOf({ brand: "", name: "Lipo-6 Black Ultra Concentrate - Nutrex" })).toBe("Nutrex");
    expect(brandOf({ brand: "", name: "LOréal Paris Infallible" })).toBe("L'Oréal");
    expect(brandOf({ brand: "", name: "Corrector azul L.A. Girl" })).toBe("L.A. Girl");
  });
  it("no adivina: genéricos y coincidencias a medias quedan sin marca", () => {
    for (const name of ["Cinturilla tipo corset M", "Sin marca Brocha doble", "Brocha pelo animal sintético", "Macadamia oil", "Shaker negro"])
      expect(brandOf({ brand: "", name })).toBe("");
  });
  it("junta mayúsculas distintas en una sola página", () => {
    const list = brandIndex([prod("a", "x", "Dymatize"), prod("b", "y", "DYMATIZE"), prod("c", "Vaso")]);
    expect(list.map((b) => [b.slug, b.items.length])).toEqual([["dymatize", 2]]);
  });
  it("índice y página enlazan y listan solo lo suyo; una marca inexistente no se inventa", () => {
    const c = catalog(prod("a", "Whey A", "Dymatize"), prod("b", "Whey B", "NOW"));
    expect(renderToStaticMarkup(<BrandsPage catalog={c} />)).toContain('href="/marca/dymatize"');
    const page = renderToStaticMarkup(<BrandPage catalog={c} slug="dymatize" />);
    expect(page).toContain("Whey A");
    expect(page).not.toContain("Whey B");
    expect(renderToStaticMarkup(<BrandPage catalog={c} slug="nexora" />)).toContain("Marca no encontrada");
  });
});

describe("más vendidos y super especiales", () => {
  const c = catalog(prod("a", "A"), prod("b", "B"), prod("z", "Z", "", 100, "agotado"));
  it("respeta el orden, quita agotados, desconocidos y repetidos", () => {
    const h = matchHighlights({ masVendidos: ["b", "z", "nada", "a", "b"], superEspeciales: [] }, c);
    expect(h.top.map((p) => p.id)).toEqual(["b", "a"]);
  });
  it("una rebaja exige que el precio en pantalla sea el rebajado", () => {
    const d = (productId: string, antes: unknown, ahora: unknown) => ({ productId, variantId: `v-${productId}`, antes, ahora });
    const h = matchHighlights({ masVendidos: [], superEspeciales: [d("a", 125, 100), d("b", 125, 90), d("z", 125, 100), d("b", 80, 100), d("b", "125", 100), null] }, c);
    expect(h.drops.map((x) => [x.product.id, x.before])).toEqual([["a", 125]]);
    const html = renderToStaticMarkup(<ProductCard p={h.drops[0]!.product} drop={h.drops[0]} />);
    expect(html).toContain("−20 %");
    expect(html).toContain("Antes </span>RD$ 125.00</s>");
  });
  it("una respuesta con otra forma es un error, no una lista vacía", () => {
    expect(() => matchHighlights({ items: [] }, c)).toThrow();
  });
});

describe("catálogo en vivo", () => {
  it("no ofrece productos a RD$ 0 y acepta las direcciones largas de la API", () => {
    const out = sanitizeCatalog(catalog(prod("sin-precio", "Bolso", "", 0), { ...prod("a", "Nike"), slug: "nike-p6000-eur--21fcbc" }));
    expect(out?.items.map((p) => p.slug)).toEqual(["nike-p6000-eur--21fcbc"]);
  });
});

describe("búsqueda", () => {
  it("no encuentra por la marca interna y sí por la marca reconocida", () => {
    const items = [prod("a", "Creatina", "Nexora"), prod("b", "Tenis 9060", "New Balance")];
    expect(filterProducts(items, { q: "nexora", cat: "" } as never)).toEqual([]);
    expect(filterProducts(items, { q: "new balance", cat: "" } as never).map((p) => p.id)).toEqual(["b"]);
  });
});

describe("carga de destacados", () => {
  it("no guarda un 200 con formato malo: el reintento vuelve a pedir", async () => {
    const good = { masVendidos: [], superEspeciales: [] };
    const request = vi.fn().mockResolvedValueOnce(Response.json({})).mockResolvedValueOnce(Response.json(good));
    vi.stubGlobal("fetch", request);
    try {
      await expect(loadHighlights()).rejects.toThrow("Formato incorrecto");
      await expect(loadHighlights()).resolves.toEqual(good);
      await loadHighlights();
      expect(request).toHaveBeenCalledTimes(2);
    } finally { vi.unstubAllGlobals(); }
  });
});
