import { describe, expect, it } from "vitest";
import { areaHead, productHead, productJsonLd } from "./seo";
import type { Product } from "./types";

const p: Product = {
  id: "id-interno", slug: "labial-rojo-1a", name: "Labial Rojo", brand: "Nexora", description: "", area: "maquillaje",
  category: "Labios", imageUrl: "/products/fotos/labial.webp",
  variants: [
    { id: "v-secreto-1", label: "Rojo", attributes: {}, price: 650, availability: "disponible" },
    { id: "v-secreto-2", label: "Nude", attributes: {}, price: 500, availability: "agotado" },
    { id: "v-secreto-3", label: "Rosa", attributes: {}, price: 700, availability: "pocas" },
  ],
};

describe("SEO por página", () => {
  it("JSON-LD de la ficha: DOP, availability, sin description/rating/SKU inventados", () => {
    const ld = productJsonLd(p, "https://tienda.test") as Record<string, any>;
    expect(ld["@type"]).toBe("Product");
    expect(ld.image).toBe("https://tienda.test/products/fotos/labial.webp");
    expect(ld).not.toHaveProperty("description");
    expect(ld).not.toHaveProperty("aggregateRating");
    expect(ld.offers.map((o: any) => [o.priceCurrency, o.availability.split("/").pop()])).toEqual([
      ["DOP", "InStock"], ["DOP", "OutOfStock"], ["DOP", "LimitedAvailability"],
    ]);
    const s = JSON.stringify(ld);
    expect(s).not.toMatch(/sku|v-secreto|id-interno/i);
  });
  it("con description la incluye", () => {
    expect(productJsonLd({ ...p, description: "Mate" }, "")).toHaveProperty("description", "Mate");
  });
  it("title/description de ficha: nombre, marca, precio desde", () => {
    const h = productHead(p, "https://tienda.test");
    expect(h.title).toBe("Labial Rojo | Nexora | Maquillaje");
    expect(h.description).toContain("Desde RD$ 500.00");
    expect(h.path).toBe("/p/labial-rojo-1a");
    expect(h.image).toBe(p.imageUrl);
    expect(JSON.stringify(h)).not.toMatch(/sku|v-secreto/i);
  });
  it("área tiene title y description propios", () => {
    expect(areaHead("suplementos").title).toBe("Suplementos | Tienda");
    expect(areaHead("suplementos").path).toBe("/suplementos");
  });
});
