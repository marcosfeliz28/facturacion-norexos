import { describe, expect, it, vi } from "vitest";
import { clearanceDiscountLimit, lineTotals } from "../packages/shared/src/index";
import { cappedPromotionDiscount } from "../apps/api/src/sales";
import * as inventory from "../apps/api/src/inventory";
import { AdminController } from "../apps/api/src/admin";

// N-12 G1/G2. Reglas de la dueña: margen = (cobrado − costo)/cobrado SIN restar
// ITBIS, mínimo 15 %, costo 0 o nulo = dato faltante, el precio no se cambia.
const marginOf = (total: number, cost: number) => (total - cost) / total;
const product = { taxRate: 18, categoryId: "c", brand: "X", category: { requiresExpiry: false } };
const variantOf = (over: Record<string, unknown> = {}) => ({
  id: "v", productId: "p", price: 236, costAvg: 100, product, lots: [], ...over,
});

describe("G2 · clearanceDiscountLimit con datos faltantes o inválidos", () => {
  it.each([
    ["costo 0", 100, 0],
    ["costo null", 100, null],
    ["costo undefined", 100, undefined],
    ["costo NaN", 100, NaN],
    ["costo negativo", 100, -5],
    ["costo Infinity", 100, Infinity],
    ["precio 0", 0, 50],
    ["precio negativo", -100, 50],
    ["precio NaN", NaN, 50],
    ["precio null", null, 50],
  ])("%s devuelve 0 (sin descuento)", (_n, price, cost) => {
    expect(clearanceDiscountLimit(price as number, cost as number, 18, true)).toBe(0);
    expect(clearanceDiscountLimit(price as number, cost as number, 18, false, 3)).toBe(0);
  });

  it("con costo real positivo sigue dando descuento", () => {
    expect(clearanceDiscountLimit(236, 100, 18, true)).toBe(50);
    expect(clearanceDiscountLimit(0.5, 0.01, 18, true)).toBeGreaterThan(0);
  });
});

describe("Caja: cappedPromotionDiscount con promos extremas", () => {
  for (const isClearance of [true, false]) {
    it(`percent 100 con isClearance ${isClearance} queda en margen >= 15 % y sin tocar el precio`, () => {
      const v = variantOf({ costAvg: 120 });
      const before = JSON.stringify(v);
      const off = cappedPromotionDiscount({ type: "percent", value: 100, isClearance, scope: { variantId: "v" } }, v, 1, true);
      expect(off).toBeGreaterThan(0);
      expect(off).toBeLessThan(100);
      expect(marginOf(lineTotals(1, 236, off, 18, true).total, 120)).toBeGreaterThanOrEqual(0.15);
      expect(JSON.stringify(v)).toBe(before);
      expect(v.price).toBe(236);
    });

    it(`percent negativo con isClearance ${isClearance} nunca rebaja`, () => {
      const off = cappedPromotionDiscount({ type: "percent", value: -30, isClearance, scope: { variantId: "v" } }, variantOf(), 1, true);
      expect(off).toBeLessThanOrEqual(0);
    });

    it(`producto sin costo (0) con isClearance ${isClearance}: ninguna promo rebaja`, () => {
      const v = variantOf({ costAvg: 0 });
      for (const promo of [
        { type: "percent", value: 100 }, { type: "percent", value: 20 },
        { type: "amount", value: 50 }, { type: "special_price", value: 100 },
      ]) {
        expect(cappedPromotionDiscount({ ...promo, isClearance, scope: { variantId: "v" } }, v, 1, true)).toBe(0);
      }
    });
  }

  it("costAvg null (Number(null)=0) tampoco autoriza rebaja", () => {
    const v = variantOf({ costAvg: null });
    expect(cappedPromotionDiscount({ type: "percent", value: 50, scope: {} }, v, 1, true)).toBe(0);
  });
});

describe("G1 · kits: el costo real es la suma de los componentes", () => {
  // Kit con costAvg 0 y sin lotes; sus componentes cuestan 180 por kit.
  const kit = variantOf({ costAvg: 0 });
  const promo = { type: "percent", value: 50, isClearance: false, scope: { variantId: "v" } };

  it("sin kitCost el kit con costAvg 0 es dato faltante: no rebaja", () => {
    expect(cappedPromotionDiscount(promo, kit, 1, true)).toBe(0);
  });

  it("con kitCost 180 el descuento respeta el 15 % sobre el costo de los componentes", () => {
    const off = cappedPromotionDiscount(promo, kit, 1, true, 180);
    expect(off).toBeGreaterThan(0);
    expect(off).toBeLessThan(50);
    expect(marginOf(lineTotals(1, 236, off, 18, true).total, 180)).toBeGreaterThanOrEqual(0.15);
    expect(marginOf(lineTotals(1, 236, off + 0.01, 18, true).total, 180)).toBeLessThan(0.15);
    expect(kit.price).toBe(236);
  });

  it("componentes más caros que el costAvg guardado del kit: manda el mayor", () => {
    const kitCaro = variantOf({ costAvg: 100 }); // costAvg desactualizado
    const off = cappedPromotionDiscount(promo, kitCaro, 1, true, 180);
    expect(marginOf(lineTotals(1, 236, off, 18, true).total, 180)).toBeGreaterThanOrEqual(0.15);
    // Sin kitCost se cobraría por debajo del 15 % real.
    const ciego = cappedPromotionDiscount(promo, kitCaro, 1, true);
    expect(marginOf(lineTotals(1, 236, ciego, 18, true).total, 180)).toBeLessThan(0.15);
  });

  it("varias unidades: el margen se cumple sobre el total de la línea", () => {
    const off = cappedPromotionDiscount(promo, kit, 4, true, 180);
    expect(marginOf(lineTotals(4, 236, off, 18, true).total, 180 * 4)).toBeGreaterThanOrEqual(0.15);
  });

  it("kitCost no baja el piso existente del lote FEFO caro", () => {
    const v = variantOf({ costAvg: 100, lots: [{ qty: 1, cost: 190, expiryDate: new Date("2030-01-01") }] });
    const off = cappedPromotionDiscount(promo, v, 1, true, 150);
    expect(marginOf(lineTotals(1, 236, off, 18, true).total, 190)).toBeGreaterThanOrEqual(0.15);
  });

  it("kitCostOf suma costAvg × cantidad de cada componente", () => {
    const fn = (inventory as any).kitCostOf;
    expect(typeof fn).toBe("function");
    expect(fn([{ qty: 2, costAvg: "50.25" }, { qty: 0.5, costAvg: 80 }])).toBeCloseTo(140.5, 2);
    expect(fn([])).toBe(0);
  });
});

describe("POST promotions (AdminController)", () => {
  const make = (variant: unknown) => {
    const create = vi.fn().mockResolvedValue({ id: "promo" });
    const db = {
      variant: { findFirst: vi.fn().mockResolvedValue(variant) },
      settings: { findUnique: vi.fn().mockResolvedValue({ data: { taxIncluded: true } }) },
      promotion: { create },
      auditLog: { create: vi.fn() },
    };
    return { create, controller: new AdminController(db as any) };
  };
  const input = (over: Record<string, unknown>) => ({
    name: "Oferta", type: "percent", value: 40,
    startsAt: "2026-10-24T00:00:00.000Z", endsAt: "2026-12-24T00:00:00.000Z",
    scope: { variantId: "60000000-0000-4000-8000-000000000001" }, isClearance: false, ...over,
  });
  const actor = { id: "actor", branchId: "main" } as any;
  const base = { price: 236, product: { taxRate: 18, category: { requiresExpiry: false } }, lots: [] };

  it("rechaza oferta en producto sin costo (0) con isClearance true y false", async () => {
    for (const isClearance of [true, false]) {
      const { create, controller } = make({ ...base, costAvg: 0 });
      await expect(controller.promotion(input({ isClearance }), actor)).rejects.toThrow(/supera el descuento máximo/);
      expect(create).not.toHaveBeenCalled();
    }
  });

  it("rechaza percent 100", async () => {
    const { create, controller } = make({ ...base, costAvg: 100 });
    await expect(controller.promotion(input({ value: 100 }), actor)).rejects.toThrow(/máximo/);
    expect(create).not.toHaveBeenCalled();
  });

  it("rechaza valor negativo sin crear la promoción", async () => {
    const { create, controller } = make({ ...base, costAvg: 100 });
    await expect(controller.promotion(input({ value: -10 }), actor)).rejects.toThrow();
    expect(create).not.toHaveBeenCalled();
  });

  it("kit con costAvg 0 y componentes de 180: rechaza 40 % y acepta 10 %", async () => {
    const kitComponents = [{ qty: 1, componentVariant: { costAvg: 100 } }, { qty: 2, componentVariant: { costAvg: 40 } }];
    const rejected = make({ ...base, costAvg: 0, kitComponents });
    await expect(rejected.controller.promotion(input({ value: 40 }), actor)).rejects.toThrow(/supera el descuento máximo/);
    expect(rejected.create).not.toHaveBeenCalled();
    const accepted = make({ ...base, costAvg: 0, kitComponents });
    await accepted.controller.promotion(input({ value: 10 }), actor);
    expect(accepted.create).toHaveBeenCalledTimes(1);
  });
});
