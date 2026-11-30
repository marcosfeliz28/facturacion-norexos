import { describe, expect, it } from "vitest";
import {
  LOYALTY_DISCOUNT_PERCENT,
  LOYALTY_MIN_MARGIN,
  LOYALTY_MIN_TOTAL,
  LOYALTY_REQUIRED_PURCHASES,
  countsAsLoyaltyPurchase,
  isFiveLbPresentation,
  isLoyaltyExcluded,
  lineTotals,
  loyaltyLineDiscount,
  loyaltyProgress,
  type LoyaltySale,
} from "./index";

// Fidelidad (pedido de Marcos): 5 compras de más de RD$ 5,000.00 pagadas
// completas en efectivo y/o transferencia dan 10 % en las ventas siguientes,
// salvo proteínas de 5 libras, sin bajar nunca del 15 % de margen.
const since = new Date("2026-12-01T12:00:00Z");
const after = new Date("2026-12-02T12:00:00Z");
const before = new Date("2026-11-30T12:00:00Z");

const sale = (over: Partial<LoyaltySale> = {}): LoyaltySale => ({
  status: "completed",
  total: 6000,
  createdAt: after,
  creditBalance: 0,
  returnCount: 0,
  payments: [{ method: "cash", amount: 6000, status: "ok", entryType: "sale" }],
  ...over,
});

describe("constantes del beneficio", () => {
  it("5 compras, mayores a 5,000.00, 10 % y margen mínimo 15 %", () => {
    expect(LOYALTY_REQUIRED_PURCHASES).toBe(5);
    expect(LOYALTY_MIN_TOTAL).toBe(5000);
    expect(LOYALTY_DISCOUNT_PERCENT).toBe(10);
    expect(LOYALTY_MIN_MARGIN).toBe(15);
  });
});

describe("countsAsLoyaltyPurchase", () => {
  it("exactamente RD$ 5,000.00 no cuenta; 5,000.01 sí", () => {
    const p = (n: number) => [
      { method: "cash", amount: n, status: "ok", entryType: "sale" },
    ];
    expect(
      countsAsLoyaltyPurchase(sale({ total: 5000, payments: p(5000) }), since),
    ).toBe(false);
    expect(
      countsAsLoyaltyPurchase(
        sale({ total: "5000.00", payments: p(5000) }),
        since,
      ),
    ).toBe(false);
    expect(
      countsAsLoyaltyPurchase(
        sale({ total: 5000.01, payments: p(5000.01) }),
        since,
      ),
    ).toBe(true);
    expect(
      countsAsLoyaltyPurchase(
        sale({ total: "5000.01", payments: p(5000.01) }),
        since,
      ),
    ).toBe(true);
  });
  it("efectivo, transferencia verificada o ambos cuentan", () => {
    expect(countsAsLoyaltyPurchase(sale(), since)).toBe(true);
    expect(
      countsAsLoyaltyPurchase(
        sale({
          payments: [
            {
              method: "transfer",
              amount: 6000,
              status: "ok",
              entryType: "sale",
            },
          ],
        }),
        since,
      ),
    ).toBe(true);
    expect(
      countsAsLoyaltyPurchase(
        sale({
          payments: [
            { method: "cash", amount: 2500, status: "ok", entryType: "sale" },
            {
              method: "transfer",
              amount: 3500,
              status: "ok",
              entryType: "sale",
            },
          ],
        }),
        since,
      ),
    ).toBe(true);
  });
  it("pago mixto efectivo + tarjeta no cuenta", () => {
    expect(
      countsAsLoyaltyPurchase(
        sale({
          payments: [
            { method: "cash", amount: 3000, status: "ok", entryType: "sale" },
            { method: "card", amount: 3000, status: "ok", entryType: "sale" },
          ],
        }),
        since,
      ),
    ).toBe(false);
  });
  it("crédito, contraentrega o nota de crédito no cuentan", () => {
    for (const method of ["credit", "cod", "credit_note"])
      expect(
        countsAsLoyaltyPurchase(
          sale({
            payments: [
              { method, amount: 6000, status: "ok", entryType: "sale" },
            ],
          }),
          since,
        ),
      ).toBe(false);
    // Saldo pendiente aunque haya un pago en efectivo.
    expect(
      countsAsLoyaltyPurchase(
        sale({
          creditBalance: 1000,
          payments: [
            { method: "cash", amount: 5000.5, status: "ok", entryType: "sale" },
          ],
        }),
        since,
      ),
    ).toBe(false);
  });
  it("transferencia sin verificar o rechazada no cuenta", () => {
    for (const status of ["pending_verification", "rejected"])
      expect(
        countsAsLoyaltyPurchase(
          sale({
            payments: [
              { method: "transfer", amount: 6000, status, entryType: "sale" },
            ],
          }),
          since,
        ),
      ).toBe(false);
  });
  it("pagos incompletos o cobros posteriores no completan la factura", () => {
    expect(
      countsAsLoyaltyPurchase(
        sale({
          payments: [
            { method: "cash", amount: 5000, status: "ok", entryType: "sale" },
          ],
        }),
        since,
      ),
    ).toBe(false);
    expect(
      countsAsLoyaltyPurchase(
        sale({
          payments: [
            {
              method: "cash",
              amount: 6000,
              status: "ok",
              entryType: "installment",
            },
          ],
        }),
        since,
      ),
    ).toBe(false);
    expect(countsAsLoyaltyPurchase(sale({ payments: [] }), since)).toBe(false);
  });
  it("factura anulada no cuenta", () => {
    expect(countsAsLoyaltyPurchase(sale({ status: "voided" }), since)).toBe(
      false,
    );
  });
  it("factura con devolución deja de contar", () => {
    expect(countsAsLoyaltyPurchase(sale({ returnCount: 1 }), since)).toBe(
      false,
    );
  });
  it("compra anterior a la cuenta no cuenta (no es retroactivo)", () => {
    expect(countsAsLoyaltyPurchase(sale({ createdAt: before }), since)).toBe(
      false,
    );
    expect(countsAsLoyaltyPurchase(sale({ createdAt: since }), since)).toBe(
      true,
    );
  });
  it("efectivo en dólares es efectivo (el monto ya viene en pesos)", () => {
    expect(
      countsAsLoyaltyPurchase(
        sale({
          payments: [
            {
              method: "cash",
              amount: 6000,
              status: "ok",
              entryType: "sale",
              currency: "USD",
            } as any,
          ],
        }),
        since,
      ),
    ).toBe(true);
  });
});

describe("loyaltyProgress", () => {
  const five = Array.from({ length: 5 }, () => sale());
  it("cliente sin cuenta (sin fecha) no tiene beneficio", () => {
    const p = loyaltyProgress(five, null);
    expect(p).toMatchObject({ counted: 0, eligible: false, remaining: 5 });
  });
  it("4 compras que cuentan: sin beneficio, falta 1", () => {
    const p = loyaltyProgress(five.slice(0, 4), since);
    expect(p).toMatchObject({ counted: 4, eligible: false, remaining: 1 });
  });
  it("5 compras que cuentan: con beneficio", () => {
    const p = loyaltyProgress(five, since);
    expect(p).toMatchObject({ counted: 5, eligible: true, remaining: 0 });
  });
  it("compras de más no pasan de lo real pero siguen con beneficio", () => {
    const p = loyaltyProgress([...five, sale(), sale()], since);
    expect(p).toMatchObject({ counted: 7, eligible: true, remaining: 0 });
  });
  it("una de las 5 se anula: vuelve a 4 y pierde el beneficio", () => {
    const p = loyaltyProgress(
      [...five.slice(0, 4), sale({ status: "voided" })],
      since,
    );
    expect(p).toMatchObject({ counted: 4, eligible: false });
  });
  it("una de las 5 se devuelve: vuelve a 4", () => {
    const p = loyaltyProgress(
      [...five.slice(0, 4), sale({ returnCount: 2 })],
      since,
    );
    expect(p).toMatchObject({ counted: 4, eligible: false });
  });
  it("las compras no tienen que ser seguidas", () => {
    const mixed = [
      sale(),
      sale({ total: 100, payments: [{ method: "cash", amount: 100 }] }),
      sale(),
      sale({ status: "voided" }),
      sale(),
      sale(),
      sale(),
    ];
    expect(loyaltyProgress(mixed, since).counted).toBe(5);
  });
});

describe("isFiveLbPresentation", () => {
  it.each([
    "5 lb",
    "5lb",
    "5 LB",
    "5 lbs",
    "5 Lbs.",
    "5-lb",
    "5 libras",
    "5 libra",
    "cinco libras",
    "Isoflex - ALLMAX - Vanilla / 5 lb",
    "Vainilla/5LB (bolsa)",
    "5.0 lb",
    "5,00 lb",
    "2.27 kg",
    "2,27 kg",
    "2.268 kg",
    "2.3 kg",
    "2270 g",
    "2268 gr",
    "5 pounds",
  ])("%s es 5 libras", (text) => {
    expect(isFiveLbPresentation(text)).toBe(true);
  });
  it.each([
    "2 lb",
    "4.5 lb",
    "15 lb",
    "25 lb",
    "1.5 lb (bolsa)",
    "5.15 lb",
    "5.83 lb",
    "10 lb",
    "/3 LB",
    "6 lb",
    "50 lb",
    "5 caps",
    "5 oz",
    "2 kg",
    "1.32 kg",
    "30 servicios",
    "",
    "Tenis size 5",
    "Talla 5",
  ])("%s NO es 5 libras", (text) => {
    expect(isFiveLbPresentation(text)).toBe(false);
  });
});

describe("isLoyaltyExcluded (proteína de 5 lb)", () => {
  const base = { id: "p1", sku: "INV-1", categoryName: "Suplementos" };
  it("proteína 5 lb (presentación en el nombre) queda excluida", () => {
    expect(
      isLoyaltyExcluded({
        ...base,
        name: "Gold Standard 100% Whey - Optimum Nutrition - Vanilla Ice Cream / 5 lb",
      }),
    ).toBe(true);
    expect(
      isLoyaltyExcluded({
        ...base,
        name: "Isoflex - ALLMAX - Chocolate / 5 lb",
      }),
    ).toBe(true);
  });
  it("presentación en atributos de la variante o categoría Proteínas", () => {
    expect(
      isLoyaltyExcluded({
        ...base,
        categoryName: "Proteínas",
        name: "Fresa",
        attributes: { tamaño: "5 lb" },
      }),
    ).toBe(true);
    expect(
      isLoyaltyExcluded({
        ...base,
        name: "Proteína Whey",
        attributes: { tamaño: "2.27 kg" },
      }),
    ).toBe(true);
  });
  it("proteína de otra presentación NO queda excluida", () => {
    for (const name of [
      "Gold Standard 100% Whey - Vanilla / 2 lb",
      "Isopure - Vanilla / 4.5 lb",
      "ISO100 Hydrolyzed - Dymatize - Fudge Brownie / 3 lb",
      "ISO100 Hydrolyzed - Fruity Pebbles / 1.34 lb",
    ])
      expect(isLoyaltyExcluded({ ...base, name })).toBe(false);
  });
  it("producto de 5 lb que no es proteína NO queda excluido", () => {
    expect(
      isLoyaltyExcluded({ ...base, name: "Creatina monohidratada / 5 lb" }),
    ).toBe(false);
  });
  it("las proteínas sin tamaño reconocible no se excluyen (van a revisión)", () => {
    expect(
      isLoyaltyExcluded({
        ...base,
        name: "Animal 100% Whey Protein - Vanilla",
      }),
    ).toBe(false);
  });
  it("regla configurable: excluir o incluir un producto a mano", () => {
    expect(
      isLoyaltyExcluded(
        { ...base, name: "Muscle Milk Pro Series Gainer - Vanilla / 5 lb" },
        { excludeIds: [] },
      ),
    ).toBe(false);
    expect(
      isLoyaltyExcluded(
        { ...base, name: "Muscle Milk Pro Series Gainer - Vanilla / 5 lb" },
        { excludeIds: ["INV-1"] },
      ),
    ).toBe(true);
    expect(
      isLoyaltyExcluded(
        { ...base, name: "Isoflex - ALLMAX - Chocolate / 5 lb" },
        { includeIds: ["p1"] },
      ),
    ).toBe(false);
    expect(
      isLoyaltyExcluded(
        { ...base, name: "Mass Gainer / 5 lb" },
        { proteinWords: ["gainer"] },
      ),
    ).toBe(true);
  });
});

describe("loyaltyLineDiscount", () => {
  // Margen de Marcos: (cobrado − costo) / cobrado, sin restar ITBIS.
  const marginOf = (charged: number, cost: number) =>
    ((charged - cost) / charged) * 100;
  const input = (over: Record<string, unknown> = {}) => ({
    qty: 1,
    unitPrice: 1000,
    unitCost: 500,
    taxRate: 18,
    taxIncluded: true,
    currentPercent: 0,
    excluded: false,
    missingCost: false,
    ...over,
  });
  it("margen sobrado: 10 % completo", () => {
    const r = loyaltyLineDiscount(input());
    expect(r).toMatchObject({ percent: 10, status: "applied", capped: false });
  });
  it("proteína de 5 lb excluida: nada", () => {
    const r = loyaltyLineDiscount(input({ excluded: true }));
    expect(r).toMatchObject({ percent: 0, status: "excluded" });
  });
  it("sin costo: nada (no se puede garantizar el 15 %)", () => {
    expect(loyaltyLineDiscount(input({ missingCost: true }))).toMatchObject({
      percent: 0,
      status: "no_cost",
    });
  });
  it("línea cuyo margen quedaría bajo 15 %: se reduce al máximo que lo conserva", () => {
    // Precio 1000, costo 800: margen 20 %; con 10 % queda 11.1 %.
    const r = loyaltyLineDiscount(input({ unitCost: 800 }));
    expect(r.status).toBe("applied");
    expect(r.capped).toBe(true);
    expect(r.percent).toBeGreaterThan(0);
    expect(r.percent).toBeLessThan(10);
    const t = lineTotals(1, 1000, r.percent, 18, true);
    expect(marginOf(t.total, 800)).toBeGreaterThanOrEqual(15);
    // Un centésimo más de descuento ya rompería el 15 %.
    const over = lineTotals(1, 1000, r.percent + 0.01, 18, true);
    expect(marginOf(over.total, 800)).toBeLessThan(15 + 1e-9);
    expect(r.percent).toBeCloseTo(5.88, 1);
  });
  it("margen ya en 15 % o menos: ningún descuento", () => {
    expect(loyaltyLineDiscount(input({ unitCost: 850 }))).toMatchObject({
      percent: 0,
      status: "margin_floor",
    });
    expect(loyaltyLineDiscount(input({ unitCost: 900 }))).toMatchObject({
      percent: 0,
    });
    expect(loyaltyLineDiscount(input({ unitCost: 1200 }))).toMatchObject({
      percent: 0,
    });
  });
  it("descuento manual o promoción mayor que el 10 %: prevalece, no se suman", () => {
    expect(loyaltyLineDiscount(input({ currentPercent: 15 }))).toMatchObject({
      percent: 0,
      status: "manual_higher",
    });
    expect(loyaltyLineDiscount(input({ currentPercent: 10 }))).toMatchObject({
      percent: 0,
      status: "manual_higher",
    });
  });
  it("descuento manual menor que el 10 %: se aplica el mayor (el 10 %), sin sumar", () => {
    const r = loyaltyLineDiscount(input({ currentPercent: 4 }));
    expect(r).toMatchObject({ percent: 10, status: "applied" });
  });
  it("descuento manual menor que el tope de margen: aplica el tope", () => {
    const r = loyaltyLineDiscount(input({ unitCost: 800, currentPercent: 2 }));
    expect(r.percent).toBeGreaterThan(2);
    expect(r.percent).toBeLessThan(10);
  });
  it("descuento manual mayor que el tope de margen: prevalece el manual", () => {
    const r = loyaltyLineDiscount(input({ unitCost: 800, currentPercent: 8 }));
    expect(r).toMatchObject({ percent: 0, status: "manual_higher" });
  });
  // B1: con ITBIS NO incluido el margen se mide contra el importe ANTES del
  // ITBIS (el ITBIS sumado no es ganancia). Regla de la dueña: sin restar ITBIS.
  it("ITBIS no incluido: precio 1,000 y costo 900 (margen real 0 %) no recibe descuento", () => {
    const r = loyaltyLineDiscount(input({ unitCost: 900, taxIncluded: false }));
    expect(r).toMatchObject({ percent: 0, status: "margin_floor" });
  });
  it("ITBIS no incluido: precio 1,000 y costo 800 se topa donde el margen real queda en 15 %", () => {
    const r = loyaltyLineDiscount(input({ unitCost: 800, taxIncluded: false }));
    expect(r.status).toBe("applied");
    expect(r.capped).toBe(true);
    expect(r.percent).toBeCloseTo(5.88, 1);
    const t = lineTotals(1, 1000, r.percent, 18, false);
    expect(marginOf(t.net, 800)).toBeGreaterThanOrEqual(15);
    const over = lineTotals(1, 1000, r.percent + 0.01, 18, false);
    expect(marginOf(over.net, 800)).toBeLessThan(15 + 1e-9);
  });
  it("ITBIS incluido: resultados idénticos a los de siempre", () => {
    const at = (unitCost: number) =>
      loyaltyLineDiscount(input({ unitCost, taxIncluded: true })).percent;
    expect(at(500)).toBe(10);
    expect(at(850)).toBe(0);
    expect(at(820)).toBeCloseTo(3.52, 2);
    expect(at(800)).toBeCloseTo(5.88, 2);
  });
  it("ITBIS no incluido: nunca baja del 15 % medido antes del ITBIS (barrido)", () => {
    for (const qty of [1, 3, 0.5, 12.25])
      for (const unitCost of [100, 333.33, 640, 700, 799.99, 849.99, 900])
        for (const taxRate of [0, 18]) {
          const r = loyaltyLineDiscount(
            input({
              qty,
              unitCost,
              taxRate,
              taxIncluded: false,
              unitPrice: 999.99,
            }),
          );
          if (r.percent > 0) {
            const t = lineTotals(qty, 999.99, r.percent, taxRate, false);
            const cents = Math.round(t.net * 100);
            const costCents = Math.round(unitCost * qty * 100);
            expect((cents - costCents) * 100).toBeGreaterThanOrEqual(
              15 * cents,
            );
          }
        }
  });
  it("cantidades, ITBIS no incluido y redondeo nunca bajan del 15 %", () => {
    for (const qty of [1, 2, 3, 7, 0.5, 12.25])
      for (const unitCost of [100, 333.33, 499.99, 640, 700, 799.99, 849.99])
        for (const taxIncluded of [true, false]) {
          const r = loyaltyLineDiscount(
            input({ qty, unitCost, taxIncluded, unitPrice: 999.99 }),
          );
          expect(r.percent).toBeLessThanOrEqual(10);
          expect(r.percent).toBeGreaterThanOrEqual(0);
          if (r.percent > 0) {
            const t = lineTotals(qty, 999.99, r.percent, 18, taxIncluded);
            const cents = Math.round(t.total * 100);
            const costCents = Math.round(unitCost * qty * 100);
            expect((cents - costCents) * 100).toBeGreaterThanOrEqual(
              15 * cents,
            );
          }
        }
  });
});
