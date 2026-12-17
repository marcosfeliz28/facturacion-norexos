import { describe, expect, it } from "vitest";
import { canonicalUrl, productMetaDescription, siteBase } from "./seo";

describe("SEO de la ficha", () => {
  it("canonical usa el dominio real o VITE_SITE_URL, sin barras dobles", () => {
    expect(siteBase("")).toBe("https://macgen.store");
    expect(siteBase("https://prueba.test//")).toBe("https://prueba.test");
    expect(canonicalUrl("p/abc", "https://macgen.store")).toBe("https://macgen.store/p/abc");
    expect(canonicalUrl("/p/abc", "https://macgen.store")).toBe("https://macgen.store/p/abc");
  });
  it("description sale de nombre, marca y categoría; oculta la marca interna y no trae precios", () => {
    const d = productMetaDescription({ name: "Labial Rojo", brand: "Nexora", category: "Maquillaje" });
    expect(d).toBe("Labial Rojo. Maquillaje en MACGEN.");
    expect(productMetaDescription({ name: "Whey", brand: "Dymatize", category: "Suplementos" })).toContain("de Dymatize");
    expect(d).not.toMatch(/RD\$|\d/);
    expect(productMetaDescription({ name: "x".repeat(300), brand: "", category: "c" }).length).toBeLessThanOrEqual(160);
  });
});
