// Auditoría de dinero y existencias del paquete compartido (18-dic-2026).
// Prueba sólo funciones puras de packages/shared/src/index.ts: redondeos,
// validaciones, repartos en centavos, devoluciones, costos, caja, fechas de
// negocio (America/Santo_Domingo) y permisos. Las fechas son fijas: ninguna
// prueba depende del reloj.
import { describe, expect, it } from "vitest";
import {
  CASH_DENOMINATIONS,
  LARGE_FOREIGN_FACTOR,
  LARGE_FOREIGN_MIN_CHANGE,
  RECEIVABLE_SHIFT_LIMIT,
  abc,
  allocationCost,
  averageTicket,
  bookedLineCosts,
  breakEven,
  businessDate,
  can,
  cashCloseSchema,
  cashDifference,
  clearanceScore,
  countDenominations,
  countedQty,
  courierCharge,
  d,
  daysSince,
  deliveredSplit,
  derivedStockQty,
  expired,
  expiryDays,
  formatAmount,
  formatMoney,
  grossProfit,
  inventoryDays,
  isMoneyAmount,
  isService,
  isStockQty,
  landedCosts,
  largeForeignPayment,
  lineTotals,
  margin,
  markup,
  money,
  moneyAmount,
  netProfit,
  paymentReceiptLine,
  paymentTotals,
  permissions,
  quantity,
  receivableApprovalMessage,
  receivableApprovalReason,
  receivableNeedsApproval,
  reorderPoint,
  replayReturns,
  returnShares,
  returnedAt,
  safeDiscount,
  signedStockQty,
  splitCents,
  stockQty,
  turnover,
  usdToDop,
  weekStart,
  weightedCost,
} from "../packages/shared/src/index";

// PRNG determinista (mulberry32): las pruebas de propiedades siempre ven los
// mismos números.
function prng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const randInt = (rnd: () => number, min: number, max: number) =>
  min + Math.floor(rnd() * (max - min + 1));
const cents = (rnd: () => number, maxCents: number) =>
  randInt(rnd, 0, maxCents) / 100;
const str = (v: { toString(): string }) => v.toString();

// ───────────────────────────────────────────────────────────── redondeos
describe("money: redondeo a centavos mitad hacia arriba", () => {
  it.each([
    [1.005, 1.01],
    [2.675, 2.68],
    [0.125, 0.13],
    [0.004999, 0],
    [0.005, 0.01],
    [10.994, 10.99],
    [10.995, 11],
    [-1.005, -1.01],
    [-0.005, -0.01],
    [-2.675, -2.68],
    [1234567.895, 1234567.9],
    [0, 0],
  ])("money(%s) = %s", (input, expected) => {
    expect(money(input)).toBe(expected);
  });
  it("acepta cadenas y Decimal sin pasar por float", () => {
    expect(money("0.015")).toBe(0.02);
    expect(money(d("99999999.995"))).toBe(100000000);
  });
  it("conserva centavos exactos en importes grandes (hasta 1e12)", () => {
    expect(money("999999999999.995")).toBe(1000000000000);
    expect(money("123456789012.344")).toBe(123456789012.34);
  });
  it("-0.004 redondea a cero (en valor)", () => {
    expect(money(-0.004) === 0).toBe(true);
  });
  // HALLAZGO (menor, corregido): money (packages/shared/src/index.ts) devolvía
  // -0 para importes en (-0.005, 0): decimal.js conserva el signo al redondear
  // y toNumber() da -0. formatMoney/formatAmount lo imprimían como
  // «RD$ -0.00». Ahora money suma 0 y devuelve +0.
  it("un cero redondeado no se imprime como «RD$ -0.00»", () => {
    expect(Object.is(money(-0.004), 0)).toBe(true);
    expect(formatMoney(money(-0.004))).toBe("RD$ 0.00");
  });
  it("la suma de 0.1 + 0.2 queda en 0.30", () => {
    expect(money(0.1 + 0.2)).toBe(0.3);
  });
});

describe("quantity: redondeo a milésimas", () => {
  it.each([
    [1.0005, 1.001],
    [1.0004, 1],
    [-1.0005, -1.001],
    [0.3333333, 0.333],
    [2.9995, 3],
  ])("quantity(%s) = %s", (input, expected) => {
    expect(quantity(input)).toBe(expected);
  });
});

describe("paymentReceiptLine", () => {
  it("muestra recibido, aplicado y cambio en una línea", () => {
    expect(
      paymentReceiptLine({
        method: "Efectivo",
        tendered: 500,
        amount: 450.5,
        change: 49.5,
      }),
    ).toBe("Efectivo: Recibido RD$ 500 · Aplicado RD$ 450.5 · Cambio RD$ 49.5");
  });
});

// ──────────────────────────────────────────────────────────── validaciones
describe("isMoneyAmount", () => {
  it.each([
    [0, true],
    [0.01, true],
    [99.99, true],
    [100000000, true],
    [99999999.99, true],
    [12345678.91, true],
    [0.1 + 0.2, true],
    [-0.01, true],
    [-150.25, true],
    [1.005, false],
    [0.001, false],
    [10.123, false],
    [Number.NaN, false],
    [Number.POSITIVE_INFINITY, false],
    [Number.NEGATIVE_INFINITY, false],
  ])("isMoneyAmount(%s) = %s", (value, expected) => {
    expect(isMoneyAmount(value)).toBe(expected);
  });
  it("rechaza cadenas aunque parezcan números", () => {
    expect(isMoneyAmount("5" as unknown as number)).toBe(false);
    expect(isMoneyAmount("5.00" as unknown as number)).toBe(false);
  });
  it("rechaza null y undefined", () => {
    expect(isMoneyAmount(null as unknown as number)).toBe(false);
    expect(isMoneyAmount(undefined as unknown as number)).toBe(false);
  });
  it("propiedad: todo importe de 2 decimales hasta 1e8 pasa y con 3 decimales no", () => {
    const rnd = prng(101);
    for (let n = 0; n < 200; n++) {
      const c = randInt(rnd, 0, 10_000_000_000);
      const ok = Number((c / 100).toFixed(2));
      expect(isMoneyAmount(ok)).toBe(true);
      const extra = randInt(rnd, 1, 9);
      const bad = Number(((c * 10 + extra) / 1000).toFixed(3));
      expect(isMoneyAmount(bad)).toBe(false);
    }
  });
});

describe("isStockQty", () => {
  it.each([
    [1, true],
    [0.001, true],
    [0.333, true],
    [999999.999, true],
    [0, true],
    [-2.5, true],
    [0.0001, false],
    [1.2345, false],
    [Number.NaN, false],
    [Number.POSITIVE_INFINITY, false],
  ])("isStockQty(%s) = %s", (value, expected) => {
    expect(isStockQty(value)).toBe(expected);
  });
  it("rechaza cadenas", () => {
    expect(isStockQty("1" as unknown as number)).toBe(false);
  });
  it("propiedad: toda cantidad de 3 decimales hasta 1e6 pasa", () => {
    const rnd = prng(202);
    for (let n = 0; n < 200; n++) {
      const v = Number((randInt(rnd, 0, 1_000_000_000) / 1000).toFixed(3));
      expect(isStockQty(v)).toBe(true);
    }
  });
});

describe("esquemas zod de cantidades e importes", () => {
  it.each([
    [0.001, true],
    [0, false],
    [-1, false],
    [1.0001, false],
    [10001, false],
    [10000, true],
  ])("stockQty(10000) con %s → válido %s", (value, ok) => {
    expect(stockQty(10000).safeParse(value).success).toBe(ok);
  });
  it.each([
    [0.01, false, true],
    [0, false, false],
    [0, true, true],
    [-0.01, true, false],
    [0.015, true, false],
    [100000000.01, false, false],
  ])("moneyAmount: %s (allowZero=%s) → válido %s", (value, allowZero, ok) => {
    expect(moneyAmount(100000000, allowZero).safeParse(value).success).toBe(ok);
  });
  it("moneyAmount rechaza NaN e Infinity", () => {
    expect(moneyAmount().safeParse(Number.NaN).success).toBe(false);
    expect(moneyAmount().safeParse(Number.POSITIVE_INFINITY).success).toBe(
      false,
    );
  });
  it("moneyAmount rechaza la cadena '10'", () => {
    expect(moneyAmount().safeParse("10").success).toBe(false);
  });
  it.each([
    [0, true],
    [0.5, true],
    [-0.001, false],
    [2.0005, false],
  ])("countedQty acepta el cero: %s → %s", (value, ok) => {
    expect(countedQty().safeParse(value).success).toBe(ok);
  });
  it.each([
    [-3, true],
    [0.001, true],
    [0, false],
    [0.0005, false],
    [100001, false],
    [-100000, true],
  ])("signedStockQty: %s → %s", (value, ok) => {
    expect(signedStockQty().safeParse(value).success).toBe(ok);
  });
});

describe("derivedStockQty: cantidad exacta sin redondear", () => {
  it.each([
    [[0.333, 3], 0.999],
    [[2, 0.5], 1],
    [[0.001, 1], 0.001],
    [[1.5, 1.5], 2.25],
  ])("producto de %j = %s", (factors, expected) => {
    expect(derivedStockQty(...factors)).toBe(expected);
  });
  it.each([[[0.3333, 3]], [[0.0005, 1]], [[0.333, 0.5]], [[0, 5]], [[-1, 2]]])(
    "devuelve null si no cabe en el stock: %j",
    (factors) => {
      expect(derivedStockQty(...factors)).toBeNull();
    },
  );
  it("sin factores devuelve 1", () => {
    expect(derivedStockQty()).toBe(1);
  });
});

// ─────────────────────────────────────────────────────────── splitCents
describe("splitCents: reparto al centavo", () => {
  it("reparte en partes iguales con el resto en la última", () => {
    expect(splitCents(10, [1, 1, 1]).map(str)).toEqual([
      "3.33",
      "3.33",
      "3.34",
    ]);
  });
  it("respeta los pesos", () => {
    expect(splitCents(100, [1, 3]).map(str)).toEqual(["25", "75"]);
  });
  it("pesos en cero reparten en partes iguales", () => {
    expect(splitCents(10, [0, 0]).map(str)).toEqual(["5", "5"]);
  });
  it("pesos en cero y tres partes: resto en la última", () => {
    expect(splitCents(1, [0, 0, 0]).map(str)).toEqual(["0.33", "0.33", "0.34"]);
  });
  it("sin pesos devuelve una lista vacía", () => {
    expect(splitCents(10, [])).toEqual([]);
  });
  it("un solo peso recibe el total exacto", () => {
    expect(splitCents(7.77, [3]).map(str)).toEqual(["7.77"]);
  });
  it("un peso cero entre otros recibe 0", () => {
    expect(splitCents(9, [0, 1, 2]).map(str)).toEqual(["0", "3", "6"]);
  });
  it("total cero da partes cero", () => {
    expect(splitCents(0, [1, 2, 3]).map((x) => x.toNumber())).toEqual([
      0, 0, 0,
    ]);
  });
  it("total negativo (reverso) suma igual", () => {
    const s = splitCents(-10, [1, 1, 1]);
    expect(s.map(str)).toEqual(["-3.33", "-3.33", "-3.34"]);
  });
  it("acepta Decimal como total y pesos", () => {
    const s = splitCents(d("0.03"), [d(1), d(1), d(1)]);
    expect(s.map(str)).toEqual(["0.01", "0.01", "0.01"]);
  });
  it("propiedad: con 200 totales al azar la suma es el total exacto", () => {
    const rnd = prng(303);
    for (let n = 0; n < 200; n++) {
      const total = cents(rnd, 5_000_000);
      const parts = randInt(rnd, 1, 8);
      const weights = Array.from({ length: parts }, () =>
        rnd() < 0.1 ? 0 : cents(rnd, 100_000),
      );
      const shares = splitCents(total, weights);
      expect(shares).toHaveLength(parts);
      const sum = shares.reduce((s, x) => s.plus(x), d(0));
      expect(sum.eq(total)).toBe(true);
      for (const x of shares) expect(x.decimalPlaces()).toBeLessThanOrEqual(2);
    }
  });
  // HALLAZGO (corregido): splitCents redondeaba cada parte salvo la última a
  // centavos y dejaba en la última «lo que falta». Con muchas partes iguales y
  // un total pequeño, los redondeos hacia arriba se pasaban del total y la
  // última parte quedaba NEGATIVA: 0.04 entre 6 daba
  // [0.01, 0.01, 0.01, 0.01, 0.01, -0.01]. Ahora, sólo en ese caso, se
  // reparte por el mayor resto (packages/shared/src/index.ts).
  it("ninguna parte es negativa con total y pesos no negativos", () => {
    const shares = splitCents(0.04, [1, 1, 1, 1, 1, 1]);
    expect(shares.reduce((s, x) => s.plus(x), d(0)).toNumber()).toBe(0.04);
    for (const x of shares) expect(x.gte(0)).toBe(true);
    expect(shares.map(str)).toEqual(["0", "0", "0.01", "0.01", "0.01", "0.01"]);
  });
  it("con total negativo y desborde, todas las partes quedan entre el total y 0", () => {
    const shares = splitCents(-0.04, [1, 1, 1, 1, 1, 1]);
    expect(shares.reduce((s, x) => s.plus(x), d(0)).toNumber()).toBe(-0.04);
    for (const x of shares) expect(x.lte(0) && x.gte(-0.04)).toBe(true);
  });
  it("propiedad: con totales pequeños y muchas partes ninguna sale de [0, total]", () => {
    const rnd = prng(404);
    for (let n = 0; n < 300; n++) {
      const total = randInt(rnd, 0, 30) / 100;
      const parts = randInt(rnd, 1, 12);
      const weights = Array.from({ length: parts }, () =>
        rnd() < 0.2 ? 0 : randInt(rnd, 1, 5),
      );
      const shares = splitCents(total, weights);
      expect(shares.reduce((s, x) => s.plus(x), d(0)).eq(total)).toBe(true);
      for (const x of shares) {
        expect(x.gte(0) && x.lte(total)).toBe(true);
        expect(x.decimalPlaces()).toBeLessThanOrEqual(2);
      }
    }
  });
});

// ──────────────────────────────────────────────────────────── lineTotals
describe("lineTotals: importes de una línea", () => {
  it("ITBIS incluido 18 %: 118 → neto 100 e ITBIS 18", () => {
    expect(lineTotals(1, 118)).toEqual({
      subtotal: 118,
      discount: 0,
      tax: 18,
      net: 100,
      total: 118,
    });
  });
  it("ITBIS no incluido: 100 + 18 = 118", () => {
    expect(lineTotals(1, 100, 0, 18, false)).toEqual({
      subtotal: 100,
      discount: 0,
      tax: 18,
      net: 100,
      total: 118,
    });
  });
  it("descuento 10 % con redondeo: 3 × 33.33", () => {
    expect(lineTotals(3, 33.33, 10)).toEqual({
      subtotal: 99.99,
      discount: 10,
      tax: 13.73,
      net: 76.26,
      total: 89.99,
    });
  });
  it("descuento por monto con ITBIS incluido", () => {
    expect(lineTotals(2, 50, 0, 18, true, 10)).toEqual({
      subtotal: 100,
      discount: 10,
      tax: 13.73,
      net: 76.27,
      total: 90,
    });
  });
  it("ITBIS no incluido, 16 % y 5 % de descuento", () => {
    expect(lineTotals(2, 59.99, 5, 16, false)).toEqual({
      subtotal: 119.98,
      discount: 6,
      tax: 18.24,
      net: 113.98,
      total: 132.22,
    });
  });
  it("tasa 0 %: sin ITBIS", () => {
    expect(lineTotals(4, 25, 0, 0)).toEqual({
      subtotal: 100,
      discount: 0,
      tax: 0,
      net: 100,
      total: 100,
    });
  });
  it("descuento mayor que 100 % se limita a 100 % (total 0, nunca negativo)", () => {
    expect(lineTotals(1, 100, 150)).toEqual({
      subtotal: 100,
      discount: 100,
      tax: 0,
      net: 0,
      total: 0,
    });
  });
  it("entre porcentaje y monto gana el descuento mayor", () => {
    expect(lineTotals(1, 100, 20, 0, true, 5).discount).toBe(20);
    expect(lineTotals(1, 100, 5, 0, true, 20).discount).toBe(20);
  });
  it("descuento por monto igual al bruto deja la línea en 0", () => {
    expect(lineTotals(1, 50, 0, 18, true, 50).total).toBe(0);
  });
  it("descuento por monto mayor al bruto lanza error", () => {
    expect(() => lineTotals(1, 50, 0, 18, true, 50.01)).toThrow(
      "El descuento por monto supera el importe de la línea.",
    );
  });
  it("descuento por monto negativo lanza error", () => {
    expect(() => lineTotals(1, 50, 0, 18, true, -1)).toThrow();
  });
  it("porcentaje negativo no aumenta el precio", () => {
    expect(lineTotals(1, 100, -10, 0).total).toBe(100);
  });
  it("cantidad fraccionaria 0.333 × 3: subtotal 1.00", () => {
    expect(lineTotals(0.333, 3)).toEqual({
      subtotal: 1,
      discount: 0,
      tax: 0.15,
      net: 0.85,
      total: 1,
    });
  });
  it("importe mínimo de un centavo", () => {
    expect(lineTotals(1, 0.01)).toEqual({
      subtotal: 0.01,
      discount: 0,
      tax: 0,
      net: 0.01,
      total: 0.01,
    });
  });
  it("propiedad: 200 líneas al azar cuadran al centavo", () => {
    const rnd = prng(404);
    for (let n = 0; n < 200; n++) {
      const qty = randInt(rnd, 1, 50_000) / 1000;
      const price = cents(rnd, 2_000_000);
      const pct = rnd() < 0.5 ? 0 : randInt(rnd, 0, 10000) / 100;
      const rate = [0, 16, 18][randInt(rnd, 0, 2)];
      const included = rnd() < 0.5;
      const t = lineTotals(qty, price, pct, rate, included);
      const c = (x: number) => Math.round(x * 100);
      expect(c(t.subtotal) - c(t.discount)).toBe(c(included ? t.total : t.net));
      expect(c(t.net) + c(t.tax)).toBe(c(t.total));
      expect(t.total).toBeGreaterThanOrEqual(0);
      expect(t.discount).toBeGreaterThanOrEqual(0);
      for (const v of Object.values(t)) expect(isMoneyAmount(v)).toBe(true);
    }
  });
  it("propiedad: la suma de las líneas es el total de la factura", () => {
    const rnd = prng(405);
    for (let n = 0; n < 50; n++) {
      const lines = Array.from({ length: randInt(rnd, 1, 10) }, () =>
        lineTotals(
          randInt(rnd, 1, 20),
          cents(rnd, 500_000),
          randInt(rnd, 0, 30),
        ),
      );
      const total = lines.reduce((s, l) => s.plus(l.total), d(0));
      const net = lines.reduce((s, l) => s.plus(l.net), d(0));
      const tax = lines.reduce((s, l) => s.plus(l.tax), d(0));
      expect(net.plus(tax).eq(total)).toBe(true);
    }
  });
});

// ─────────────────────────────────────────────────────────── paymentTotals
describe("paymentTotals", () => {
  it("pago exacto en efectivo", () => {
    expect(paymentTotals(100, [{ method: "cash", amount: 100 }])).toEqual({
      paid: 100,
      pending: 0,
      change: 0,
    });
  });
  it("efectivo de más da cambio", () => {
    expect(paymentTotals(89.99, [{ method: "cash", amount: 100 }])).toEqual({
      paid: 100,
      pending: 0,
      change: 10.01,
    });
  });
  it("pago parcial deja pendiente", () => {
    expect(paymentTotals(100, [{ method: "card", amount: 40.5 }])).toEqual({
      paid: 40.5,
      pending: 59.5,
      change: 0,
    });
  });
  it("tarjeta más efectivo con cambio sólo del efectivo", () => {
    expect(
      paymentTotals(150, [
        { method: "card", amount: 100 },
        { method: "cash", amount: 60 },
      ]),
    ).toEqual({ paid: 160, pending: 0, change: 10 });
  });
  it("tarjeta por el total exacto está permitida", () => {
    expect(paymentTotals(100, [{ method: "card", amount: 100 }]).change).toBe(
      0,
    );
  });
  it.each(["card", "transfer", "credit_note", "credit", "cod"])(
    "%s por encima del total lanza error (no genera cambio)",
    (method) => {
      expect(() => paymentTotals(100, [{ method, amount: 100.01 }])).toThrow(
        "Los pagos distintos de efectivo no pueden generar cambio.",
      );
    },
  );
  it("varios no efectivo que juntos superan el total lanzan error", () => {
    expect(() =>
      paymentTotals(100, [
        { method: "card", amount: 60 },
        { method: "transfer", amount: 41 },
      ]),
    ).toThrow();
  });
  it("un pago con 3 decimales lanza error", () => {
    expect(() =>
      paymentTotals(100, [{ method: "cash", amount: 10.005 }]),
    ).toThrow("El monto del pago debe tener como máximo 2 decimales.");
  });
  it("un pago NaN lanza error", () => {
    expect(() =>
      paymentTotals(100, [{ method: "cash", amount: Number.NaN }]),
    ).toThrow();
  });
  it("sin pagos todo queda pendiente", () => {
    expect(paymentTotals(55.55, [])).toEqual({
      paid: 0,
      pending: 55.55,
      change: 0,
    });
  });
  it("0.1 + 0.2 en dos pagos suman 0.30 exactos", () => {
    expect(
      paymentTotals(0.3, [
        { method: "cash", amount: 0.1 },
        { method: "cash", amount: 0.2 },
      ]),
    ).toEqual({ paid: 0.3, pending: 0, change: 0 });
  });
  it("propiedad: pagado + pendiente − cambio = total", () => {
    const rnd = prng(505);
    for (let n = 0; n < 200; n++) {
      const total = cents(rnd, 1_000_000);
      const payments = Array.from({ length: randInt(rnd, 0, 4) }, () => ({
        method: "cash",
        amount: cents(rnd, 400_000),
      }));
      const t = paymentTotals(total, payments);
      expect(
        Math.round(t.paid * 100) +
          Math.round(t.pending * 100) -
          Math.round(t.change * 100),
      ).toBe(Math.round(total * 100));
      expect(t.pending === 0 || t.change === 0).toBe(true);
    }
  });
});

// ───────────────────────────────────────────── devoluciones y costos
describe("returnShares: reparto de una devolución entre lotes", () => {
  const lots = [
    { variantId: "a", qty: 2, lot: 1 },
    { variantId: "a", qty: 1, lot: 2 },
  ];
  it("devolver 1 de 3 toma del primer lote", () => {
    expect(returnShares(lots, 3, 0, 1)).toEqual([
      { allocation: lots[0], qty: 1 },
    ]);
  });
  it("devolver 2 más (ya devuelto 1) completa el primer lote y toma el segundo", () => {
    expect(returnShares(lots, 3, 1, 2)).toEqual([
      { allocation: lots[0], qty: 1 },
      { allocation: lots[1], qty: 1 },
    ]);
  });
  it("devolver todo de una vez devuelve cada lote completo", () => {
    expect(returnShares(lots, 3, 0, 3).map((s) => s.qty)).toEqual([2, 1]);
  });
  it("devolver 0 no devuelve nada", () => {
    expect(returnShares(lots, 3, 0, 0)).toEqual([]);
  });
  it("pedir más de lo vendido nunca supera lo tomado de cada lote", () => {
    const out = returnShares(lots, 3, 2, 5);
    expect(out).toEqual([{ allocation: lots[1], qty: 1 }]);
  });
  it("combo: cada componente devuelve su proporción", () => {
    const kit = [
      { variantId: "proteina", qty: 2 },
      { variantId: "shaker", qty: 4 },
    ];
    // Línea de 2 combos: devolver 1 → 1 proteína y 2 shakers.
    expect(
      returnShares(kit, 2, 0, 1).map((s) => [s.allocation.variantId, s.qty]),
    ).toEqual([
      ["proteina", 1],
      ["shaker", 2],
    ]);
  });
  it("proporción fraccionaria se redondea a milésimas", () => {
    const one = [{ variantId: "x", qty: 1 }];
    expect(returnShares(one, 3, 0, 1)).toEqual([
      { allocation: one[0], qty: 0.333 },
    ]);
  });
  it("tres devoluciones de un tercio suman exactamente lo tomado", () => {
    const one = [{ variantId: "x", qty: 1 }];
    const total = [0, 1, 2]
      .flatMap((before) => returnShares(one, 3, before, 1))
      .reduce((s, x) => s.plus(x.qty), d(0));
    expect(total.toNumber()).toBe(1);
  });
  it("propiedad: devoluciones parciales al azar suman lo tomado por lote", () => {
    const rnd = prng(606);
    for (let n = 0; n < 100; n++) {
      const lineQty = randInt(rnd, 1, 12);
      const allocations = [] as { variantId: string; qty: number; i: number }[];
      for (const v of ["a", "b"]) {
        let left = lineQty * randInt(rnd, 1, 3);
        let i = 0;
        while (left > 0) {
          const take = Math.min(left, randInt(rnd, 1, 4));
          allocations.push({ variantId: v, qty: take, i: i++ });
          left -= take;
        }
      }
      const got = new Map<object, ReturnType<typeof d>>();
      let before = 0;
      while (before < lineQty) {
        const step = Math.min(lineQty - before, randInt(rnd, 1, 3));
        for (const s of returnShares(allocations, lineQty, before, step)) {
          expect(s.qty).toBeGreaterThan(0);
          got.set(s.allocation, (got.get(s.allocation) ?? d(0)).plus(s.qty));
        }
        before += step;
      }
      for (const a of allocations)
        expect((got.get(a) ?? d(0)).toNumber()).toBe(a.qty);
    }
  });
});

describe("returnedAt: importe acumulado devuelto", () => {
  it.each([
    [10, 3, 1, 3.33],
    [10, 3, 2, 6.67],
    [10, 3, 3, 10],
    [99.99, 1, 1, 99.99],
    [0, 5, 2, 0],
  ])("returnedAt(%s, %s, %s) = %s", (value, qty, returned, expected) => {
    expect(returnedAt(value, qty, returned).toNumber()).toBe(expected);
  });
  it("propiedad: devoluciones parciales suman el importe de la línea", () => {
    const rnd = prng(707);
    for (let n = 0; n < 200; n++) {
      const value = cents(rnd, 1_000_000);
      const qty = randInt(rnd, 1, 30);
      let before = 0;
      let sum = d(0);
      while (before < qty) {
        const after = Math.min(qty, before + randInt(rnd, 1, 5));
        sum = sum.plus(
          returnedAt(value, qty, after).minus(returnedAt(value, qty, before)),
        );
        before = after;
      }
      expect(sum.toNumber()).toBe(money(value));
    }
  });
});

describe("allocationCost: costo exacto de una línea", () => {
  it("sin asignaciones: unitCost × qty", () => {
    expect(allocationCost({ qty: 3, unitCost: 10.5 }).toNumber()).toBe(31.5);
  });
  it("asignaciones no son lista: unitCost × qty", () => {
    expect(
      allocationCost({ qty: 2, unitCost: 5, stockAllocations: "x" }).toNumber(),
    ).toBe(10);
  });
  it("lotes de la misma variante: suma de qty × costo del lote", () => {
    expect(
      allocationCost({
        qty: 3,
        unitCost: 3.33,
        variantId: "v",
        stockAllocations: [
          { variantId: "v", qty: 1, unitCost: 4 },
          { variantId: "v", qty: 2, unitCost: 3 },
        ],
      }).toNumber(),
    ).toBe(10);
  });
  it("una asignación sin costo numérico usa unitCost × qty", () => {
    expect(
      allocationCost({
        qty: 2,
        unitCost: 7,
        variantId: "v",
        stockAllocations: [{ variantId: "v", qty: 2, unitCost: "7.5" }],
      }).toNumber(),
    ).toBe(14);
  });
  const kit = [
    { variantId: "c1", qty: 0.5, unitCost: 3.333 },
    { variantId: "c2", qty: 0.5, unitCost: 1.111 },
  ];
  it("combo vendido en fracción sin 'exact': costo registrado", () => {
    expect(
      allocationCost({
        qty: 0.5,
        unitCost: 4.44,
        variantId: "kit",
        stockAllocations: kit,
      }).toNumber(),
    ).toBe(2.22);
  });
  it("combo vendido en fracción con 'exact': suma de componentes", () => {
    expect(
      allocationCost({
        qty: 0.5,
        unitCost: 4.44,
        variantId: "kit",
        stockAllocations: kit.map((a) => ({ ...a, exact: true })),
      }).toNumber(),
    ).toBe(2.222);
  });
  it("combo vendido entero sin 'exact': suma de componentes", () => {
    expect(
      allocationCost({
        qty: 1,
        unitCost: 4.44,
        variantId: "kit",
        stockAllocations: [
          { variantId: "c1", qty: 1, unitCost: 3.333 },
          { variantId: "c2", qty: 1, unitCost: 1.111 },
        ],
      }).toNumber(),
    ).toBe(4.444);
  });
  it("sin variantId en la línea no se trata como combo", () => {
    expect(
      allocationCost({
        qty: 0.5,
        unitCost: 9,
        stockAllocations: kit,
      }).toNumber(),
    ).toBe(2.222);
  });
});

describe("bookedLineCosts", () => {
  it("si el redondeo por línea suma costTotal, usa ese redondeo", () => {
    const m = bookedLineCosts({
      costTotal: 10.02,
      items: [
        { id: "b", qty: 1, unitCost: 3.335 },
        { id: "a", qty: 1, unitCost: 6.675 },
      ],
    });
    expect(m.get("a")!.toNumber()).toBe(6.68);
    expect(m.get("b")!.toNumber()).toBe(3.34);
  });
  it("si no suma (venta antigua), reparte costTotal y la última por id lleva el resto", () => {
    const m = bookedLineCosts({
      costTotal: 10.01,
      items: [
        { id: "b", qty: 1, unitCost: 3.335 },
        { id: "a", qty: 1, unitCost: 6.675 },
      ],
    });
    expect([...m.keys()]).toEqual(["a", "b"]);
    expect(m.get("a")!.toNumber()).toBe(6.68);
    expect(m.get("b")!.toNumber()).toBe(3.33);
  });
  it("el reparto siempre suma costTotal", () => {
    const m = bookedLineCosts({
      costTotal: 10,
      items: [
        { id: "b", qty: 1, unitCost: 3.335 },
        { id: "a", qty: 1, unitCost: 6.675 },
      ],
    });
    expect([...m.values()].reduce((s, v) => s.plus(v), d(0)).toNumber()).toBe(
      10,
    );
  });
  it("venta sin líneas devuelve un mapa vacío", () => {
    expect(bookedLineCosts({ costTotal: 0, items: [] }).size).toBe(0);
  });
});

describe("replayReturns", () => {
  const sale = {
    costTotal: 10,
    items: [
      {
        id: "L1",
        qty: 3,
        unitCost: 3.33,
        variantId: "v",
        stockAllocations: [
          { variantId: "v", qty: 1, unitCost: 4 },
          { variantId: "v", qty: 2, unitCost: 3 },
        ],
      },
    ],
  };
  const three = [
    {
      id: "R2",
      createdAt: "2026-12-02T10:00:00Z",
      costTotal: 3.34,
      items: [{ saleItemId: "L1", qty: 1, restock: true }],
    },
    {
      id: "R1",
      createdAt: "2026-12-01T10:00:00Z",
      costTotal: 3.33,
      items: [{ saleItemId: "L1", qty: 1, restock: true }],
    },
    {
      id: "R3",
      createdAt: "2026-12-03T10:00:00Z",
      costTotal: 0,
      items: [{ saleItemId: "L1", qty: 1, restock: false }],
    },
  ];
  it("ordena por fecha y lleva lo devuelto antes de cada parte", () => {
    const r = replayReturns(sale, three);
    expect(
      [...r.parts].map(([k, p]) => [k, p.before.toNumber(), p.cost.toNumber()]),
    ).toEqual([
      ["R1#0", 0, 3.33],
      ["R2#0", 1, 3.34],
      ["R3#0", 2, 0],
    ]);
  });
  it("resume por línea devuelto, repuesto y merma, que suman el costo", () => {
    const line = replayReturns(sale, three).lines.get("L1")!;
    expect(line.returned.toNumber()).toBe(3);
    expect(line.restocked.toNumber()).toBe(6.67);
    expect(line.waste.toNumber()).toBe(3.33);
    expect(line.restocked.plus(line.waste).toNumber()).toBe(10);
  });
  it("usa el costo guardado en la parte (ronda 8)", () => {
    const r = replayReturns(sale, [
      {
        id: "R1",
        costTotal: 3.5,
        items: [{ saleItemId: "L1", qty: 1, restock: true, cost: 3.5 }],
      },
    ]);
    expect(r.parts.get("R1#0")!.cost.toNumber()).toBe(3.5);
  });
  it("si la estimación no suma costTotal, reparte costTotal (rondas 3 a 6)", () => {
    const r = replayReturns(sale, [
      {
        id: "R1",
        costTotal: 3.3,
        items: [{ saleItemId: "L1", qty: 1, restock: true }],
      },
    ]);
    expect(r.parts.get("R1#0")!.cost.toNumber()).toBe(3.3);
    expect(r.lines.get("L1")!.restocked.toNumber()).toBe(3.3);
  });
  it("reparte entre dos partes sin costo en proporción al costo contabilizado", () => {
    const two = {
      costTotal: 30,
      items: [
        { id: "A", qty: 1, unitCost: 10 },
        { id: "B", qty: 1, unitCost: 20 },
      ],
    };
    const r = replayReturns(two, [
      {
        id: "R",
        costTotal: 15,
        items: [
          { saleItemId: "A", qty: 1, restock: true },
          { saleItemId: "B", qty: 1, restock: true },
        ],
      },
    ]);
    expect(r.parts.get("R#0")!.cost.toNumber()).toBe(5);
    expect(r.parts.get("R#1")!.cost.toNumber()).toBe(10);
  });
  it("ignora partes de líneas desconocidas o con cantidad no positiva", () => {
    const r = replayReturns(sale, [
      {
        id: "R",
        costTotal: 0,
        items: [
          { saleItemId: "OTRA", qty: 1, restock: true },
          { saleItemId: "L1", qty: 0, restock: true },
          { saleItemId: "L1", qty: -1, restock: true },
        ],
      },
    ]);
    expect(r.parts.size).toBe(0);
    expect(r.lines.size).toBe(0);
  });
  it("items que no son lista no rompen el recorrido", () => {
    const r = replayReturns(sale, [{ id: "R", costTotal: 0, items: null }]);
    expect(r.parts.size).toBe(0);
  });
  it("con la misma fecha ordena por número", () => {
    const r = replayReturns(sale, [
      {
        id: "X",
        number: "D-2",
        createdAt: "2026-12-01T10:00:00Z",
        costTotal: 3.34,
        items: [{ saleItemId: "L1", qty: 1, restock: true }],
      },
      {
        id: "Y",
        number: "D-1",
        createdAt: "2026-12-01T10:00:00Z",
        costTotal: 3.33,
        items: [{ saleItemId: "L1", qty: 1, restock: true }],
      },
    ]);
    expect(r.parts.get("Y#0")!.before.toNumber()).toBe(0);
    expect(r.parts.get("X#0")!.before.toNumber()).toBe(1);
  });
  it("una merma no cuenta como costo repuesto", () => {
    const r = replayReturns(sale, [
      {
        id: "R",
        costTotal: 0,
        items: [{ saleItemId: "L1", qty: 3, restock: false }],
      },
    ]);
    expect(r.lines.get("L1")!.restocked.toNumber()).toBe(0);
    expect(r.lines.get("L1")!.waste.toNumber()).toBe(10);
  });
});

// ──────────────────────────────────────────────── costos de compra
describe("weightedCost: costo promedio ponderado", () => {
  it.each([
    [10, 100, 10, 200, 150],
    [0, 0, 5, 80, 80],
    [3, 10, 0, 99, 10],
    [0, 0, 0, 0, 0],
    [1, 10, 2, 10.01, 10.01],
    [2, 10, 1, 10.01, 10],
    [3, 1, 3, 2.005, 1.5],
  ])(
    "stock %s a %s + %s a %s → %s",
    (stock, cost, received, receivedCost, expected) => {
      expect(weightedCost(stock, cost, received, receivedCost)).toBe(expected);
    },
  );
  it("el resultado siempre queda entre los dos costos", () => {
    const rnd = prng(808);
    for (let n = 0; n < 100; n++) {
      const a = cents(rnd, 100_000),
        b = cents(rnd, 100_000);
      const w = weightedCost(randInt(rnd, 1, 500), a, randInt(rnd, 1, 500), b);
      expect(w).toBeGreaterThanOrEqual(Math.min(a, b));
      expect(w).toBeLessThanOrEqual(Math.max(a, b));
    }
  });
});

describe("landedCosts: gastos de importación al costo", () => {
  it("por valor", () => {
    expect(
      landedCosts(
        [
          { qty: 2, cost: 10 },
          { qty: 1, cost: 30 },
        ],
        50,
      ),
    ).toEqual([20, 60]);
  });
  it("por unidades", () => {
    expect(
      landedCosts(
        [
          { qty: 2, cost: 10 },
          { qty: 1, cost: 30 },
        ],
        30,
        "units",
      ),
    ).toEqual([20, 40]);
  });
  it("redondea cada costo unitario a centavos", () => {
    expect(
      landedCosts(
        [
          { qty: 3, cost: 10 },
          { qty: 7, cost: 20 },
        ],
        10,
      ),
    ).toEqual([10.59, 21.18]);
  });
  it("sin gasto adicional el costo no cambia", () => {
    expect(landedCosts([{ qty: 5, cost: 12.34 }], 0)).toEqual([12.34]);
  });
  it("valores en cero lanzan error", () => {
    expect(() => landedCosts([{ qty: 1, cost: 0 }], 10)).toThrow(
      "La recepción debe tener cantidades y valores positivos.",
    );
  });
  it("lista vacía lanza error", () => {
    expect(() => landedCosts([], 10)).toThrow();
  });
  it("por unidades con costo cero sí reparte", () => {
    expect(landedCosts([{ qty: 4, cost: 0 }], 10, "units")).toEqual([2.5]);
  });
  it("propiedad: el gasto repartido ≈ adicional (error ≤ medio centavo por unidad)", () => {
    const rnd = prng(909);
    for (let n = 0; n < 100; n++) {
      const items = Array.from({ length: randInt(rnd, 1, 6) }, () => ({
        qty: randInt(rnd, 1, 50),
        cost: cents(rnd, 50_000) + 0.01,
      }));
      const extra = cents(rnd, 200_000);
      const landed = landedCosts(items, extra);
      const spread = items.reduce(
        (s, it, i) => s.plus(d(landed[i]).minus(it.cost).times(it.qty)),
        d(0),
      );
      const units = items.reduce((s, it) => s + it.qty, 0);
      expect(spread.minus(extra).abs().toNumber()).toBeLessThanOrEqual(
        units * 0.005 + 1e-9,
      );
    }
  });
});

// ─────────────────────────────────────────────── márgenes y utilidad
describe("margin y markup", () => {
  it.each([
    [100, 60, 40],
    [3, 1, 66.67],
    [100, 100, 0],
    [100, 120, -20],
    [0, 10, 0],
    [-5, 1, 0],
    [118, 70, 40.68],
    ["99.99", "33.33", 66.67],
  ])("margin(%s, %s) = %s", (price, cost, expected) => {
    expect(margin(price, cost)).toBe(expected);
  });
  it.each([
    [100, 60, 66.67],
    [100, 0, 0],
    [50, -1, 0],
    [120, 100, 20],
  ])("markup(%s, %s) = %s", (price, cost, expected) => {
    expect(markup(price, cost)).toBe(expected);
  });
});

describe("grossProfit y netProfit", () => {
  it.each([
    [100, 60, 40],
    [10.005, 0, 10.01],
    [50, 75.5, -25.5],
  ])("grossProfit(%s, %s) = %s", (net, cost, expected) => {
    expect(grossProfit(net, cost)).toBe(expected);
  });
  it.each([
    [1000, 600, 150, 0, 250],
    [1000, 600, 150, 25.5, 224.5],
    [100, 80, 50, 0, -30],
    [0.1, 0.05, 0.02, 0.01, 0.02],
  ])("netProfit(%s, %s, %s, %s) = %s", (net, cost, exp, fees, expected) => {
    expect(netProfit(net, cost, exp, fees)).toBe(expected);
  });
  it("propiedad: netProfit = utilidad bruta − gastos − comisiones", () => {
    const rnd = prng(1001);
    for (let n = 0; n < 200; n++) {
      const net = cents(rnd, 10_000_000),
        cost = cents(rnd, 10_000_000),
        exp = cents(rnd, 1_000_000),
        fees = cents(rnd, 100_000);
      expect(netProfit(net, cost, exp, fees)).toBe(
        money(d(grossProfit(net, cost)).minus(exp).minus(fees)),
      );
      expect(netProfit(net, cost, exp)).toBe(
        money(d(grossProfit(net, cost)).minus(exp)),
      );
    }
  });
});

describe("indicadores de inventario y ventas", () => {
  it.each([
    [1000, 25, 4000],
    [1000, 0, null],
    [1000, -5, null],
    [999.99, 33.33, 3000.27],
  ])("breakEven(%s, %s) = %s", (fixed, m, expected) => {
    expect(breakEven(fixed, m)).toBe(expected);
  });
  it.each([
    [1000, 250, 4],
    [1000, 0, 0],
    [10, 3, 3.33],
  ])("turnover(%s, %s) = %s", (a, b, expected) => {
    expect(turnover(a, b)).toBe(expected);
  });
  it.each([
    [30, 2, 15],
    [30, 0, null],
    [10, 3, 3.33],
  ])("inventoryDays(%s, %s) = %s", (a, b, expected) => {
    expect(inventoryDays(a, b)).toBe(expected);
  });
  it.each([
    [2.5, 7, 3, 20.5],
    [0.3333, 3, 0, 1],
    [0, 10, 5, 5],
  ])("reorderPoint(%s, %s, %s) = %s", (a, b, c, expected) => {
    expect(reorderPoint(a, b, c)).toBe(expected);
  });
  it.each([
    [1000, 3, 333.33],
    [1000, 0, 0],
    [0, 5, 0],
  ])("averageTicket(%s, %s) = %s", (a, b, expected) => {
    expect(averageTicket(a, b)).toBe(expected);
  });
  it.each([
    [100, 60, 15, 29],
    [100, 60, 30, 14],
    [100, 90, 15, 0],
    [100, 0, 15, 50],
    [0, 10, 15, 0],
  ])("safeDiscount(%s, %s, %s) = %s", (price, cost, minM, expected) => {
    expect(safeDiscount(price, cost, minM)).toBe(expected);
  });
  it("safeDiscount deja el margen en al menos el mínimo", () => {
    const rnd = prng(1101);
    for (let n = 0; n < 100; n++) {
      const price = cents(rnd, 1_000_000) + 1;
      const cost = cents(rnd, Math.round(price * 100));
      const pct = safeDiscount(price, cost);
      if (pct > 0)
        expect(
          margin(d(price).times(1 - pct / 100), cost),
        ).toBeGreaterThanOrEqual(14.99);
    }
  });
  it("abc clasifica por el ingreso acumulado anterior", () => {
    expect(
      abc([
        { revenue: 6 },
        { revenue: 70 },
        { revenue: 4 },
        { revenue: 20 },
      ]).map((x) => [x.revenue, x.class]),
    ).toEqual([
      [70, "A"],
      [20, "A"],
      [6, "B"],
      [4, "C"],
    ]);
  });
  it("abc sin ingresos clasifica todo como C", () => {
    expect(abc([{ revenue: 0 }, { revenue: 0 }]).map((x) => x.class)).toEqual([
      "C",
      "C",
    ]);
  });
  it.each([
    [90, null, 10, 100, 31],
    [300, 10, 1000, 1000, 200],
    [0, 60, 0, 0, 0],
  ])(
    "clearanceScore(%s, %s, %s, %s) = %s",
    (idle, exp, stock, cost, expected) => {
      expect(clearanceScore(idle, exp, stock, cost)).toBe(expected);
    },
  );
});

// ────────────────────────────────────────────────────────── dólares
describe("usdToDop", () => {
  it.each([
    [40, 58.5, 2340],
    [10.01, 60.355, 604.15],
    [0.01, 60.005, 0.6],
    [1, 59.995, 60],
    [0, 60, 0],
    ["2360", "60", 141600],
  ])("usdToDop(%s, %s) = %s", (usd, rate, expected) => {
    expect(usdToDop(usd, rate)).toBe(expected);
  });
});

describe("largeForeignPayment: tope del cobro en dólares", () => {
  const usd = (amountUsd: number, rate = 60) => ({
    method: "cash",
    amount: usdToDop(amountUsd, rate),
    currency: "USD",
    amountUsd,
    usdRate: rate,
  });
  it("caso FS-0000730: US$ 2,360 por una venta de RD$ 1,000", () => {
    expect(largeForeignPayment(1000, [usd(2360)])).toEqual({
      amountUsd: 2360,
      usdRate: 60,
      amount: 141600,
      total: 1000,
      change: 140600,
    });
  });
  it("US$ 40 por RD$ 2,000 no activa el tope", () => {
    expect(largeForeignPayment(2000, [usd(40)])).toBeNull();
  });
  it("vuelto exactamente de RD$ 5,000 no activa el tope", () => {
    // 6000 − 1000 = 5000: hace falta superarlo.
    expect(largeForeignPayment(1000, [usd(100)])).toBeNull();
  });
  it("vuelto de 5,000.01 con más de 3 veces el total sí lo activa", () => {
    const hit = largeForeignPayment(1000, [
      { amount: 6000.01, currency: "USD", amountUsd: 100, usdRate: 60 },
    ]);
    expect(hit?.change).toBe(5000.01);
  });
  it("exactamente 3 veces el total no activa el tope", () => {
    expect(
      largeForeignPayment(3000, [
        { amount: 9000, currency: "USD", amountUsd: 150, usdRate: 60 },
        { amount: 0.01 },
      ]),
    ).toBeNull();
  });
  it("partir los dólares en varios pagos no evita el tope", () => {
    const hit = largeForeignPayment(1000, [usd(50), usd(50), usd(50)]);
    expect(hit?.amountUsd).toBe(150);
    expect(hit?.amount).toBe(9000);
  });
  it("vuelto grande sólo en pesos no es un cobro en dólares", () => {
    expect(largeForeignPayment(1000, [{ amount: 20000 }])).toBeNull();
  });
  it("las constantes del tope son 3 y 5,000", () => {
    expect([LARGE_FOREIGN_FACTOR, LARGE_FOREIGN_MIN_CHANGE]).toEqual([3, 5000]);
  });
});

// ───────────────────────────────────────────────────── caja y cuadre
describe("countDenominations", () => {
  it("sin conteo todo en cero", () => {
    const r = countDenominations();
    expect(r.total).toBe(0);
    expect(r.lines.map((l) => l.value)).toEqual([...CASH_DENOMINATIONS]);
  });
  it("suma moneda × cantidad", () => {
    expect(countDenominations({ "100": 3, "2000": 1, "25": 2 }).total).toBe(
      2350,
    );
  });
  it("ignora denominaciones que no están en el impreso", () => {
    expect(countDenominations({ "3": 10, "1": 4 }).total).toBe(4);
  });
  it("la línea lleva el total de su denominación", () => {
    const line = countDenominations({ "500": 7 }).lines.find(
      (l) => l.value === 500,
    );
    expect(line).toEqual({ value: 500, qty: 7, total: 3500 });
  });
  it("propiedad: el total es la suma de valor × cantidad", () => {
    const rnd = prng(1201);
    for (let n = 0; n < 200; n++) {
      const counts: Record<string, number> = {};
      let expected = 0;
      for (const v of CASH_DENOMINATIONS)
        if (rnd() < 0.6) {
          counts[String(v)] = randInt(rnd, 0, 300);
          expected += v * counts[String(v)];
        }
      expect(countDenominations(counts).total).toBe(expected);
    }
  });
});

describe("cashDifference", () => {
  it.each([
    [5000, 0, 3000, 2000, 0],
    [4990, 0, 3000, 2000, -10],
    [5000, 15.5, 3000, 2000, 15.5],
    [0, 0, 0, 0, 0],
    ["1000.005", 0, 0, 0, 1000.01],
  ])(
    "contado %s + vales %s − ventas %s − fondo %s = %s",
    (counted, vouchers, cashSales, opening, expected) => {
      expect(cashDifference({ counted, vouchers, cashSales, opening })).toBe(
        expected,
      );
    },
  );
});

describe("deliveredSplit", () => {
  it("sin entrega devuelve nulos", () => {
    expect(deliveredSplit(100)).toEqual({ delivered: null, left: null });
    expect(deliveredSplit(100, null)).toEqual({ delivered: null, left: null });
  });
  it("entregado + dejado = contado", () => {
    expect(deliveredSplit(5000.5, 4000)).toEqual({
      delivered: 4000,
      left: 1000.5,
    });
  });
  it("entregar todo deja 0 en caja", () => {
    expect(deliveredSplit(300, 300)).toEqual({ delivered: 300, left: 0 });
  });
  it("entregar 0 deja todo", () => {
    expect(deliveredSplit(300, 0)).toEqual({ delivered: 0, left: 300 });
  });
  it("entregar más de lo contado lanza error", () => {
    expect(() => deliveredSplit(300, 300.01)).toThrow(
      "Lo entregado no puede superar el efectivo contado.",
    );
  });
  it("propiedad: entregado + dejado siempre es el contado", () => {
    const rnd = prng(1301);
    for (let n = 0; n < 200; n++) {
      const counted = cents(rnd, 10_000_000);
      const delivered = cents(rnd, Math.round(counted * 100));
      const r = deliveredSplit(counted, delivered);
      expect(d(r.delivered!).plus(r.left!).toNumber()).toBe(counted);
    }
  });
});

describe("cashCloseSchema", () => {
  const base = { countedCard: 0, countedTransfer: 0 };
  it("exige efectivo contado o denominaciones", () => {
    expect(cashCloseSchema.safeParse(base).success).toBe(false);
  });
  it("acepta denominaciones en lugar del efectivo", () => {
    expect(
      cashCloseSchema.safeParse({ ...base, denominations: { "100": 2 } })
        .success,
    ).toBe(true);
  });
  it("rechaza una denominación desconocida", () => {
    expect(
      cashCloseSchema.safeParse({ ...base, denominations: { "3": 2 } }).success,
    ).toBe(false);
  });
  it("rechaza efectivo con 3 decimales", () => {
    expect(
      cashCloseSchema.safeParse({ ...base, countedCash: 10.001 }).success,
    ).toBe(false);
  });
  it("rechaza tarjeta negativa", () => {
    expect(
      cashCloseSchema.safeParse({ ...base, countedCash: 0, countedCard: -1 })
        .success,
    ).toBe(false);
  });
});

describe("formatMoney y formatAmount", () => {
  it.each([
    [1234.5, "RD$ 1,234.50"],
    [1000, "RD$ 1,000.00"],
    [0, "RD$ 0.00"],
    ["99.9", "RD$ 99.90"],
  ])("formatMoney(%s) = %s", (v, expected) => {
    expect(formatMoney(v)).toBe(expected);
  });
  it.each([
    [-5.25, "-5.25"],
    [9825, "9,825.00"],
  ])("formatAmount(%s) = %s", (v, expected) => {
    expect(formatAmount(v)).toBe(expected);
  });
});

describe("courierCharge: envío aparte del total", () => {
  it("suma el envío al total pagado con el nombre por defecto", () => {
    expect(courierCharge({ courierFee: 150, total: 999.99 })).toEqual({
      fee: 150,
      name: "Addison",
      paid: 1149.99,
    });
  });
  it("sin envío devuelve null", () => {
    expect(courierCharge({ courierFee: 0, total: 10 })).toBeNull();
    expect(courierCharge({ total: 10 })).toBeNull();
  });
  it("recorta el nombre del mensajero", () => {
    expect(
      courierCharge({ courierFee: 100, courierName: "  Pedro " })?.name,
    ).toBe("Pedro");
  });
});

// ─────────────────────────────────────── cuentas por cobrar (PIN)
describe("receivableApprovalReason", () => {
  const allow = { allowCreditSales: true };
  it("crédito por encima de 1,000 pide PIN incluso a gerencia", () => {
    expect(
      receivableApprovalReason(
        [{ method: "credit", amount: 1000.01 }],
        {},
        true,
      ),
    ).toBe("amount");
  });
  it("crédito de exactamente 1,000 no lo pide a gerencia", () => {
    expect(
      receivableApprovalReason([{ method: "credit", amount: 1000 }], {}, true),
    ).toBeNull();
  });
  it("varios pagos a crédito se suman", () => {
    expect(
      receivableApprovalReason(
        [
          { method: "credit", amount: 600 },
          { method: "credit", amount: 500 },
        ],
        null,
        true,
      ),
    ).toBe("amount");
  });
  it("umbral configurado como texto", () => {
    expect(
      receivableApprovalReason(
        [{ method: "credit", amount: 1500 }],
        { creditApprovalThreshold: "2000" },
        true,
      ),
    ).toBeNull();
  });
  it("contraentrega de la cajera con crédito apagado: credit_disabled", () => {
    expect(
      receivableApprovalReason([{ method: "cod", amount: 1 }], {}, false),
    ).toBe("credit_disabled");
  });
  it("contraentrega de gerencia con crédito apagado: sin PIN", () => {
    expect(
      receivableApprovalReason([{ method: "cod", amount: 5000 }], {}, true),
    ).toBeNull();
  });
  it("contraentrega pequeña de la cajera con crédito habilitado: sin PIN", () => {
    expect(
      receivableApprovalReason([{ method: "cod", amount: 900 }], allow, false),
    ).toBeNull();
  });
  it("contraentrega sobre el umbral de la cajera: amount", () => {
    expect(
      receivableApprovalReason([{ method: "cod", amount: 1200 }], allow, false),
    ).toBe("amount");
  });
  it("deuda del cliente + esta venta sobre el umbral: client_debt", () => {
    expect(
      receivableApprovalReason(
        [{ method: "credit", amount: 500 }],
        allow,
        false,
        600,
      ),
    ).toBe("client_debt");
  });
  it("gerencia no queda sujeta a la deuda del cliente", () => {
    expect(
      receivableApprovalReason(
        [{ method: "credit", amount: 500 }],
        allow,
        true,
        600,
      ),
    ).toBeNull();
  });
  it("deuda + venta exactamente en el umbral: sin PIN", () => {
    expect(
      receivableApprovalReason(
        [{ method: "credit", amount: 400 }],
        allow,
        false,
        600,
      ),
    ).toBeNull();
  });
  it("deuda abierta sin cobro pendiente en esta venta: sin PIN", () => {
    expect(
      receivableApprovalReason(
        [{ method: "cash", amount: 500 }],
        allow,
        false,
        50000,
      ),
    ).toBeNull();
  });
  it("tope del turno superado: shift_limit", () => {
    expect(
      receivableApprovalReason(
        [{ method: "credit", amount: 500 }],
        allow,
        false,
        0,
        2600,
      ),
    ).toBe("shift_limit");
  });
  it("tope del turno exactamente alcanzado: sin PIN", () => {
    expect(
      receivableApprovalReason(
        [{ method: "credit", amount: 500 }],
        allow,
        false,
        0,
        2500,
      ),
    ).toBeNull();
  });
  it("tope del turno configurable", () => {
    expect(
      receivableApprovalReason(
        [{ method: "cod", amount: 500 }],
        { ...allow, receivableShiftLimit: 10000 },
        false,
        0,
        9000,
      ),
    ).toBeNull();
    expect(RECEIVABLE_SHIFT_LIMIT).toBe(3000);
  });
  it("crédito y contraentrega juntos cuentan para el umbral", () => {
    expect(
      receivableApprovalReason(
        [
          { method: "credit", amount: 600 },
          { method: "cod", amount: 600 },
        ],
        allow,
        false,
      ),
    ).toBe("amount");
  });
  it("venta sólo en efectivo y tarjeta nunca pide PIN", () => {
    expect(
      receivableApprovalReason(
        [
          { method: "cash", amount: 90000 },
          { method: "card", amount: 90000 },
        ],
        {},
        false,
      ),
    ).toBeNull();
  });
  it("receivableNeedsApproval coincide con la razón", () => {
    expect(
      receivableNeedsApproval([{ method: "cod", amount: 1 }], {}, false),
    ).toBe(true);
    expect(
      receivableNeedsApproval([{ method: "cash", amount: 1 }], {}, false),
    ).toBe(false);
  });
  it.each([
    [
      "amount",
      { creditApprovalThreshold: 2500 },
      "El monto a crédito supera RD$ 2,500.00.",
    ],
    [
      "client_debt",
      null,
      "La deuda pendiente del cliente más esta venta supera RD$ 1,000.00.",
    ],
    [
      "shift_limit",
      null,
      "Lo dejado por cobrar en este turno supera RD$ 3,000.00.",
    ],
    [
      "credit_disabled",
      null,
      "Las ventas a crédito están deshabilitadas en Ajustes; este cobro necesita PIN de gerente.",
    ],
  ] as const)("mensaje para %s", (reason, settings, text) => {
    expect(receivableApprovalMessage(reason, settings)).toBe(text);
  });
});

// ─────────────────────────────────────── fechas en Santo Domingo
describe("businessDate (America/Santo_Domingo, UTC−4 sin horario de verano)", () => {
  it.each([
    ["2026-12-18T03:59:59.999Z", "2026-12-17"],
    ["2026-12-18T04:00:00.000Z", "2026-12-18"],
    ["2026-12-18T23:59:59-04:00", "2026-12-18"],
    ["2026-12-19T00:00:00-04:00", "2026-12-19"],
    ["2027-01-01T03:30:00Z", "2026-12-31"],
    ["2026-07-01T03:30:00Z", "2026-06-30"],
    ["2028-02-29T12:00:00Z", "2028-02-29"],
  ])("businessDate(%s) = %s", (input, expected) => {
    expect(businessDate(new Date(input))).toBe(expected);
  });
  it("acepta cadena ISO con zona y milisegundos de época", () => {
    expect(businessDate("2026-12-18T02:00:00Z")).toBe("2026-12-17");
    expect(businessDate(Date.UTC(2026, 11, 18, 4))).toBe("2026-12-18");
  });
  it("una fecha sin hora es medianoche UTC: el día anterior en Santo Domingo", () => {
    expect(businessDate("2026-12-18")).toBe("2026-12-17");
  });
  it("propiedad: coincide con restar 4 horas a UTC", () => {
    const rnd = prng(1401);
    const base = Date.UTC(2026, 0, 1);
    for (let n = 0; n < 200; n++) {
      const t = base + Math.floor(rnd() * 3 * 365 * 86400000);
      expect(businessDate(t)).toBe(
        new Date(t - 4 * 3600000).toISOString().slice(0, 10),
      );
    }
  });
});

describe("expired, expiryDays y daysSince", () => {
  const now = new Date("2026-12-18T10:00:00-04:00");
  it("sin fecha no está vencido", () => {
    expect(expired(null, now)).toBe(false);
    expect(expired(undefined, now)).toBe(false);
  });
  it("vence al terminar su día: el mismo día no está vencido", () => {
    expect(expired("2026-12-18T00:00:00-04:00", now)).toBe(false);
    expect(
      expired(
        "2026-12-18T00:00:00-04:00",
        new Date("2026-12-18T23:59:59-04:00"),
      ),
    ).toBe(false);
  });
  it("a la medianoche siguiente ya está vencido", () => {
    expect(
      expired(
        "2026-12-18T12:00:00-04:00",
        new Date("2026-12-19T00:00:00-04:00"),
      ),
    ).toBe(true);
  });
  it("ayer está vencido", () => {
    expect(expired("2026-12-17T23:59:59-04:00", now)).toBe(true);
  });
  it("mañana no está vencido", () => {
    expect(expired(new Date("2026-12-19T00:00:00-04:00"), now)).toBe(false);
  });
  it.each([
    ["2026-12-25T12:00:00-04:00", "2026-12-18T23:59:00-04:00", 7],
    ["2026-12-18T00:00:00-04:00", "2026-12-18T23:59:00-04:00", 0],
    ["2026-12-17T23:59:00-04:00", "2026-12-18T00:01:00-04:00", -1],
    ["2027-01-01T12:00:00-04:00", "2026-12-31T12:00:00-04:00", 1],
    ["2028-03-01T12:00:00-04:00", "2028-02-28T12:00:00-04:00", 2],
  ])("expiryDays(%s, %s) = %s", (value, at, expected) => {
    expect(expiryDays(value, new Date(at))).toBe(expected);
  });
  it("daysSince cuenta días de calendario, no 24 horas", () => {
    expect(
      daysSince("2026-12-17T23:00:00-04:00", "2026-12-18T00:30:00-04:00"),
    ).toBe(1);
  });
  it("daysSince del mismo día es 0", () => {
    expect(
      daysSince("2026-12-18T00:00:01-04:00", "2026-12-18T23:59:59-04:00"),
    ).toBe(0);
  });
  it("daysSince nunca es negativo", () => {
    expect(
      daysSince("2026-12-20T10:00:00-04:00", "2026-12-18T10:00:00-04:00"),
    ).toBe(0);
  });
  it("daysSince usa la hora de Santo Domingo, no la de UTC", () => {
    // 01:00 UTC del 19 es todavía el 18 en Santo Domingo.
    expect(daysSince("2026-12-18T05:00:00Z", "2026-12-19T01:00:00Z")).toBe(0);
  });
  it("daysSince a lo largo de 30 días", () => {
    expect(
      daysSince(
        new Date("2026-11-18T12:00:00-04:00"),
        new Date("2026-12-18T08:00:00-04:00"),
      ),
    ).toBe(30);
  });
});

describe("weekStart: lunes de la semana en Santo Domingo", () => {
  it.each([
    ["2026-12-18T12:00:00Z", "2026-12-14"],
    ["2026-12-14T03:00:00Z", "2026-12-07"],
    ["2026-12-20T23:00:00-04:00", "2026-12-14"],
    ["2026-12-14T00:00:00-04:00", "2026-12-14"],
    ["2027-01-01T12:00:00-04:00", "2026-12-28"],
  ])("weekStart(%s) = %s", (input, expected) => {
    expect(weekStart(new Date(input))).toBe(expected);
  });
});

// ──────────────────────────────────────────────── roles y permisos
describe("permisos por rol", () => {
  it.each([
    ["admin", "sale:manage", true],
    ["admin", "cualquier:cosa", true],
    ["manager", "sale:manage", true],
    ["manager", "profit:read", true],
    ["manager", "gv:verify", true],
    ["manager", "customers:erase", true],
    ["manager", "users:write", false],
    ["seller", "sale:write", true],
    ["seller", "cash:write", true],
    ["seller", "sale:manage", false],
    ["seller", "profit:read", false],
    ["seller", "inventory:write", false],
    ["warehouse", "inventory:write", true],
    ["warehouse", "purchase:write", true],
    ["warehouse", "sale:write", false],
    ["warehouse", "cash:write", false],
    ["gv", "gv:write", true],
    ["gv", "gv:verify", false],
    ["gv", "catalog:read", false],
    ["gerente_gv", "gv:verify", true],
    ["gerente_gv", "gv:write", false],
    ["gerente_gv", "cash:write", false],
    ["gerente_gv", "sale:write", false],
  ])("%s → %s: %s", (role, permission, expected) => {
    expect(can(permissions[role], permission)).toBe(expected);
  });
  it("sin permisos no puede nada", () => {
    expect(can([], "catalog:read")).toBe(false);
  });
  it("el comodín sólo vale como permiso entero", () => {
    expect(can(["sale:*"], "sale:write")).toBe(false);
  });
  it("el nombre del permiso distingue mayúsculas", () => {
    expect(can(permissions.seller, "SALE:WRITE")).toBe(false);
  });
  it("sólo admin tiene el comodín", () => {
    expect(
      Object.entries(permissions)
        .filter(([, grants]) => grants.includes("*"))
        .map(([role]) => role),
    ).toEqual(["admin"]);
  });
  it("sólo admin y manager tienen sale:manage", () => {
    expect(
      Object.keys(permissions).filter((r) =>
        can(permissions[r], "sale:manage"),
      ),
    ).toEqual(["admin", "manager"]);
  });
  it("ningún rol repite un permiso", () => {
    for (const grants of Object.values(permissions))
      expect(new Set(grants).size).toBe(grants.length);
  });
});

describe("isService", () => {
  it.each([
    [{ unit: "servicio" }, true],
    [{ unit: "unidad" }, false],
    [null, false],
    [undefined, false],
  ])("isService(%j) = %s", (product, expected) => {
    expect(isService(product)).toBe(expected);
  });
});
