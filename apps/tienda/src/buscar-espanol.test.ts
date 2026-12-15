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

describe("buscador en español: casos del catálogo real (QA de N1, 15-dic)", () => {
  it("«pre entreno» y «pre-entreno» valen como «preentreno»", () => {
    for (const q of ["pre entreno", "pre-entreno", "preentreno"]) expect(matchesQuery("C4 Original Pre-Workout Fruit Punch", q)).toBe(true);
  });
  it("los sinónimos cortos van como palabra completa: «ceja» no trae brownies ni «labial» trae Lipo-6", () => {
    expect(matchesQuery("Brow Wiz Pencil", "ceja")).toBe(true);
    expect(matchesQuery("Misslyn Ultra Precise Eyebrow Pencil", "cejas")).toBe(true);
    expect(matchesQuery("Platinum HydroWhey", "proteína")).toBe(true);
    expect(matchesQuery("100% Mass Gainer", "ganador de masa")).toBe(true);
    expect(matchesQuery("Carnivor Fudge Brownie", "ceja")).toBe(false);
    expect(matchesQuery("Hydroxycut Hardcore Lipo-6", "labial")).toBe(false);
    expect(matchesQuery("Super Stay Matte Ink Lip", "labial")).toBe(true);
  });
  it("«quemador» sigue encontrando Hydroxycut y PhedraCut", () => {
    expect(matchesQuery("Hydroxycut Hardcore Elite", "quemador")).toBe(true);
    expect(matchesQuery("PhedraCut Lipo XT", "quemador")).toBe(true);
    expect(matchesQuery("Cuticle Oil", "quemador")).toBe(false);
  });
});
