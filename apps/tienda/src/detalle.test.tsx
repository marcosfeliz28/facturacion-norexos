import { renderToString } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { findProduct, getProduct } from "./api";
import { availabilityStamp } from "./format";
import { mockCatalog } from "./mock";
import { ProductPage } from "./pages";

const first = mockCatalog.items[0]!;

describe("getProduct", () => {
  it("devuelve el producto por slug", async () => {
    expect(await getProduct(first.slug)).toEqual(first);
  });
  it("devuelve null si no existe o el slug está vacío", async () => {
    expect(await getProduct("no-existe-abc123")).toBeNull();
    expect(await getProduct("  ")).toBeNull();
  });
  it("tolera mayúsculas y espacios", async () => {
    expect(await getProduct(`  ${first.slug.toUpperCase()} `)).toEqual(first);
    expect(findProduct(mockCatalog, ` ${first.slug.toUpperCase()}`)).toEqual(first);
  });
});

describe("Disponibilidad consultada", () => {
  it("usa hora de Santo Domingo (UTC-4)", () => {
    expect(availabilityStamp("2026-11-29T02:38:38.924Z")).toBe("Disponibilidad consultada el 28/11 a las 22:38");
    expect(availabilityStamp("2026-11-25T12:00:00Z")).toBe("Disponibilidad consultada el 25/11 a las 08:00");
  });
  it("fecha inválida no muestra nada", () => {
    expect(availabilityStamp("basura")).toBeNull();
  });
  it("aparece en la ficha del producto", () => {
    expect(renderToString(<ProductPage catalog={mockCatalog} slug={first.slug} />)).toContain("Disponibilidad consultada el 25/11 a las 08:00");
  });
});
