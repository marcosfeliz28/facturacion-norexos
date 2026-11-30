import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { loyaltyReport } from "../apps/api/src/loyalty-report";

// La lista de proteínas de 5 lb que la regla deja fuera, con nombres reales de
// la copia pública de la tienda (apps/tienda/public/catalog.json, 29-nov).
const p = (name: string) => ({
  name,
  categoryName: "Suplementos",
  attributes: { presentacion: "Único" },
});

describe("reporte de exclusiones de fidelidad", () => {
  const r = loyaltyReport([
    p("Gold Standard 100% Whey - Optimum Nutrition - Vanilla Ice Cream / 5 lb"),
    p("Gold Standard 100% Whey - Optimum Nutrition - Vanilla Ice Cream / 2 lb"),
    p("ISO100 Hydrolyzed - Dymatize - Fudge Brownie / 5 lb"),
    p("ISO100 HYDROLYZED - DYMATIZE - FUDGE BROWNIE /3 LB"),
    p("Isoflex - ALLMAX - Vanilla / 5 lb"),
    p("Muscle Milk Pro Series Gainer - Vanilla / 5 lb"),
    p("100% Mass Gainer - MuscleTech - Vanilla Milkshake / 5.15 lb"),
    p("ISOPURE - VANILLA / 4.5 LB"),
    p("Animal 100% Whey Protein - Vanilla"),
    p("Creatine Monohydrate - Isopure - 100 servicios / 500 g; unflavored"),
    p("Adidas Campus Gris Size 5"),
  ]);
  it("excluye solo proteína de exactamente 5 lb", () => {
    expect(r.excluded.map((x) => x.name)).toEqual([
      "Gold Standard 100% Whey - Optimum Nutrition - Vanilla Ice Cream / 5 lb",
      "ISO100 Hydrolyzed - Dymatize - Fudge Brownie / 5 lb",
      "Isoflex - ALLMAX - Vanilla / 5 lb",
    ]);
  });
  it("manda a decidir lo cercano a 5 lb y los ganadores de masa", () => {
    expect(r.review.map((x) => x.product.name)).toEqual([
      "Muscle Milk Pro Series Gainer - Vanilla / 5 lb",
      "100% Mass Gainer - MuscleTech - Vanilla Milkshake / 5.15 lb",
      "ISOPURE - VANILLA / 4.5 LB",
    ]);
  });
  it("lista aparte la proteína sin tamaño", () => {
    expect(r.proteinWithoutSize.map((x) => x.name)).toEqual([
      "Animal 100% Whey Protein - Vanilla",
      "Creatine Monohydrate - Isopure - 100 servicios / 500 g; unflavored",
    ]);
  });
  it("sobre la copia pública de la tienda solo excluye productos que dicen 5 lb", () => {
    const catalog = JSON.parse(
      readFileSync("apps/tienda/public/catalog.json", "utf8"),
    ) as {
      items: {
        id: string;
        name: string;
        category: string;
        variants: { label: string; attributes: Record<string, string> }[];
      }[];
    };
    const all = catalog.items.flatMap((i) =>
      i.variants.map((v) => ({
        id: i.id,
        name: i.name,
        categoryName: i.category,
        attributes: { ...v.attributes, presentacion: v.label },
      })),
    );
    const out = loyaltyReport(all).excluded;
    // Si el catálogo cambia, este número se revisa con Marcos (docs/operacion/FIDELIDAD_CUENTAS.md).
    expect(out.length).toBeGreaterThan(0);
    for (const x of out) expect(x.name).toMatch(/5 lb$/i);
  });
});
