import { expect, it } from "vitest";
import { alternatives, options, readFacets, refine, withFacets } from "./catalogFacets";
import { mockCatalog } from "./mock";
import type { Product } from "./types";

const base = mockCatalog.items[0]!;
const shoe: Product = { ...base, area: "fajas-tenis", name: "Tenis Size 10", category: "Tenis", variants: [
  { ...base.variants[0]!, attributes: {}, price: 800 },
  { ...base.variants[2]!, attributes: { talla: "11" }, price: 400 },
] };
const choices = options([shoe]);
const filters = { q: "", cat: "", ...readFacets("", choices) };

it("requires price, stock and size on the same variant", () => {
  expect(choices.sizes).toEqual(["10","11"]);
  expect(refine([shoe], { ...filters, max:"500", stock:"disponible" })).toEqual([]);
  expect(refine([shoe], { ...filters, talla:"11", stock:"disponible" })).toEqual([]);
  expect(refine([shoe], { ...filters, talla:"10", min:"800", stock:"disponible" })).toEqual([shoe]);
  expect(refine([shoe], { ...filters, marca:"Other" })).toEqual([]);
});

it("preserves search, category and additional filters on return", () => {
  const values = { talla:"11", stock:"agotado", min:"200", max:"400", marca:shoe.brand };
  const search = withFacets("?q=tenis&cat=Tenis", { ...filters, ...values });
  expect(search.startsWith("?q=tenis&cat=Tenis&")).toBe(true);
  expect(readFacets(search, choices)).toEqual(values);
  expect(options([{ ...shoe, brand:"Nexora" }]).brands).toEqual([]);
});

it("only includes other products in stock in the same area and category", () => {
  const other = { ...shoe, id:"other" };
  expect(alternatives(shoe, [shoe, other, { ...other, variants:[] }, { ...other, category:"Other" },
    { ...other, area:"suplementos" }, { ...other, variants:[shoe.variants[1]!] }])).toEqual([other]);
});
