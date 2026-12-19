import { renderToString } from "react-dom/server";
import { expect, it } from "vitest";
import { mockCatalog } from "./mock";
import { CatalogPage } from "./pages";
import { RopaPage } from "./Ropa";
import type { Product } from "./types";

const one = mockCatalog.items[1]!;
const multiple = mockCatalog.items[0]!;
const sorted = (s: string) => s.replace(/<!-- -->/g, "");

it("anuncia la acción visible seguida del nombre de cada producto de catálogo", () => {
  const items: Product[] = [
    one,
    { ...one, id: "base-2", slug: "base-2", name: "Base mate" },
    multiple,
    { ...one, id: "base-agotada", slug: "base-agotada", name: "Base agotada", variants: [{ ...one.variants[0]!, availability: "agotado" }] },
    { ...one, id: "base-vacia", slug: "base-vacia", name: "Base sin opciones", variants: [] },
  ];
  const html = sorted(renderToString(<CatalogPage catalog={{ ...mockCatalog, items }} area="maquillaje" />));
  expect(html).toMatch(/aria-label="Añadir a plataforma: Base líquida"[^>]*>Añadir a plataforma<\/button>/);
  expect(html).toMatch(/aria-label="Añadir a plataforma: Base mate"[^>]*>Añadir a plataforma<\/button>/);
  expect(html).toMatch(/aria-label="Elegir opción: Labial mate">Elegir opción<\/a>/);
  expect(html).toMatch(/aria-label="No disponible: Base agotada"[^>]*disabled=""[^>]*>No disponible<\/button>/);
  expect(html).toMatch(/aria-label="Sin opciones disponibles: Base sin opciones"[^>]*disabled=""[^>]*>Sin opciones disponibles<\/button>/);
});

it("distingue tallas y acciones de prendas sin cambiar las etiquetas visibles", () => {
  const ropa = (name: string, slug: string, product = one): Product => ({ ...product, id: slug, slug, name, area: "ropa" });
  const items = [
    ropa("Short rojo S", "short-rojo-s"),
    ropa("Short rojo M", "short-rojo-m"),
    ropa("Top azul S", "top-azul-s", multiple),
  ];
  const html = sorted(renderToString(<RopaPage catalog={{ ...mockCatalog, items }} />));
  expect(html).toMatch(/aria-label="S · Talla de Short rojo S"[^>]*>S<\/button>/);
  expect(html).toMatch(/aria-label="M · Talla de Short rojo M"[^>]*>M<\/button>/);
  expect(html).toMatch(/aria-label="S · Talla de Top azul S"[^>]*>S<\/button>/);
  expect(html).toMatch(/aria-label="Añadir: Short rojo S"[^>]*>Añadir<\/button>/);
  expect(html).toMatch(/href="\/p\/top-azul-s" class="garment-add" aria-label="Ver opciones: Top azul S">Ver opciones<\/a>/);
});
