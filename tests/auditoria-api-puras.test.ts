// Auditoría 18-dic: funciones puras de la API (sin base de datos ni red).
// Fechas fijas, nunca «ahora». Lo que parece un error real se deja como
// it.fails con «HALLAZGO» y la línea del código: el código no se toca aquí.
import { afterEach, describe, expect, it, vi } from "vitest";
import { usdToDop } from "../packages/shared/src/index";
import {
  hideSaleAmounts,
  LEGACY_OFFLINE_DISCOUNT_CUTOFF,
  LOW_MARGIN_MIN,
  lowMarginDiscount,
  normalizeLegacyOfflineDiscount,
  normalizeReplacementPayments,
  priceSaleLine,
  promotionDiscount,
  saleHistoryDto,
  usdCashPayments,
} from "../apps/api/src/sales";
import {
  allocateCredit,
  isReceivableSalePayment,
  RECEIVABLE_SALE_PAYMENT,
} from "../apps/api/src/credit-allocation";
import {
  batchKey,
  cashCloseRequiresNote,
  isNoBatch,
  transferCountedBySystem,
} from "../apps/api/src/cash";
import {
  cashReconciliation,
  groupIncomeDays,
  type IncomeDay,
} from "../apps/api/src/income-day";
import { csvCell, incomeOptions } from "../apps/api/src/income-report";
import {
  dateRange,
  ReportsController,
  sellerLabels,
} from "../apps/api/src/reports";
import { parseInvoiceNumber } from "../apps/api/src/invoice";
import {
  generateTemporaryPassword,
  generateTemporaryPasswordForRole,
  isDifferentPassword,
  isNonTrivialCashierPassword,
  isStrongPassword,
  passwordPolicyForRole,
  passwordSchemaForRole,
  temporaryPasswordExpired,
  temporaryPasswordExpiry,
  TEMPORARY_PASSWORD_DAYS,
} from "../apps/api/src/password-policy";
import { parseUsdRate, usdPrice } from "../apps/api/src/usd-rate";
import {
  GV_CATEGORY_PREFIX,
  gvTotals,
  saleIsGvSql,
  saleIsGvWhere,
  saleNotGvSql,
  saleNotGvWhere,
} from "../apps/api/src/gv-scope";
import {
  activeForImport,
  brandOf,
  checkCodes,
  checkCodesDetailed,
  lacksCommercialData,
  marginOf,
  parseNumber,
  priceAtOrBelowCost,
  reviewOf,
  type Row,
} from "../apps/api/src/inventory-import-core";

afterEach(() => {
  vi.useRealTimers();
});

// ───────────────────────── sales.ts ─────────────────────────

describe("normalizeLegacyOfflineDiscount", () => {
  const CUT = LEGACY_OFFLINE_DISCOUNT_CUTOFF;
  const sale = (capturedAt?: string, extra: object = {}) =>
    ({ items: [], payments: [], capturedAt, ...extra }) as any;

  it("la frontera es el 9-oct-2026 a medianoche de Santo Domingo (04:00 UTC)", () => {
    expect(new Date(CUT).toISOString()).toBe("2026-10-09T04:00:00.000Z");
  });
  it("venta offline anterior a la frontera, con descuento y sin motivo: recibe el motivo heredado", () => {
    const out = normalizeLegacyOfflineDiscount(
      sale("2026-10-08T15:00:00.000Z"),
      true,
      true,
    );
    expect(out.discountReason).toBe(
      "Venta offline heredada (sin motivo registrado)",
    );
  });
  it("capturada exactamente en la frontera también se considera heredada", () => {
    const out = normalizeLegacyOfflineDiscount(
      sale("2026-10-09T04:00:00.000Z"),
      true,
      true,
    );
    expect(out.discountReason).toMatch(/heredada/);
  });
  it("un milisegundo después de la frontera queda igual (exige motivo)", () => {
    const input = sale("2026-10-09T04:00:00.001Z");
    expect(normalizeLegacyOfflineDiscount(input, true, true)).toBe(input);
  });
  it("una venta en línea nunca recibe el motivo heredado", () => {
    const input = sale("2026-10-01T12:00:00.000Z");
    expect(normalizeLegacyOfflineDiscount(input, false, true)).toBe(input);
  });
  it("sin descuento pedido no se agrega motivo", () => {
    const input = sale("2026-10-01T12:00:00.000Z");
    expect(normalizeLegacyOfflineDiscount(input, true, false)).toBe(input);
  });
  it("respeta el motivo que ya trae la venta", () => {
    const input = sale("2026-10-01T12:00:00.000Z", {
      discountReason: "Cliente frecuente",
    });
    expect(
      normalizeLegacyOfflineDiscount(input, true, true).discountReason,
    ).toBe("Cliente frecuente");
  });
  it("sin capturedAt no se presume venta heredada", () => {
    const input = sale(undefined);
    expect(normalizeLegacyOfflineDiscount(input, true, true)).toBe(input);
  });
  it("un capturedAt ilegible no se presume heredado", () => {
    const input = sale("ayer por la tarde");
    expect(normalizeLegacyOfflineDiscount(input, true, true)).toBe(input);
  });
  it("la frontera se puede pasar como parámetro (prueba sin reloj)", () => {
    const input = sale("2026-12-01T12:00:00.000Z");
    const cutoff = Date.parse("2026-12-02T04:00:00.000Z");
    expect(
      normalizeLegacyOfflineDiscount(input, true, true, cutoff).discountReason,
    ).toMatch(/heredada/);
  });
  it("no modifica el objeto recibido", () => {
    const input = sale("2026-10-01T12:00:00.000Z");
    normalizeLegacyOfflineDiscount(input, true, true);
    expect(input.discountReason).toBeUndefined();
  });
});

describe("usdCashPayments", () => {
  const usd = (amountUsd: number, amount: number, usdRate?: number) => ({
    method: "cash",
    currency: "USD",
    amountUsd,
    amount,
    ...(usdRate === undefined ? {} : { usdRate }),
  });

  it("un pago en pesos pasa sin cambios (misma referencia)", () => {
    const p = { method: "card", amount: 500, currency: "DOP" };
    expect(usdCashPayments([p], 60)[0]).toBe(p);
  });
  it("un pago sin moneda se trata como pesos aunque no haya tasa", () => {
    const p = { method: "cash", amount: 100 };
    expect(usdCashPayments([p], undefined)).toEqual([p]);
  });
  it("US$ 40 a RD$ 60.457 son RD$ 2,418.28 y guarda la tasa", () => {
    const [p] = usdCashPayments([usd(40, 2418.28)], 60.457);
    expect(p).toMatchObject({ amount: 2418.28, usdRate: 60.457 });
  });
  it("la tasa de Configuración se redondea a 4 decimales", () => {
    const [p] = usdCashPayments([usd(10, 604.57)], 60.45678);
    expect(p.usdRate).toBe(60.4568);
  });
  it("acepta la tasa de Configuración guardada como texto", () => {
    const [p] = usdCashPayments([usd(10, 605)], "60.5");
    expect(p.amount).toBe(605);
  });
  it("un pago en dólares con tarjeta se rechaza", () => {
    expect(() =>
      usdCashPayments([{ ...usd(10, 605), method: "card" }], 60.5),
    ).toThrow(/sólo puede ser en efectivo/);
  });
  it.each([
    ["cero", 0],
    ["nula", null],
    ["texto", "sesenta"],
    ["negativa", -60],
  ])("sin tasa válida (%s) no se cobra en dólares", (_n, rate) => {
    expect(() => usdCashPayments([usd(10, 605)], rate)).toThrow(
      /No hay tasa del dólar/,
    );
  });
  it("en línea, una tasa distinta de la de Configuración se rechaza", () => {
    expect(() => usdCashPayments([usd(10, 600, 60)], 60.5)).toThrow(
      /La tasa del dólar cambió/,
    );
  });
  it("una diferencia de tasa menor a media diezmilésima se tolera", () => {
    const [p] = usdCashPayments([usd(10, 605, 60.50004)], 60.5);
    expect(p.usdRate).toBe(60.5);
  });
  it("offline, una tasa dentro del 2 % se conserva (el vuelto ya se dio)", () => {
    const [p] = usdCashPayments([usd(10, 600, 60)], 61, true);
    expect(p).toMatchObject({ usdRate: 60, amount: 600 });
  });
  it("offline, una tasa a más del 2 % se rechaza", () => {
    expect(() => usdCashPayments([usd(10, 580, 58)], 60, true)).toThrow(
      /La tasa del dólar cambió/,
    );
  });
  it("si el equivalente en pesos no cuadra por más de un centavo se rechaza", () => {
    expect(() => usdCashPayments([usd(10, 606, 60.5)], 60.5)).toThrow(
      /revisa el cobro en dólares/,
    );
  });
  it("una diferencia de hasta un centavo se recalcula al centavo exacto", () => {
    const [p] = usdCashPayments([usd(10, 605.01)], 60.5);
    expect(p.amount).toBe(605);
  });
  it("respeta el orden de una mezcla de pagos en pesos y dólares", () => {
    const out = usdCashPayments(
      [{ method: "card", amount: 100, currency: "DOP" }, usd(1, 60.5)],
      60.5,
    );
    expect(out.map((p) => p.currency)).toEqual(["DOP", "USD"]);
  });
});

describe("normalizeReplacementPayments", () => {
  const cash = (amount: number, extra: object = {}) =>
    ({ method: "cash", currency: "DOP", amount, ...extra }) as any;

  it("efectivo exacto: entregado igual a lo aplicado y vuelto cero", () => {
    expect(normalizeReplacementPayments(500, [cash(500)], [])[0]).toMatchObject(
      { tendered: 500, change: 0 },
    );
  });
  it("efectivo con billete mayor calcula el vuelto", () => {
    expect(
      normalizeReplacementPayments(350, [cash(350, { tendered: 500 })], [])[0]
        .change,
    ).toBe(150);
  });
  it("lo entregado no puede ser menor que lo aplicado", () => {
    expect(() =>
      normalizeReplacementPayments(500, [cash(500, { tendered: 400 })], []),
    ).toThrow(/no puede ser menor/);
  });
  it("un vuelto declarado que no cuadra se rechaza", () => {
    expect(() =>
      normalizeReplacementPayments(
        350,
        [cash(350, { tendered: 500, change: 100 })],
        [],
      ),
    ).toThrow(/el vuelto es RD\$ 150/);
  });
  it("tarjeta sin aprobación ni referencia se rechaza", () => {
    expect(() =>
      normalizeReplacementPayments(
        500,
        [{ method: "card", currency: "DOP", amount: 500 } as any],
        [],
      ),
    ).toThrow(/aprobación o referencia/);
  });
  it("tarjeta con aprobación: entregado = aplicado, sin vuelto", () => {
    const [p] = normalizeReplacementPayments(
      500,
      [
        {
          method: "card",
          currency: "DOP",
          amount: 500,
          approvalCode: "A1B2",
        } as any,
      ],
      [],
    );
    expect(p).toMatchObject({ tendered: 500, change: 0 });
  });
  it("tarjeta con vuelto se rechaza: sólo el efectivo da vuelto", () => {
    expect(() =>
      normalizeReplacementPayments(
        500,
        [
          {
            method: "card",
            currency: "DOP",
            amount: 500,
            reference: "R",
            change: 10,
          } as any,
        ],
        [],
      ),
    ).toThrow(/no dan vuelto/);
  });
  it("transferencia sin banco se rechaza", () => {
    expect(() =>
      normalizeReplacementPayments(
        500,
        [
          {
            method: "transfer",
            currency: "DOP",
            amount: 500,
            reference: "123",
          } as any,
        ],
        [],
      ),
    ).toThrow(/banco y referencia/);
  });
  it("un pago en pesos con tasa del dólar se rechaza", () => {
    expect(() =>
      normalizeReplacementPayments(500, [cash(500, { usdRate: 60 })], []),
    ).toThrow(/no lleva US\$ ni tasa/);
  });
  it("dólares con tarjeta se rechazan", () => {
    expect(() =>
      normalizeReplacementPayments(
        600,
        [
          {
            method: "card",
            currency: "USD",
            amount: 600,
            amountUsd: 10,
            usdRate: 60,
          } as any,
        ],
        [60],
      ),
    ).toThrow(/sólo puede ser en efectivo/);
  });
  it("dólares sin tasa se rechazan", () => {
    expect(() =>
      normalizeReplacementPayments(
        600,
        [
          {
            method: "cash",
            currency: "USD",
            amount: 600,
            amountUsd: 10,
          } as any,
        ],
        [60],
      ),
    ).toThrow(/necesita los US\$ recibidos y la tasa/);
  });
  it("una tasa que no es la de la venta ni la de Configuración se rechaza y las nombra", () => {
    expect(() =>
      normalizeReplacementPayments(
        600,
        [cash(600, { currency: "USD", amountUsd: 10, usdRate: 61 })],
        [60, 60.5],
      ),
    ).toThrow(/RD\$ 60, RD\$ 60.5/);
  });
  it("sin tasas permitidas el mensaje dice «sin tasa»", () => {
    expect(() =>
      normalizeReplacementPayments(
        600,
        [cash(600, { currency: "USD", amountUsd: 10, usdRate: 60 })],
        [],
      ),
    ).toThrow(/sin tasa/);
  });
  it("dólares: lo entregado sale de US$ × tasa y el vuelto es la diferencia", () => {
    const [p] = normalizeReplacementPayments(
      3500,
      [cash(3500, { currency: "USD", amountUsd: 60, usdRate: 60.457 })],
      [60.457],
    );
    expect(p).toMatchObject({ tendered: 3627.42, change: 127.42 });
  });
  it("dólares: lo aplicado no puede superar lo recibido", () => {
    expect(() =>
      normalizeReplacementPayments(
        3500,
        [cash(3500, { currency: "USD", amountUsd: 40, usdRate: 60.457 })],
        [60.457],
      ),
    ).toThrow(/supera lo recibido en dólares/);
  });
  it("dólares: un entregado declarado distinto de US$ × tasa se rechaza", () => {
    expect(() =>
      normalizeReplacementPayments(
        2418.28,
        [
          cash(2418.28, {
            currency: "USD",
            amountUsd: 40,
            usdRate: 60.457,
            tendered: 2400,
          }),
        ],
        [60.457],
      ),
    ).toThrow(/son RD\$ 2,418.28, no RD\$ 2,400.00/);
  });
  it("la suma aplicada debe coincidir al centavo con el total", () => {
    expect(() => normalizeReplacementPayments(3500, [cash(3000)], [])).toThrow(
      /deben coincidir al centavo/,
    );
  });
  it("0.1 + 0.2 aplicado contra 0.30 no falla por coma flotante", () => {
    expect(
      normalizeReplacementPayments(0.3, [cash(0.1), cash(0.2)], []),
    ).toHaveLength(2);
  });
  it("el error nombra el número de pago", () => {
    expect(() =>
      normalizeReplacementPayments(
        1000,
        [cash(500), { method: "card", currency: "DOP", amount: 500 } as any],
        [],
      ),
    ).toThrow(/^Pago 2: /);
  });
});

describe("promotionDiscount", () => {
  const variant = {
    id: "v1",
    productId: "p1",
    price: 100,
    product: { categoryId: "c1", brand: "Optimum" },
  };
  const promo = (type: string, value: number | string, scope: object = {}) => ({
    type,
    value,
    scope,
  });

  it("porcentaje sin alcance aplica a todo", () => {
    expect(promotionDiscount(promo("percent", 15), variant, 1)).toBe(15);
  });
  it("el valor guardado como texto (Decimal) se convierte", () => {
    expect(promotionDiscount(promo("percent", "12.5"), variant, 1)).toBe(12.5);
  });
  it.each([
    ["otra variante", { variantId: "v2" }],
    ["otro producto", { productId: "p2" }],
    ["otra categoría", { categoryId: "c2" }],
    ["otra marca", { brand: "MuscleTech" }],
  ])("fuera de alcance (%s) da 0", (_n, scope) => {
    expect(promotionDiscount(promo("percent", 15, scope), variant, 1)).toBe(0);
  });
  it("dentro de todos los alcances aplica", () => {
    expect(
      promotionDiscount(
        promo("percent", 15, {
          variantId: "v1",
          productId: "p1",
          categoryId: "c1",
          brand: "Optimum",
        }),
        variant,
        1,
      ),
    ).toBe(15);
  });
  it("una oferta por lote nunca se aplica antes de asignar FEFO", () => {
    expect(
      promotionDiscount(promo("percent", 15, { lotId: "l1" }), variant, 1),
    ).toBe(0);
  });
  it("monto fijo por unidad se expresa como porcentaje del precio", () => {
    expect(promotionDiscount(promo("amount", 25), variant, 3)).toBe(25);
  });
  it("monto fijo mayor que el precio se topa en 100 %", () => {
    expect(promotionDiscount(promo("amount", 150), variant, 1)).toBe(100);
  });
  it("precio especial 80 sobre 100 es 20 %", () => {
    expect(
      promotionDiscount(promo("special_price", 80), variant, 1),
    ).toBeCloseTo(20, 10);
  });
  it("precio especial mayor que el precio no da recargo (0 %)", () => {
    expect(promotionDiscount(promo("special_price", 120), variant, 1)).toBe(0);
  });
  it("2x1 por omisión: con 2 unidades es 50 %", () => {
    expect(promotionDiscount(promo("nxm", 0), variant, 2)).toBe(50);
  });
  it("2x1 con 3 unidades: una gratis de tres", () => {
    expect(promotionDiscount(promo("nxm", 0), variant, 3)).toBeCloseTo(
      100 / 3,
      10,
    );
  });
  it("2x1 con 1 unidad no da descuento", () => {
    expect(promotionDiscount(promo("nxm", 0), variant, 1)).toBe(0);
  });
  it("3x2 con 6 unidades: dos gratis", () => {
    expect(
      promotionDiscount(promo("nxm", 0, { buy: 3, pay: 2 }), variant, 6),
    ).toBeCloseTo(100 / 3, 10);
  });
  it("segunda a mitad de precio con 2 unidades es 25 %", () => {
    expect(promotionDiscount(promo("second_half", 0), variant, 2)).toBe(25);
  });
  it("segunda a mitad con 3 unidades: sólo una va a mitad", () => {
    expect(promotionDiscount(promo("second_half", 0), variant, 3)).toBeCloseTo(
      50 / 3,
      10,
    );
  });
  it("un tipo desconocido no descuenta", () => {
    expect(promotionDiscount(promo("bogo_magico", 90), variant, 2)).toBe(0);
  });
});

describe("priceSaleLine", () => {
  const product = (over: object = {}) => ({
    name: "Whey 5 lb",
    categoryId: "c1",
    brand: "Optimum",
    taxRate: 18,
    ...over,
  });
  const v = (
    id: string,
    price: number,
    costAvg: number,
    over: object = {},
  ) => ({
    id,
    productId: "p-" + id,
    sku: id.toUpperCase(),
    attributes: {},
    price,
    costAvg,
    product: product(),
    ...over,
  });
  const base = (over: Partial<Parameters<typeof priceSaleLine>[0]> = {}) => ({
    item: { variantId: "v1", qty: 1, discountPercent: 0 },
    globalDiscount: 0,
    variants: new Map<string, any>([["v1", v("v1", 118, 60)]]),
    components: [],
    promos: [],
    taxIncluded: true,
    loyalty: false,
    loyaltyRule: {},
    ...over,
  });

  it("producto inexistente da error 400 limpio", () => {
    expect(() =>
      priceSaleLine(
        base({ item: { variantId: "x", qty: 1, discountPercent: 0 } }),
      ),
    ).toThrow("Producto no encontrado.");
  });
  it("sin descuentos, ITBIS incluido: 118 son 100 de neto y 18 de ITBIS", () => {
    const r = priceSaleLine(base());
    expect(r.totals).toMatchObject({
      total: 118,
      net: 100,
      tax: 18,
      discount: 0,
    });
    expect(r.promotionName).toBeNull();
    expect(r.loyaltyLine).toBeNull();
  });
  it("ITBIS aparte: 118 de precio más 18 % da 139.24", () => {
    const r = priceSaleLine(base({ taxIncluded: false }));
    expect(r.totals.total).toBe(139.24);
  });
  it("descuento de línea y global se componen (10 % y 10 % = 19 %)", () => {
    const r = priceSaleLine(
      base({
        item: { variantId: "v1", qty: 1, discountPercent: 10 },
        globalDiscount: 10,
        variants: new Map([["v1", v("v1", 100, 50)]]),
      }),
    );
    expect(r.totals.total).toBe(81);
  });
  it("descuento por monto se convierte a porcentaje del bruto", () => {
    const r = priceSaleLine(
      base({
        item: {
          variantId: "v1",
          qty: 2,
          discountPercent: 0,
          discountAmount: 15,
        },
        variants: new Map([["v1", v("v1", 100, 50)]]),
      }),
    );
    expect(r.totals.total).toBe(185);
  });
  it("descuento por monto mayor que la línea se rechaza", () => {
    expect(() =>
      priceSaleLine(
        base({
          item: {
            variantId: "v1",
            qty: 1,
            discountPercent: 0,
            discountAmount: 119,
          },
        }),
      ),
    ).toThrow(/supera el importe de la línea/);
  });
  it("la promoción mayor que el descuento manual se aplica y se nombra", () => {
    const r = priceSaleLine(
      base({
        item: { variantId: "v1", qty: 1, discountPercent: 10 },
        variants: new Map([["v1", v("v1", 100, 50)]]),
        promos: [
          { name: "Black Friday", type: "percent", value: 20, scope: {} },
        ],
      }),
    );
    expect(r.promotionName).toBe("Black Friday");
    expect(r.totals.total).toBe(80);
  });
  it("la promoción igual al descuento manual no se nombra", () => {
    const r = priceSaleLine(
      base({
        item: { variantId: "v1", qty: 1, discountPercent: 20 },
        variants: new Map([["v1", v("v1", 100, 50)]]),
        promos: [
          { name: "Black Friday", type: "percent", value: 20, scope: {} },
        ],
      }),
    );
    expect(r.promotionName).toBeNull();
    expect(r.totals.total).toBe(80);
  });
  it("de varias promociones se toma la mayor (no se suman)", () => {
    const r = priceSaleLine(
      base({
        variants: new Map([["v1", v("v1", 100, 50)]]),
        promos: [
          { name: "Diez", type: "percent", value: 10, scope: {} },
          { name: "Treinta", type: "percent", value: 30, scope: {} },
          { name: "Veinte", type: "percent", value: 20, scope: {} },
        ],
      }),
    );
    expect(r.promotionName).toBe("Treinta");
    expect(r.totals.total).toBe(70);
  });
  it("el costo de un combo es la suma de sus componentes por cantidad", () => {
    const variants = new Map<string, any>([
      ["kit", v("kit", 500, 0)],
      ["a", v("a", 300, 120)],
      ["b", v("b", 100, 25.5)],
    ]);
    const r = priceSaleLine(
      base({
        item: { variantId: "kit", qty: 1, discountPercent: 0 },
        variants,
        components: [
          { kitVariantId: "kit", componentVariantId: "a", qty: 1 },
          { kitVariantId: "kit", componentVariantId: "b", qty: 2 },
        ],
      }),
    );
    expect(r.cost.toNumber()).toBe(171);
    expect(r.kit).toHaveLength(2);
  });
  it("un combo con un componente que falta da error que nombra el combo", () => {
    expect(() =>
      priceSaleLine(
        base({
          item: { variantId: "kit", qty: 1, discountPercent: 0 },
          variants: new Map([["kit", v("kit", 500, 0)]]),
          components: [
            { kitVariantId: "kit", componentVariantId: "zz", qty: 1 },
          ],
        }),
      ),
    ).toThrow("Falta un componente del combo Whey 5 lb.");
  });
  it("sin combo el costo es el costo promedio de la variante", () => {
    expect(priceSaleLine(base()).cost.toNumber()).toBe(60);
  });
});

describe("lowMarginDiscount", () => {
  const line = (over: Partial<Parameters<typeof lowMarginDiscount>[0][0]>) => ({
    name: "Producto",
    qty: 1,
    unitPrice: 100,
    charged: 100,
    cost: 50,
    missingCost: false,
    discounted: true,
    ...over,
  });

  it("el margen mínimo es 15 %", () => {
    expect(LOW_MARGIN_MIN).toBe(15);
  });
  it("venta vacía: sin margen y sin aviso", () => {
    expect(lowMarginDiscount([])).toEqual({
      low: [],
      saleLow: false,
      margin: null,
      flagged: false,
    });
  });
  it("descuento con margen de 20 % no avisa", () => {
    const r = lowMarginDiscount([line({ charged: 100, cost: 80 })]);
    expect(r).toMatchObject({ flagged: false, margin: 20 });
  });
  it("margen exactamente de 15 % no es bajo", () => {
    expect(lowMarginDiscount([line({ charged: 100, cost: 85 })]).flagged).toBe(
      false,
    );
  });
  it("margen de 14.99 % es bajo", () => {
    const r = lowMarginDiscount([line({ charged: 100, cost: 85.01 })]);
    expect(r.flagged).toBe(true);
    expect(r.low[0].margin).toBe(14.99);
  });
  it("una línea SIN descuento con margen bajo no avisa (regla de descuento)", () => {
    expect(
      lowMarginDiscount([line({ discounted: false, charged: 100, cost: 95 })])
        .flagged,
    ).toBe(false);
  });
  it("línea con descuento sin costo registrado siempre avisa", () => {
    const r = lowMarginDiscount([line({ missingCost: true, cost: 0 })]);
    expect(r.flagged).toBe(true);
    expect(r.low).toHaveLength(1);
  });
  it("línea con descuento del 100 % (cobrado 0) avisa con margen nulo", () => {
    const r = lowMarginDiscount([line({ charged: 0, cost: 50 })]);
    expect(r.low[0].margin).toBeNull();
    expect(r.flagged).toBe(true);
  });
  it("la venta queda baja por otra línea: se muestran las líneas con descuento", () => {
    const r = lowMarginDiscount([
      line({ name: "Con descuento", charged: 100, cost: 70 }),
      line({ name: "Regalo", discounted: false, charged: 100, cost: 150 }),
    ]);
    expect(r.saleLow).toBe(true);
    expect(r.low.map((l) => l.name)).toEqual(["Con descuento"]);
    expect(r.margin).toBe(-10);
  });
  it("una línea sin costo (sin descuento) vuelve baja la venta con descuento", () => {
    const r = lowMarginDiscount([
      line({ charged: 100, cost: 50 }),
      line({ discounted: false, missingCost: true, cost: 0 }),
    ]);
    expect(r.saleLow).toBe(true);
  });
  it("el margen se redondea a 2 decimales", () => {
    expect(
      lowMarginDiscount([line({ discounted: false, charged: 3, cost: 2 })])
        .margin,
    ).toBe(33.33);
  });
  it("sin ninguna línea con descuento la venta nunca queda baja", () => {
    const r = lowMarginDiscount([
      line({ discounted: false, charged: 100, cost: 200 }),
    ]);
    expect(r).toMatchObject({ saleLow: false, flagged: false, margin: -100 });
  });
});

describe("hideSaleAmounts y saleHistoryDto (caja ciega)", () => {
  const sale = {
    id: "s1",
    number: "FS-0001257",
    status: "completed",
    subtotal: 1000,
    discountTotal: 100,
    taxTotal: 137.29,
    total: 900,
    creditBalance: 0,
    costTotal: 500,
    courierFee: 150,
    createdAt: new Date("2026-11-19T14:00:00Z"),
    items: [
      {
        id: "i1",
        qty: 2,
        unitPrice: 500,
        discount: 100,
        tax: 137.29,
        lineTotal: 900,
        unitCost: 250,
      },
    ],
    payments: [
      {
        id: "p1",
        method: "cash",
        amount: 900,
        tendered: 1000,
        change: 100,
        entryType: "sale",
        status: "ok",
      },
    ],
    returns: [
      {
        id: "r1",
        total: 450,
        taxTotal: 68.64,
        refundAmount: 450,
        refundMethod: "cash",
        costTotal: 250,
      },
    ],
  };
  const cashier = {
    id: "u1",
    role: "seller",
    permissions: ["sale:create"],
    branchId: "main",
  } as any;
  const dto = () => hideSaleAmounts(saleHistoryDto(sale, cashier));

  it("anula los totales de la venta y marca hiddenUntilClose", () => {
    expect(dto()).toMatchObject({
      subtotal: null,
      discountTotal: null,
      taxTotal: null,
      total: null,
      creditBalance: null,
      hiddenUntilClose: true,
    });
  });
  it("conserva número, estado y cantidades", () => {
    const out = dto();
    expect(out).toMatchObject({ number: "FS-0001257", status: "completed" });
    expect(out.items[0].qty).toBe(2);
  });
  it("anula los importes de cada línea", () => {
    expect(dto().items[0]).toMatchObject({
      unitPrice: null,
      discount: null,
      tax: null,
      lineTotal: null,
    });
  });
  it("no devuelve ningún pago (revelaría el efectivo)", () => {
    expect(dto().payments).toEqual([]);
  });
  it("anula importes y método de las devoluciones", () => {
    expect(dto().returns[0]).toMatchObject({
      total: null,
      taxTotal: null,
      refundAmount: null,
      refundMethod: null,
    });
  });
  it("la cajera no recibe costo ni envío en ninguna parte de la respuesta", () => {
    const text = JSON.stringify(dto());
    expect(text).not.toMatch(/costTotal|unitCost|courierFee|"amount"/);
  });
  it("no modifica el DTO original", () => {
    const original = saleHistoryDto(sale, cashier);
    hideSaleAmounts(original);
    expect(original.total).toBe(900);
    expect(original.payments).toHaveLength(1);
  });
});

// ───────────────────────── credit-allocation.ts ─────────────────────────

describe("allocateCredit", () => {
  const debt = (id: string, day: string, availableCents: number) => ({
    id,
    createdAt: new Date(day),
    availableCents,
  });
  const sales = [
    debt("c", "2026-11-03T12:00:00Z", 30000),
    debt("a", "2026-11-01T12:00:00Z", 10000),
    debt("b", "2026-11-02T12:00:00Z", 20000),
  ];

  it("cobra primero la deuda más antigua", () => {
    expect(allocateCredit(sales, 5000)).toEqual([
      { saleId: "a", amountCents: 5000 },
    ]);
  });
  it("al cubrir la más antigua pasa a la siguiente", () => {
    expect(allocateCredit(sales, 15000)).toEqual([
      { saleId: "a", amountCents: 10000 },
      { saleId: "b", amountCents: 5000 },
    ]);
  });
  it("el pago exacto del saldo total salda todas", () => {
    expect(allocateCredit(sales, 60000)).toEqual([
      { saleId: "a", amountCents: 10000 },
      { saleId: "b", amountCents: 20000 },
      { saleId: "c", amountCents: 30000 },
    ]);
  });
  it("un centavo más que el saldo se rechaza", () => {
    expect(() => allocateCredit(sales, 60001)).toThrow(
      "El cobro supera el saldo pendiente.",
    );
  });
  it("con la misma fecha desempata por id", () => {
    const same = [
      debt("z", "2026-11-01T12:00:00Z", 100),
      debt("m", "2026-11-01T12:00:00Z", 100),
    ];
    expect(allocateCredit(same, 150).map((a) => a.saleId)).toEqual(["m", "z"]);
  });
  it("salta las ventas con saldo cero", () => {
    const rows = [debt("a", "2026-11-01T00:00:00Z", 0), ...sales.slice(0, 1)];
    expect(allocateCredit(rows, 100)).toEqual([
      { saleId: "c", amountCents: 100 },
    ]);
  });
  it.each([
    ["cero", 0],
    ["negativo", -100],
    ["con decimales", 10.5],
    ["NaN", Number.NaN],
    ["fuera de rango seguro", 2 ** 53],
  ])("monto %s se rechaza", (_n, amount) => {
    expect(() => allocateCredit(sales, amount)).toThrow(
      "El monto debe ser positivo y expresado en centavos.",
    );
  });
  it("un saldo negativo es inválido", () => {
    expect(() =>
      allocateCredit([debt("a", "2026-11-01T00:00:00Z", -1)], 1),
    ).toThrow("Saldo de crédito inválido.");
  });
  it("un saldo con decimales (no centavos) es inválido", () => {
    expect(() =>
      allocateCredit([debt("a", "2026-11-01T00:00:00Z", 10.5)], 1),
    ).toThrow("Saldo de crédito inválido.");
  });
  it("sin deudas cualquier cobro supera el saldo", () => {
    expect(() => allocateCredit([], 1)).toThrow(/supera el saldo/);
  });
  it("nunca asigna a una venta más que su saldo y suma exactamente el cobro", () => {
    for (const amount of [1, 9999, 10000, 10001, 29999, 45000, 59999]) {
      const out = allocateCredit(sales, amount);
      const byId = new Map(sales.map((s) => [s.id, s.availableCents]));
      for (const a of out)
        expect(a.amountCents).toBeLessThanOrEqual(byId.get(a.saleId)!);
      expect(out.reduce((t, a) => t + a.amountCents, 0)).toBe(amount);
    }
  });
  it("no reordena el arreglo recibido", () => {
    const input = [...sales];
    allocateCredit(input, 100);
    expect(input.map((s) => s.id)).toEqual(["c", "a", "b"]);
  });
});

describe("isReceivableSalePayment", () => {
  it.each([
    ["crédito al vender", { entryType: "sale", method: "credit" }, true],
    ["contraentrega", { entryType: "sale", method: "cod" }, true],
    [
      "transferencia rechazada",
      { entryType: "sale", method: "transfer", status: "rejected" },
      true,
    ],
    [
      "transferencia verificada",
      { entryType: "sale", method: "transfer", status: "ok" },
      false,
    ],
    [
      "transferencia sin estado",
      { entryType: "sale", method: "transfer" },
      false,
    ],
    ["efectivo", { entryType: "sale", method: "cash" }, false],
    ["abono a crédito", { entryType: "installment", method: "credit" }, false],
    [
      "efectivo con estado rechazado (no es transferencia)",
      { entryType: "sale", method: "cash", status: "rejected" },
      false,
    ],
  ])("%s → %s", (_n, p, expected) => {
    expect(isReceivableSalePayment(p as any)).toBe(expected);
  });
  it("el filtro de Prisma dice lo mismo que la función", () => {
    expect(RECEIVABLE_SALE_PAYMENT).toEqual({
      entryType: "sale",
      OR: [
        { method: { in: ["credit", "cod"] } },
        { method: "transfer", status: "rejected" },
      ],
    });
  });
});

// ───────────────────────── cash.ts ─────────────────────────

describe("isNoBatch y batchKey", () => {
  it.each([
    ["vacío (lo atiende la regla de olvido)", "", false],
    ["sólo espacios", "   ", false],
    ["sólo signos", "- / .", true],
    ["«Sin Lote» con mayúsculas", "Sin Lote", true],
    ["«S.L.» con puntos", "S.L.", true],
    ["«ninguna»", "ninguna", true],
    ["«NONE»", "NONE", true],
    ["lote con espacios internos «0 3 0»", "0 3 0", false],
    ["lote con prefijo «lote-12»", "lote-12", false],
    ["letras acentuadas distintas", "ñá", false],
    ["guion bajo y barra invertida", "_\\_", true],
  ])("%s → %s", (_n, raw, expected) => {
    expect(isNoBatch(raw)).toBe(expected);
  });
  it("batchKey quita espacios, puntos, barras y guiones y baja a minúsculas", () => {
    expect(batchKey(" L-0.3/0 ")).toBe("l030");
  });
  it("batchKey: «030» y «30» siguen siendo lotes distintos", () => {
    expect(batchKey("030")).not.toBe(batchKey("30"));
  });
  it("batchKey: «A-7» y «a7» son el mismo lote", () => {
    expect(batchKey("A-7")).toBe(batchKey("a7"));
  });
  it("batchKey de la basura «-» queda vacío", () => {
    expect(batchKey("-")).toBe("");
  });
});

describe("cashCloseRequiresNote", () => {
  const cashier = { permissions: ["sale:create"], role: "seller" } as any;
  const manager = { permissions: ["sale:manage"], role: "manager" } as any;
  const zero = { cash: 0, card: 0, transfer: 0 };

  it("cajera cuadrada: no pide nota", () => {
    expect(cashCloseRequiresNote(cashier, zero, 500)).toBe(false);
  });
  it("cajera con un centavo de diferencia: pide nota (cierre ciego, sin umbral)", () => {
    expect(cashCloseRequiresNote(cashier, { ...zero, cash: -0.01 }, 500)).toBe(
      true,
    );
  });
  it("cajera con diferencia en tarjeta: pide nota", () => {
    expect(cashCloseRequiresNote(cashier, { ...zero, card: 10 }, 500)).toBe(
      true,
    );
  });
  it("cajera con diferencia en dólares aunque no haya tasa: pide nota", () => {
    expect(cashCloseRequiresNote(cashier, { ...zero, usd: 1 }, 500, 0)).toBe(
      true,
    );
  });
  it("gerencia bajo el umbral no necesita nota", () => {
    expect(cashCloseRequiresNote(manager, { ...zero, cash: 499 }, 500)).toBe(
      false,
    );
  });
  it("gerencia justo en el umbral no necesita nota (estrictamente mayor)", () => {
    expect(cashCloseRequiresNote(manager, { ...zero, cash: -500 }, 500)).toBe(
      false,
    );
  });
  it("gerencia sobre el umbral en transferencia sí necesita nota", () => {
    expect(
      cashCloseRequiresNote(manager, { ...zero, transfer: 500.01 }, 500),
    ).toBe(true);
  });
  it("gerencia: los dólares se comparan en su equivalente en pesos", () => {
    expect(cashCloseRequiresNote(manager, { ...zero, usd: 10 }, 500, 60)).toBe(
      true,
    );
    expect(cashCloseRequiresNote(manager, { ...zero, usd: 5 }, 500, 60)).toBe(
      false,
    );
  });
  it("acepta diferencias guardadas como texto (Decimal)", () => {
    expect(
      cashCloseRequiresNote(
        manager,
        { cash: "-600", card: "0", transfer: "0" },
        500,
      ),
    ).toBe(true);
  });
  it("quien ve utilidades también usa el umbral", () => {
    const owner = { permissions: ["profit:read"], role: "admin" } as any;
    expect(cashCloseRequiresNote(owner, { ...zero, cash: 100 }, 500)).toBe(
      false,
    );
  });
});

describe("transferCountedBySystem", () => {
  it("la marca transferBySystem manda aunque el cierre sea viejo", () => {
    expect(
      transferCountedBySystem({
        closedAt: new Date("2026-10-01T00:00:00Z"),
        closeDetails: { transferBySystem: true },
      }),
    ).toBe(true);
  });
  it("cierre desde el 16-oct (04:00 UTC) se reconoce por fecha", () => {
    expect(
      transferCountedBySystem({ closedAt: "2026-10-16T04:00:00.000Z" }),
    ).toBe(true);
  });
  it("cierre un milisegundo antes del 16-oct no cuenta", () => {
    expect(
      transferCountedBySystem({ closedAt: "2026-10-16T03:59:59.999Z" }),
    ).toBe(false);
  });
  it("caja abierta no cuenta", () => {
    expect(transferCountedBySystem({ closedAt: null })).toBe(false);
  });
  it("sin closeDetails no falla", () => {
    expect(
      transferCountedBySystem({
        closedAt: new Date("2026-09-01T00:00:00Z"),
        closeDetails: null,
      }),
    ).toBe(false);
  });
  it("una marca distinta de true no basta para un cierre viejo", () => {
    expect(
      transferCountedBySystem({
        closedAt: new Date("2026-09-01T00:00:00Z"),
        closeDetails: { transferBySystem: "true" },
      }),
    ).toBe(false);
  });
});

// ───────────────────────── income-day.ts ─────────────────────────

describe("groupIncomeDays", () => {
  const ev = (day: string, kind: string, amount: number | string) => ({
    day,
    kind,
    amount,
  });

  it("sin eventos no hay días", () => {
    expect(groupIncomeDays([])).toEqual([]);
  });
  it("ordena los días de forma ascendente", () => {
    const out = groupIncomeDays([
      ev("2026-11-20", "sale_cash", 1),
      ev("2026-11-18", "sale_cash", 1),
      ev("2026-11-19", "sale_cash", 1),
    ]);
    expect(out.map((r) => r.day)).toEqual([
      "2026-11-18",
      "2026-11-19",
      "2026-11-20",
    ]);
  });
  it("ignora tipos desconocidos sin crear el día", () => {
    expect(groupIncomeDays([ev("2026-11-19", "propina", 100)])).toEqual([]);
  });
  it("cada forma de pago va a su columna", () => {
    const [d] = groupIncomeDays([
      ev("2026-11-19", "sale_cash", 100),
      ev("2026-11-19", "sale_card", 200),
      ev("2026-11-19", "sale_transfer", 300),
    ]);
    expect(d).toMatchObject({ cash: 100, card: 200, transfer: 300 });
  });
  it("dinero ingresado = ventas + cobros, sin el crédito generado", () => {
    const [d] = groupIncomeDays([
      ev("2026-11-19", "sale_cash", 100),
      ev("2026-11-19", "credit_generated", 5000),
      ev("2026-11-19", "collection_card", 250),
      ev("2026-11-19", "collection_transfer", 50),
    ]);
    expect(d.moneyIn).toBe(400);
    expect(d.creditGenerated).toBe(5000);
  });
  it("un reembolso en efectivo resta del efectivo del día", () => {
    const [d] = groupIncomeDays([
      ev("2026-11-19", "sale_cash", 1000),
      ev("2026-11-19", "return_cash", -300),
    ]);
    expect(d.cash).toBe(700);
    expect(d.moneyIn).toBe(700);
  });
  it("una devolución resta del vendido neto y se lista en devoluciones", () => {
    const [d] = groupIncomeDays([
      ev("2026-11-19", "sold", 1000),
      ev("2026-11-19", "return_total", -250),
    ]);
    expect(d).toMatchObject({ sold: 750, returns: -250 });
  });
  it("los importes de SQL llegan como texto", () => {
    const [d] = groupIncomeDays([ev("2026-11-19", "sale_card", "1234.56")]);
    expect(d.card).toBe(1234.56);
  });
  it("suma en centavos: diez ventas de 0.10 son exactamente 1.00", () => {
    const [d] = groupIncomeDays(
      Array.from({ length: 10 }, () => ev("2026-11-19", "sale_cash", 0.1)),
    );
    expect(d.cash).toBe(1);
  });
  it("0.1 + 0.2 da 0.3 exacto en dinero ingresado", () => {
    const [d] = groupIncomeDays([
      ev("2026-11-19", "sale_cash", 0.1),
      ev("2026-11-19", "collection_cash", 0.2),
    ]);
    expect(d.moneyIn).toBe(0.3);
  });
  it("días distintos no se mezclan", () => {
    const out = groupIncomeDays([
      ev("2026-11-18", "sale_cash", 100),
      ev("2026-11-19", "sale_cash", 50),
    ]);
    expect(out.map((r) => r.cash)).toEqual([100, 50]);
  });
  it("el día creado lleva todas las columnas en cero", () => {
    const [d] = groupIncomeDays([ev("2026-11-19", "sold", 10)]);
    expect(d).toEqual({
      day: "2026-11-19",
      cash: 0,
      card: 0,
      transfer: 0,
      creditGenerated: 0,
      collectionCash: 0,
      collectionCard: 0,
      collectionTransfer: 0,
      returns: 0,
      moneyIn: 0,
      sold: 10,
    });
  });
});

describe("cashReconciliation", () => {
  const day = (over: Partial<IncomeDay> = {}): IncomeDay => ({
    day: "2026-11-19",
    cash: 0,
    card: 0,
    transfer: 0,
    creditGenerated: 0,
    collectionCash: 0,
    collectionCard: 0,
    collectionTransfer: 0,
    returns: 0,
    moneyIn: 0,
    sold: 0,
    ...over,
  });

  it("cuadra cuando reporte y caja coinciden", () => {
    const r = cashReconciliation(day({ cash: 1000, card: 500 }), {
      cash: 1000,
      card: 500,
      transfer: 0,
    });
    expect(r.matches).toBe(true);
    expect(r.difference).toEqual({ cash: 0, card: 0, transfer: 0 });
  });
  it("los cobros de crédito suman a su forma de pago", () => {
    const r = cashReconciliation(
      day({ cash: 100, collectionCash: 50, card: 10, collectionCard: 5 }),
      { cash: 150, card: 15, transfer: 0 },
    );
    expect(r.report).toEqual({ cash: 150, card: 15, transfer: 0 });
  });
  it("quita el equivalente de los dólares y resta el vuelto en pesos", () => {
    const r = cashReconciliation(
      day({ cash: 5000 }),
      { cash: 1300, card: 0, transfer: 0 },
      { amount: 3600, change: 100 },
    );
    expect(r.report.cash).toBe(1300);
    expect(r.matches).toBe(true);
  });
  it("diferencia positiva: el reporte supera lo esperado de la caja", () => {
    const r = cashReconciliation(day({ transfer: 800 }), {
      cash: 0,
      card: 0,
      transfer: 750,
    });
    expect(r.difference.transfer).toBe(50);
    expect(r.matches).toBe(false);
  });
  it("diferencia negativa en tarjeta", () => {
    const r = cashReconciliation(day({ card: 700 }), {
      cash: 0,
      card: 750,
      transfer: 0,
    });
    expect(r.difference.card).toBe(-50);
  });
  it("redondea al centavo sin deriva binaria", () => {
    const r = cashReconciliation(day({ cash: 0.1, collectionCash: 0.2 }), {
      cash: 0.3,
      card: 0,
      transfer: 0,
    });
    expect(r.matches).toBe(true);
  });
  it("devuelve lo esperado tal como lo recibió", () => {
    const expected = { cash: 1, card: 2, transfer: 3 };
    expect(cashReconciliation(day(), expected).expected).toBe(expected);
  });
});

// ───────────────────────── income-report.ts ─────────────────────────

describe("incomeOptions", () => {
  it("un día: de 00:00 a 23:59:59.999 hora de Santo Domingo", () => {
    const o = incomeOptions({ from: "2026-11-19", to: "2026-11-19" });
    expect(o.start.toISOString()).toBe("2026-11-19T04:00:00.000Z");
    expect(o.end.toISOString()).toBe("2026-11-20T03:59:59.999Z");
    expect(o).toMatchObject({ scope: "all", scopeId: "" });
  });
  it.each([
    ["sin fecha", {}],
    ["formato D/M/A", { from: "19/11/2026", to: "19/11/2026" }],
    ["30 de febrero", { from: "2026-02-30", to: "2026-03-01" }],
    ["mes 13", { from: "2026-13-01", to: "2026-13-02" }],
    ["fecha con hora", { from: "2026-11-19T00:00", to: "2026-11-19" }],
  ])("rechaza fechas inválidas (%s)", (_n, q) => {
    expect(() => incomeOptions(q as any)).toThrow(/AAAA-MM-DD/);
  });
  it("acepta el 29 de febrero de un año bisiesto", () => {
    expect(incomeOptions({ from: "2028-02-29", to: "2028-02-29" }).from).toBe(
      "2028-02-29",
    );
  });
  it("rechaza un rango invertido", () => {
    expect(() =>
      incomeOptions({ from: "2026-11-20", to: "2026-11-19" }),
    ).toThrow(/1 a 366 días/);
  });
  it("acepta 366 días y rechaza 367", () => {
    expect(() =>
      incomeOptions({ from: "2026-01-01", to: "2027-01-01" }),
    ).not.toThrow();
    expect(() =>
      incomeOptions({ from: "2026-01-01", to: "2027-01-02" }),
    ).toThrow(/1 a 366 días/);
  });
  it("rechaza un alcance desconocido", () => {
    expect(() =>
      incomeOptions({ from: "2026-11-19", to: "2026-11-19", scope: "todo" }),
    ).toThrow("Alcance inválido.");
  });
  it("un alcance sin identificador pide elegir", () => {
    expect(() =>
      incomeOptions({
        from: "2026-11-19",
        to: "2026-11-19",
        scope: "equipment",
      }),
    ).toThrow(/Selecciona una caja/);
  });
  it("caja y usuario exigen un UUID", () => {
    expect(() =>
      incomeOptions({
        from: "2026-11-19",
        to: "2026-11-19",
        scope: "session",
        scopeId: "caja-1",
      }),
    ).toThrow();
  });
  it("un equipo acepta su nombre libre", () => {
    expect(
      incomeOptions({
        from: "2026-11-19",
        to: "2026-11-19",
        scope: "equipment",
        scopeId: "CAJA-PRINCIPAL",
      }).scopeId,
    ).toBe("CAJA-PRINCIPAL");
  });
  it("un identificador de más de 100 caracteres se rechaza", () => {
    expect(() =>
      incomeOptions({
        from: "2026-11-19",
        to: "2026-11-19",
        scope: "equipment",
        scopeId: "x".repeat(101),
      }),
    ).toThrow(/demasiado largo/);
  });
  it("con alcance «all» se ignora el identificador recibido", () => {
    expect(
      incomeOptions({
        from: "2026-11-19",
        to: "2026-11-19",
        scopeId: "algo",
      }).scopeId,
    ).toBe("");
  });
  it("el día pedido debe estar dentro del rango", () => {
    expect(() =>
      incomeOptions({
        from: "2026-11-01",
        to: "2026-11-30",
        day: "2026-12-01",
      }),
    ).toThrow(/fuera del rango/);
    expect(() =>
      incomeOptions({
        from: "2026-11-01",
        to: "2026-11-30",
        day: "2026-11-30",
      }),
    ).not.toThrow();
  });
});

describe("csvCell (inyección de fórmulas en CSV)", () => {
  it.each([
    ["nulo", null, ""],
    ["indefinido", undefined, ""],
    ["texto simple", "Efectivo", "Efectivo"],
    ["fórmula con =", "=SUM(A1:A9)", "'=SUM(A1:A9)"],
    ["fórmula con +", "+1+1", "'+1+1"],
    ["texto con - que no es número", "-cmd", "'-cmd"],
    ["arroba", "@SUM(A1)", "'@SUM(A1)"],
    ["tabulación inicial", "\tcalc", "'\tcalc"],
    ["DDE clásico", "-2+3+cmd|' /C calc'!A0", "'-2+3+cmd|' /C calc'!A0"],
    ["importe negativo entero", "-500", "-500"],
    ["importe negativo con decimales", "-1500.25", "-1500.25"],
    ["número negativo (tipo number)", -12.5, "-12.5"],
    ["cero", 0, "0"],
    ["+ seguido de número también se neutraliza", "+5", "'+5"],
  ])("%s", (_n, value, expected) => {
    expect(csvCell(value)).toBe(expected);
  });
  it("las comillas se duplican y la celda va entre comillas", () => {
    expect(csvCell('Dijo "hola"')).toBe('"Dijo ""hola"""');
  });
  it("una coma obliga a entrecomillar", () => {
    expect(csvCell("Pérez, Ana")).toBe('"Pérez, Ana"');
  });
  it("un salto de línea obliga a entrecomillar", () => {
    expect(csvCell("línea 1\nlínea 2")).toBe('"línea 1\nlínea 2"');
  });
  it("retorno de carro inicial: se neutraliza Y se entrecomilla", () => {
    expect(csvCell("\r=1+1")).toBe('"\'\r=1+1"');
  });
  it("fórmula con comillas y comas: prefijo y escape a la vez", () => {
    expect(csvCell('=HYPERLINK("http://x","y")')).toBe(
      '"\'=HYPERLINK(""http://x"",""y"")"',
    );
  });
  it("un negativo con separador de miles no es número puro: se neutraliza", () => {
    expect(csvCell("-1,500.00")).toBe('"\'-1,500.00"');
  });
});

// ───────────────────────── reports.ts ─────────────────────────

describe("dateRange", () => {
  it("fecha sola: el día entero en hora de Santo Domingo (UTC-4)", () => {
    expect(dateRange({ from: "2026-11-19", to: "2026-11-19" })).toEqual({
      gte: new Date("2026-11-19T04:00:00.000Z"),
      lte: new Date("2026-11-20T03:59:59.999Z"),
    });
  });
  it("fecha con hora y zona se usa tal cual (lo que manda Caja)", () => {
    expect(
      dateRange({
        from: "2026-11-19T08:30:00-04:00",
        to: "2026-11-19T18:00:00-04:00",
      }),
    ).toEqual({
      gte: new Date("2026-11-19T12:30:00.000Z"),
      lte: new Date("2026-11-19T22:00:00.000Z"),
    });
  });
  it("sin fechas: los últimos 30 días hasta ahora (reloj fijo)", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-18T16:00:00.000Z"));
    expect(dateRange({})).toEqual({
      gte: new Date("2026-11-18T16:00:00.000Z"),
      lte: new Date("2026-12-18T16:00:00.000Z"),
    });
  });
  it("sólo «desde»: hasta ahora (reloj fijo)", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-18T16:00:00.000Z"));
    expect(dateRange({ from: "2026-12-01" }).lte).toEqual(
      new Date("2026-12-18T16:00:00.000Z"),
    );
  });
  it("rango invertido se rechaza", () => {
    expect(() => dateRange({ from: "2026-11-20", to: "2026-11-19" })).toThrow(
      "Rango de fechas inválido.",
    );
  });
  it.each([
    ["texto", "ayer"],
    ["formato D/M/A", "19/11/2026"],
    ["mes 13", "2026-13-01"],
  ])("fecha ilegible (%s) se rechaza", (_n, from) => {
    expect(() => dateRange({ from, to: "2026-11-19" })).toThrow(
      "Rango de fechas inválido.",
    );
  });
  // HALLAZGO (corregido): «2026-02-30» no existe y dateRange lo aceptaba
  // corriéndolo al 2 de marzo (Date de JS desborda el día); ahora se rechaza
  // como en incomeOptions (apps/api/src/reports.ts, withTime).
  it("una fecha inexistente (30 de febrero) se rechaza", () => {
    expect(() => dateRange({ from: "2026-02-30", to: "2026-03-05" })).toThrow(
      "Rango de fechas inválido.",
    );
  });
  // HALLAZGO (corregido): una fecha con hora pero sin zona
  // («2026-11-19T00:00:00») se interpretaba con la zona del servidor (UTC en
  // la nube), no la del negocio; ahora se lee en UTC-4
  // (apps/api/src/reports.ts, withTime).
  it("fecha con hora sin zona se interpreta en hora de Santo Domingo", () => {
    const tz = process.env.TZ;
    process.env.TZ = "UTC";
    try {
      expect(
        dateRange({ from: "2026-11-19T00:00:00", to: "2026-11-19T23:59:59" })
          .gte,
      ).toEqual(new Date("2026-11-19T04:00:00.000Z"));
    } finally {
      if (tz === undefined) delete process.env.TZ;
      else process.env.TZ = tz;
    }
  });
});

describe("sellerLabels", () => {
  const names = new Map([
    ["u1", "Ana"],
    ["u2", "Luis"],
    ["u3", "Ana"],
    ["u4", "Ana"],
  ]);
  it("nombres únicos quedan tal cual", () => {
    expect([...sellerLabels(names, ["u1", "u2"]).values()]).toEqual([
      "Ana",
      "Luis",
    ]);
  });
  it("la segunda persona con el mismo nombre lleva «(2)»", () => {
    expect(sellerLabels(names, ["u1", "u3"]).get("u3")).toBe("Ana (2)");
  });
  it("la tercera lleva «(3)»", () => {
    expect(sellerLabels(names, ["u1", "u3", "u4"]).get("u4")).toBe("Ana (3)");
  });
  it("el número depende del orden recibido", () => {
    const out = sellerLabels(names, ["u4", "u1"]);
    expect(out.get("u4")).toBe("Ana");
    expect(out.get("u1")).toBe("Ana (2)");
  });
  it("sin nombre conocido sale «(sin nombre)», también numerado", () => {
    const out = sellerLabels(names, ["x1", "x2"]);
    expect(out.get("x1")).toBe("(sin nombre)");
    expect(out.get("x2")).toBe("(sin nombre) (2)");
  });
  it("sin ids devuelve un mapa vacío", () => {
    expect(sellerLabels(names, []).size).toBe(0);
  });
});

describe("Estado de resultados (reports/income-statement)", () => {
  // Resumen simulado: 1,180 cobrados con 180 de ITBIS y 600 de costo.
  const summary = {
    revenue: 1180,
    tax: 180,
    netSales: 1000,
    costTotal: 600,
    grossProfit: 400, // ventas SIN ITBIS − costo
    profit: 580, // ventas CON ITBIS − costo
    expenses: 100,
    fees: 20,
    inventoryLoss: 30,
    netProfit: 250,
  };
  const owner = {
    id: "u1",
    role: "admin",
    permissions: ["*"],
    branchId: "main",
  } as any;
  async function rows() {
    const ctrl = new ReportsController({} as any);
    (ctrl as any).dashboard = async () => summary;
    let body: any;
    const res = { json: (b: unknown) => (body = b) } as any;
    await ctrl.report(
      "income-statement",
      { from: "2026-11-01", to: "2026-11-30" },
      owner,
      res,
    );
    return body.rows as { Concepto: string; Monto: number }[];
  }

  it("las ventas sin ITBIS y la ganancia neta salen del resumen", async () => {
    const r = await rows();
    expect(r.find((x) => x.Concepto === "Ventas sin ITBIS")?.Monto).toBe(1000);
    expect(
      r.find((x) => x.Concepto === "Ganancia neta (sin ITBIS)")?.Monto,
    ).toBe(250);
  });
  // HALLAZGO (corregido): la fila decía «Ganancia bruta (ventas con ITBIS −
  // costo)» pero su monto es grossProfit = ventas SIN ITBIS − costo (400, no
  // 580). Se corrigió el rótulo en apps/api/src/reports.ts (income-statement).
  it("la ganancia bruta coincide con lo que dice su etiqueta", async () => {
    const gross = (await rows()).find((x) =>
      x.Concepto.startsWith("Ganancia bruta"),
    )!;
    const expected = gross.Concepto.includes("con ITBIS")
      ? summary.revenue - summary.costTotal
      : summary.netSales - summary.costTotal;
    expect(gross.Monto).toBe(expected);
  });
});

// ───────────────────────── invoice.ts ─────────────────────────

describe("parseInvoiceNumber", () => {
  it.each([
    ["número", 1500, 1500],
    ["miles con coma y decimales", "1,200.00", 1200],
    ["miles con punto y decimal con coma", "1.200,50", 1200.5],
    ["decimal con coma", "0,75", 0.75],
    ["cero coma quinientos", "0,500", 0.5],
    ["sin entero", ",5", 0.5],
    ["un decimal", "1,2", 1.2],
    ["dos decimales con coma", "1,25", 1.25],
    ["varios puntos de miles", "1.234.567", 1234567],
    ["miles y decimales al estilo dominicano", "1,234,567.89", 1234567.89],
    ["negativo", "-45.50", -45.5],
    ["prefijo RD$", "RD$ 450", 450],
    ["prefijo US$", "US$ 12.5", 12.5],
    ["prefijo $", "$ 10", 10],
    ["sufijo DOP", "450 DOP", 450],
    ["espacios duros", "\u00a0RD$\u00a01,500.00", 1500],
  ])("%s: %j → %s", (_n, raw, expected) => {
    expect(parseInvoiceNumber(raw)).toBe(expected);
  });
  it.each([
    ["número de factura FS-0001257", "FS-0001257"],
    ["texto", "abc"],
    ["vacío", ""],
    ["nulo", null],
    ["indefinido", undefined],
    ["guion intermedio", "12-5"],
    ["Infinity", Number.POSITIVE_INFINITY],
    ["NaN", Number.NaN],
    ["objeto", { valor: 5 }],
  ])("basura (%s) da NaN", (_n, raw) => {
    expect(parseInvoiceNumber(raw)).toBeNaN();
  });
  it("«1,250» sin saber el separador se lee al estilo dominicano (1250)", () => {
    expect(parseInvoiceNumber("1,250")).toBe(1250);
  });
  it("«1,250» en archivo con punto decimal son mil doscientos cincuenta", () => {
    expect(parseInvoiceNumber("1,250", ".")).toBe(1250);
  });
  it("«1.250» en archivo con coma decimal son mil doscientos cincuenta", () => {
    expect(parseInvoiceNumber("1.250", ",")).toBe(1250);
  });
  it("«1.250» sin saber el separador es ambiguo", () => {
    expect(parseInvoiceNumber("1.250")).toBeNaN();
  });
  // HALLAZGO (corregido): con la coma decimal declarada, «1,250» no es
  // ambiguo (1.25), pero se rechazaba como si lo fuera. Lo mismo «1.250» con
  // punto decimal. Ahora parseInvoiceNumber respeta el separador declarado
  // (apps/api/src/invoice.ts). Al leer un CSV con «;», donde la coma decimal
  // sólo se deduce, «1,250» sigue rechazándose como ambiguo (R9-facturas-7,
  // tests/invoice.test.ts).
  it("«1,250» en archivo con coma decimal es 1.25", () => {
    expect(parseInvoiceNumber("1,250", ",")).toBe(1.25);
  });
  it("«1.250» en archivo con punto decimal es 1.25", () => {
    expect(parseInvoiceNumber("1.250", ".")).toBe(1.25);
  });
});

// ───────────────────────── password-policy.ts ─────────────────────────

describe("política de contraseñas", () => {
  it.each([
    ["seller", "cashier-six-digits"],
    ["admin", "strong"],
    ["manager", "strong"],
    ["Seller (mayúscula: no es el rol guardado)", "strong"],
  ])("rol %s → %s", (role, policy) => {
    expect(passwordPolicyForRole(role.split(" ")[0])).toBe(policy);
  });
  it.each([
    ["seis dígitos al azar", "482915", true],
    ["con ceros intermedios", "100700", true],
    ["en la lista de triviales", "000000", false],
    ["seis iguales", "777777", false],
    ["ascendente", "345678", false],
    ["ascendente circular", "789012", false],
    ["descendente circular", "210987", false],
    ["bloque de 2 repetido", "909090", false],
    ["bloque de 3 repetido", "135135", false],
    ["cinco dígitos", "48291", false],
    ["siete dígitos", "4829153", false],
    ["con letra", "48a915", false],
    ["dígitos de ancho completo", "４８２９１５", false],
    ["con espacio", "482 15", false],
  ])("PIN de cajero: %s (%s) → %s", (_n, pin, ok) => {
    expect(isNonTrivialCashierPassword(pin)).toBe(ok);
  });
  it.each([
    ["cumple todo con 12 caracteres", "Abcdefgh123!", true],
    ["11 caracteres", "Abcdefg123!", false],
    ["sin mayúscula", "abcdefgh123!", false],
    ["sin minúscula", "ABCDEFGH123!", false],
    ["sin número", "Abcdefghijk!", false],
    ["sin símbolo", "Abcdefgh1234", false],
    ["espacio no cuenta como símbolo", "Abcdefgh 1234", false],
    ["mayúscula acentuada cuenta", "Ábcdefgh123!", true],
    ["signo matemático cuenta como símbolo", "Abcdefgh1234+", true],
    ["más de 128 caracteres", "Aa1!" + "x".repeat(125), false],
    ["más de 72 bytes (límite de bcrypt)", "Á".repeat(37) + "a1!", false],
  ])("contraseña fuerte: %s → %s", (_n, pw, ok) => {
    expect(isStrongPassword(pw)).toBe(ok);
  });
  it("el esquema del cajero acepta un PIN válido y el del admin no", () => {
    expect(passwordSchemaForRole("seller").safeParse("482915").success).toBe(
      true,
    );
    expect(passwordSchemaForRole("admin").safeParse("482915").success).toBe(
      false,
    );
  });
  it("la contraseña temporal vence a los 7 días exactos", () => {
    const now = new Date("2026-12-18T12:00:00.000Z");
    expect(TEMPORARY_PASSWORD_DAYS).toBe(7);
    expect(temporaryPasswordExpiry(now).toISOString()).toBe(
      "2026-12-25T12:00:00.000Z",
    );
  });
  it.each([
    ["no está obligada a cambiarla", false, "2026-12-01T00:00:00Z", false],
    ["sin fecha de vencimiento", true, null, false],
    ["vence justo ahora", true, "2026-12-18T12:00:00Z", true],
    ["venció ayer", true, "2026-12-17T12:00:00Z", true],
    ["vence mañana", true, "2026-12-19T12:00:00Z", false],
  ])("temporal vencida: %s → %s", (_n, must, at, expected) => {
    expect(
      temporaryPasswordExpired(
        {
          mustChangePassword: must as boolean,
          passwordExpiresAt: at ? new Date(at as string) : null,
        },
        new Date("2026-12-18T12:00:00Z"),
      ),
    ).toBe(expected);
  });
  it("la contraseña nueva debe ser distinta de la actual", () => {
    expect(isDifferentPassword("Abcdefgh123!", "Abcdefgh123!")).toBe(false);
    expect(isDifferentPassword("Abcdefgh123!", "abcdefgh123!")).toBe(true);
  });
  it("la temporal generada siempre cumple la política y no usa caracteres confusos", () => {
    for (let i = 0; i < 200; i++) {
      const pw = generateTemporaryPassword();
      expect(pw).toHaveLength(16);
      expect(isStrongPassword(pw)).toBe(true);
      expect(pw).not.toMatch(/[0O1lI"' ]/);
    }
  });
  it("la temporal respeta el largo pedido", () => {
    expect(generateTemporaryPassword(24)).toHaveLength(24);
  });
  it("la temporal de un cajero son 6 dígitos no triviales", () => {
    for (let i = 0; i < 100; i++) {
      const pin = generateTemporaryPasswordForRole("seller");
      expect(pin).toMatch(/^\d{6}$/);
      expect(isNonTrivialCashierPassword(pin)).toBe(true);
    }
  });
  it("la temporal de otro rol es fuerte", () => {
    expect(isStrongPassword(generateTemporaryPasswordForRole("admin"))).toBe(
      true,
    );
  });
});

// ───────────────────────── usd-rate.ts ─────────────────────────

describe("tasa del dólar", () => {
  it("lee la tasa DOP y la redondea a 4 decimales", () => {
    expect(parseUsdRate({ rates: { DOP: 60.123456 } })).toBe(60.1235);
  });
  it("acepta la tasa como texto", () => {
    expect(parseUsdRate({ rates: { DOP: "58.75" } })).toBe(58.75);
  });
  it.each([
    ["sin cuerpo", null],
    ["sin rates", {}],
    ["sin DOP", { rates: { EUR: 0.9 } }],
    ["DOP no numérica", { rates: { DOP: "n/d" } }],
    ["en el límite inferior (20)", { rates: { DOP: 20 } }],
    ["en el límite superior (500)", { rates: { DOP: 500 } }],
    ["negativa", { rates: { DOP: -60 } }],
  ])("tasa inválida (%s) se rechaza", (_n, body) => {
    expect(() => parseUsdRate(body)).toThrow("Tasa USD/DOP inválida.");
  });
  it("justo dentro de los límites se acepta", () => {
    expect(parseUsdRate({ rates: { DOP: 20.0001 } })).toBe(20.0001);
    expect(parseUsdRate({ rates: { DOP: 499.9999 } })).toBe(499.9999);
  });
  it("precio en pesos de un curso de US$ 150 a 60.5", () => {
    expect(usdPrice(150, 60.5)).toBe(9075);
  });
  it("redondea al centavo", () => {
    expect(usdPrice(19.99, 58.75)).toBe(1174.41);
  });
  // HALLAZGO (corregido): usdPrice redondeaba en coma flotante y perdía el
  // medio centavo: 3 × 58.425 = 175.275 daba 175.27, mientras usdToDop
  // (Decimal, mitad hacia arriba), con el que la caja cobra los dólares, da
  // 175.28. Ahora usdPrice usa usdToDop (apps/api/src/usd-rate.ts).
  it("usdPrice coincide con usdToDop en el medio centavo", () => {
    expect(usdToDop(3, 58.425)).toBe(175.28);
    expect(usdPrice(3, 58.425)).toBe(usdToDop(3, 58.425));
  });
});

// ───────────────────────── gv-scope.ts ─────────────────────────

describe("alcance GV", () => {
  it("el prefijo de categoría GV lleva el espacio («GV »)", () => {
    expect(GV_CATEGORY_PREFIX).toBe("GV ");
  });
  it("el filtro Prisma de GV busca la categoría por prefijo sin mayúsculas", () => {
    expect(saleIsGvWhere).toEqual({
      items: {
        some: {
          variant: {
            product: {
              category: { name: { startsWith: "GV ", mode: "insensitive" } },
            },
          },
        },
      },
    });
  });
  it("el filtro «no GV» es la negación exacta del de GV", () => {
    expect(saleNotGvWhere).toEqual({ NOT: saleIsGvWhere });
  });
  it("el SQL de GV usa el mismo prefijo con ILIKE", () => {
    expect(saleIsGvSql().sql).toContain("ILIKE 'GV %'");
    expect(saleIsGvSql().sql).toContain('gi."saleId" = s.id');
  });
  it("el SQL «no GV» niega el de GV", () => {
    expect(saleNotGvSql().sql.trim()).toMatch(/^NOT EXISTS/);
  });
  it("gvTotals: vendido menos devuelto de las ventas GV de la sucursal", async () => {
    const calls: any[] = [];
    const db = {
      sale: {
        aggregate: async (q: any) => {
          calls.push(["sale", q]);
          return { _sum: { total: "1500.50" }, _count: 3 };
        },
      },
      saleReturn: {
        aggregate: async (q: any) => {
          calls.push(["return", q]);
          return { _sum: { total: "200.25" } };
        },
      },
    } as any;
    const range = {
      gte: new Date("2026-11-01T04:00:00Z"),
      lte: new Date("2026-12-01T03:59:59.999Z"),
    };
    const out = await gvTotals(db, { branchId: "main" } as any, range);
    expect(out).toEqual({ total: 1300.25, count: 3 });
    expect(calls[0][1].where).toMatchObject({
      branchId: "main",
      status: "completed",
      createdAt: range,
      items: saleIsGvWhere.items,
    });
    expect(calls[1][1].where.sale.items).toEqual(saleIsGvWhere.items);
  });
  it("gvTotals sin ventas da cero", async () => {
    const db = {
      sale: { aggregate: async () => ({ _sum: { total: null }, _count: 0 }) },
      saleReturn: { aggregate: async () => ({ _sum: { total: null } }) },
    } as any;
    expect(
      await gvTotals(db, { branchId: "main" } as any, {
        gte: new Date("2026-11-01T04:00:00Z"),
        lte: new Date("2026-11-02T04:00:00Z"),
      }),
    ).toEqual({ total: 0, count: 0 });
  });
});

// ───────────────────────── inventory-import-core.ts ─────────────────────────

describe("parseNumber (importador de inventario)", () => {
  it.each([
    ["celda numérica", 1500, 1500],
    ["celda vacía", null, 0],
    ["texto vacío", "   ", 0],
    ["entero en texto", "1500", 1500],
    ["negativo", "-3", -3],
    ["decimal con coma", "1,5", 1.5],
    ["decimal con punto", "1.5", 1.5],
    ["miles con punto y decimal con coma", "1.250,50", 1250.5],
    ["miles con coma y decimal con punto", "1,250.50", 1250.5],
    ["prefijo RD$", "RD$ 1,250.50", 1250.5],
    ["prefijo $", "$45", 45],
    ["más de 3 decimales", "12345.6789", 12345.6789],
    ["resultado de fórmula", { formula: "A1*2", result: 84 }, 84],
    ["texto enriquecido", { richText: [{ text: "1" }, { text: "2" }] }, 12],
    ["hipervínculo con número", { text: "7", hyperlink: "http://x" }, 7],
  ])("%s → %s", (_n, cell, expected) => {
    expect(parseNumber(cell as any)).toBe(expected);
  });
  it.each([
    ["miles ambiguo con coma", "1,250", /ambiguo/],
    ["miles ambiguo con punto", "1.250", /ambiguo/],
    ["agrupación mal formada", "12,50.5", /número no válido/],
    ["dos puntos decimales", "1.2.3", /número no válido/],
    ["letras", "doce", /número no válido/],
    ["prefijo US$ no admitido", "US$ 10", /número no válido/],
    ["error de Excel", { error: "#N/A" }, /el error #N\/A/],
    [
      "fórmula sin calcular",
      { formula: "A1*2" },
      /fórmula sin valor calculado/,
    ],
    ["objeto desconocido", { foo: 1 }, /no se puede leer/],
  ])("%s → mensaje, nunca un número inventado", (_n, cell, msg) => {
    const out = parseNumber(cell as any);
    expect(typeof out).toBe("string");
    expect(out).toMatch(msg);
  });
});

describe("reglas del importador de inventario", () => {
  const row = (over: Partial<Row> = {}): Row => ({
    id: "1001",
    ref: null,
    name: "Whey Gold - Optimum - 5 lb",
    barcode: null,
    category: "Suplementos",
    qty: 10,
    cost: 50,
    price: 100,
    ...over,
  });

  it("checkCodes: sin repetidos no hay problemas", () => {
    expect(
      checkCodes([row(), row({ id: "1002", ref: "R2", barcode: "750100" })]),
    ).toEqual([]);
  });
  it("checkCodes: ID repetido sin distinguir mayúsculas", () => {
    expect(checkCodes([row({ id: "ab1" }), row({ id: "AB1" })])).toEqual([
      "el ID ab1 está repetido 2 veces",
    ]);
  });
  it("checkCodes: el mismo código de barras en dos filas", () => {
    expect(
      checkCodes([
        row({ id: "1", barcode: "750" }),
        row({ id: "2", barcode: "750" }),
      ]),
    ).toEqual(["el código 750 aparece en los IDs 1, 2"]);
  });
  it("checkCodes: una referencia igual al ID de otra fila", () => {
    expect(checkCodes([row({ id: "1" }), row({ id: "2", ref: "1" })])).toEqual([
      "el código 1 de la fila 2 es el ID de otra fila",
    ]);
  });
  it("checkCodes: la referencia igual a su propio ID no es problema", () => {
    expect(checkCodes([row({ id: "1", ref: "1" })])).toEqual([]);
  });
  it("checkCodesDetailed informa la fila del Excel", () => {
    expect(
      checkCodesDetailed([
        row({ id: "X", line: 2 }),
        row({ id: "x", line: 9 }),
      ]),
    ).toEqual([{ message: "el ID x está repetido 2 veces", row: 2 }]);
  });
  it("brandOf toma la marca del formato «Producto - Marca - Presentación»", () => {
    expect(brandOf(row())).toBe("Optimum");
  });
  it("brandOf sólo aplica a Suplementos", () => {
    expect(brandOf(row({ category: "Ropa deportiva" }))).toBe("");
  });
  it("brandOf con menos de tres partes no inventa marca", () => {
    expect(brandOf(row({ name: "Creatina - 300 g" }))).toBe("");
  });
  it("marginOf: (precio − costo) ÷ precio, sin restar ITBIS", () => {
    expect(marginOf(row({ price: 100, cost: 80 }))).toBeCloseTo(0.2, 10);
  });
  it("marginOf sin precio es −1", () => {
    expect(marginOf(row({ price: 0 }))).toBe(-1);
  });
  it.each([
    [100, 50, false, false],
    [0, 50, true, false],
    [100, 0, true, false],
    [50, 50, false, true],
    [40, 50, false, true],
  ])(
    "precio %s, costo %s: sin datos=%s, precio≤costo=%s",
    (price, cost, lacks, atOrBelow) => {
      expect(lacksCommercialData({ price, cost })).toBe(lacks);
      expect(priceAtOrBelowCost({ price, cost })).toBe(atOrBelow);
    },
  );
  it("activeForImport: sin política, precio bajo costo sigue activo", () => {
    expect(activeForImport({ price: 40, cost: 50 })).toBe(true);
  });
  it("activeForImport: con política segura, precio bajo costo queda inactivo", () => {
    expect(activeForImport({ price: 40, cost: 50 }, true)).toBe(false);
  });
  it("activeForImport: sin costo siempre queda inactivo", () => {
    expect(activeForImport({ price: 100, cost: 0 })).toBe(false);
  });
  it("reviewOf: fila sana no tiene notas", () => {
    expect(reviewOf(row())).toEqual([]);
  });
  it("reviewOf: sin precio, sin costo y sin existencia", () => {
    expect(reviewOf(row({ price: 0, cost: 0, qty: 0 }))).toEqual([
      "sin precio (queda inactivo)",
      "sin costo (queda inactivo)",
      "sin existencia",
    ]);
  });
  it("reviewOf: margen bajo con porcentaje redondeado", () => {
    expect(reviewOf(row({ price: 100, cost: 88 }))).toEqual([
      "margen bajo (12%)",
    ]);
  });
  it("reviewOf: precio igual al costo, con la política lo dice", () => {
    expect(reviewOf(row({ price: 50, cost: 50 }), true)).toEqual([
      "precio igual o menor al costo (queda inactivo por política segura)",
    ]);
  });
});

// ---------------------------------------------------------------------------
// Catálogo público: notas de carga internas (auditoría 18-dic). En vivo se
// veían descripciones como «Código anterior 2829 · cargado del Excel tenis_3
// (16-oct)». Con el filtro, esa descripción no sale; el producto sí.
import { hasInternalText as catalogInternal } from "../apps/api/src/public-catalog-core";
describe("Catálogo público · notas de carga internas", () => {
  it.each([
    "Código anterior 2829 · cargado del Excel tenis_3 (16-oct)",
    "Codigo anterior 2913",
    "Creado del conteo de maquillaje 14-oct. ",
    "cargada del inventario viejo",
    "Lista en EXCEL",
  ])("se detecta como interna: %s", (t) => {
    expect(catalogInternal(t)).toBe(true);
  });
  it.each([
    "Excelente para recuperación muscular",
    "Proteína de suero sabor vainilla, 5 lb",
    "Polvo compacto de acabado mate",
    "Cargador portátil incluido",
  ])("texto normal no se filtra: %s", (t) => {
    expect(catalogInternal(t)).toBe(false);
  });
});
