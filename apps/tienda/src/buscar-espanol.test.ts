import { describe, expect, it } from "vitest";
import { filterProducts, matchesQuery } from "./catalogView";
import type { Product } from "./types";

const p = (name: string, category = "Suplementos", brand = "") => ({ name, brand, category }) as unknown as Product;

describe("buscador en español (pedido de Marcos, 14-dic)", () => {
  it("entiende palabras en español para productos con nombre en inglés", () => {
    expect(matchesQuery("Gold Standard 100% Whey Protein", "proteína")).toBe(true);
    expect(matchesQuery("Creatine Monohydrate", "creatina")).toBe(true);
    expect(matchesQuery("Fit Me Matte Foundation", "base")).toBe(true);
    expect(matchesQuery("Instant Age Rewind Concealer", "correctores")).toBe(true);
    expect(matchesQuery("Hydroxycut Hardcore Lipo-6", "quemador")).toBe(true);
  });
  it("exige todas las palabras y sigue sin distinguir acentos ni mayúsculas", () => {
    expect(matchesQuery("Isopure Zero Carb Protein Vanilla", "proteína vainilla")).toBe(true);
    expect(matchesQuery("Isopure Zero Carb Protein Chocolate", "proteína vainilla")).toBe(false);
    expect(matchesQuery("Chaleco Génesis M", "GENESIS")).toBe(true);
    expect(matchesQuery("Creatine Monohydrate", "")).toBe(true);
  });
  it("el filtro del área usa el mismo criterio e incluye la categoría", () => {
    const items = [p("Whey Protein"), p("Air Max 90", "Tenis", "Nike")];
    expect(filterProducts(items, { q: "proteina", cat: "" })).toHaveLength(1);
    expect(filterProducts(items, { q: "tenis", cat: "" })).toHaveLength(1);
  });
});
