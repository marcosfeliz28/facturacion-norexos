import { describe, expect, it } from "vitest";
import { brandLine, displayBrand } from "./format";
import { filterProducts } from "./catalogView";
import type { Product } from "./types";

describe("marca interna Nexora", () => {
  it("no se muestra: queda solo la categoría", () => {
    expect(displayBrand("Nexora")).toBe("");
    expect(displayBrand("  NEXORA ")).toBe("");
    expect(brandLine("Nexora", "Tenis")).toBe("Tenis");
  });
  it("una marca real se muestra tal cual", () => {
    expect(displayBrand("Dymatize")).toBe("Dymatize");
    expect(brandLine("Dymatize", "Suplementos")).toBe("Dymatize · Suplementos");
    expect(brandLine("", "Fajas")).toBe("Fajas");
  });
  it("buscar «nexora» no encuentra productos por esa marca", () => {
    const item = { id: "1", slug: "a", name: "Nike Free Negro", brand: "Nexora", category: "Tenis" } as unknown as Product;
    expect(filterProducts([item], { q: "nexora", cat: "" } as never)).toHaveLength(0);
    expect(filterProducts([item], { q: "nike", cat: "" } as never)).toHaveLength(1);
  });
});
