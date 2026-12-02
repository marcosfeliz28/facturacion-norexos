// INC: cálculo puro de los incentivos por cajera (sin base de datos). La
// integración por rol, la idempotencia offline y el cierre de mes están en
// tests/incentives-api.test.ts.
import { describe, expect, it, vi } from "vitest";
import { saleSchema } from "../packages/shared/src/index";
import {
  businessMonth,
  defaultIncentiveRate,
  effectiveRate,
  incentivePriceOf,
  LOW_PRICE_MAX,
  LOW_PRICE_RATE,
  firstOpenPeriod,
  incentiveAmount,
  nextMonth,
  normalizeCategoryName,
  rateFor,
  reversalAmount,
  summarize,
  WHOLESALE_FACTOR,
  type EntryLike,
} from "../apps/api/src/incentives";
import { renderSale, type SaleView } from "../apps/api/src/notifications";

describe("tarifas por categoría", () => {
  it("por defecto: Suplementos 50, Fajas 50, Maquillaje 25 y las demás 0", () => {
    expect(defaultIncentiveRate("Suplementos")).toBe(50);
    expect(defaultIncentiveRate("Fajas")).toBe(50);
    expect(defaultIncentiveRate("Maquillaje")).toBe(25);
    expect(defaultIncentiveRate("Ropa deportiva")).toBe(0);
    expect(defaultIncentiveRate("Accesorios de gym")).toBe(0);
  });
  it("el nombre se compara sin mayúsculas, acentos ni espacios de más", () => {
    expect(normalizeCategoryName("  MÁQUILLAJE ")).toBe("maquillaje");
    expect(defaultIncentiveRate("SUPLEMENTOS")).toBe(50);
    expect(defaultIncentiveRate("suplementos ")).toBe(50);
    expect(defaultIncentiveRate("Máquillaje")).toBe(25);
    expect(defaultIncentiveRate("faja")).toBe(50);
    // W9 (I01): la forma en singular de cada categoría paga lo mismo.
    expect(defaultIncentiveRate("suplemento")).toBe(50);
    expect(defaultIncentiveRate("Suplemento ")).toBe(50);
    expect(defaultIncentiveRate("maquillaje")).toBe(25);
    expect(defaultIncentiveRate("Suplementos deportivos")).toBe(0);
  });
  it("la tarifa configurada manda, también si es 0", () => {
    const fajas = { id: "f", name: "Fajas" };
    expect(rateFor(fajas, [])).toBe(50);
    expect(rateFor(fajas, [{ categoryId: "f", amount: "35.50" }])).toBe(35.5);
    expect(rateFor(fajas, [{ categoryId: "f", amount: 0 }])).toBe(0);
    expect(rateFor(fajas, [{ categoryId: "otra", amount: 10 }])).toBe(50);
  });
});

describe("monto por línea", () => {
  it("cantidad × tarifa", () => {
    expect(incentiveAmount(3, 50, false)).toBe(150);
    expect(incentiveAmount(1, 25, false)).toBe(25);
    expect(incentiveAmount(2, 0, false)).toBe(0);
  });
  it("«Venta al por mayor» paga la mitad", () => {
    expect(WHOLESALE_FACTOR).toBe(0.5);
    expect(incentiveAmount(3, 50, true)).toBe(75);
    expect(incentiveAmount(1, 25, true)).toBe(12.5);
  });
  it("redondea a 2 decimales (mitad hacia arriba)", () => {
    expect(incentiveAmount(0.333, 25, true)).toBe(4.16); // 4.1625
    expect(incentiveAmount(0.001, 5, false)).toBe(0.01); // 0.005
    expect(incentiveAmount("1.5", "33.33", false)).toBe(50); // 49.995
    expect(incentiveAmount(0.003, 1, true)).toBe(0); // 0.0015
  });
});

describe("reversos proporcionales", () => {
  it("devolución parcial: por unidades devueltas", () => {
    expect(reversalAmount(150, 3, 0, 1)).toBe(-50);
    expect(reversalAmount(75, 3, 0, 2)).toBe(-50);
  });
  it("devoluciones de a una unidad suman exactamente lo ganado", () => {
    const parts = [0, 1, 2].map((before) => reversalAmount(100, 3, before, 1));
    expect(parts).toEqual([-33.33, -33.34, -33.33]);
    expect(parts.reduce((a, b) => a + b, 0)).toBeCloseTo(-100, 10);
  });
  it("devolución total = todo lo ganado; nada si no ganó", () => {
    expect(reversalAmount(4.16, 0.333, 0, 0.333)).toBe(-4.16);
    expect(reversalAmount(0, 2, 0, 1)).toBe(0);
  });
});

describe("meses (America/Santo_Domingo)", () => {
  it("el límite del mes es la medianoche de Santo Domingo, no la UTC", () => {
    expect(businessMonth(new Date("2026-11-01T03:59:59Z"))).toBe("2026-10");
    expect(businessMonth(new Date("2026-11-01T04:00:00Z"))).toBe("2026-11");
    expect(businessMonth(new Date("2027-01-01T03:00:00Z"))).toBe("2026-12");
  });
  it("un mes cerrado manda lo tardío al siguiente mes abierto", () => {
    expect(nextMonth("2026-12")).toBe("2027-01");
    expect(nextMonth("2026-09")).toBe("2026-10");
    expect(firstOpenPeriod("2026-10", [])).toBe("2026-10");
    expect(firstOpenPeriod("2026-10", ["2026-10", "2026-11"])).toBe("2026-12");
    expect(firstOpenPeriod("2026-10", ["2026-09", "2026-11"])).toBe("2026-10");
  });
});

const entry = (over: Partial<EntryLike>): EntryLike => ({
  kind: "sale",
  saleId: "s1",
  userId: "ana",
  categoryName: "Suplementos",
  qty: 1,
  amount: 50,
  wholesale: false,
  period: "2026-10",
  originPeriod: "2026-10",
  note: null,
  ...over,
});

describe("cuadre mensual por cajera", () => {
  it("W9 (I04): un neto exactamente 0 no es negativo; menos de 0 sí", () => {
    const [zero] = summarize([
      entry({ qty: 1, amount: 50 }),
      entry({ kind: "return", qty: -1, amount: -50 }),
    ]);
    expect(zero.net).toBe(0);
    expect(zero.negative).toBe(false);
    const [below] = summarize([
      entry({ qty: 1, amount: 50 }),
      entry({ kind: "return", qty: -1, amount: -50.01 }),
    ]);
    expect(below.net).toBe(-0.01);
    expect(below.negative).toBe(true);
    const [above] = summarize([entry({ qty: 1, amount: 0.01 })]);
    expect(above.negative).toBe(false);
  });

  it("venta con categorías mezcladas: unidades y bruto por persona", () => {
    const [ana] = summarize([
      entry({ qty: 2, amount: 100 }),
      entry({ categoryName: "Fajas", qty: 1, amount: 50 }),
      entry({ categoryName: "Maquillaje", qty: 1, amount: 25 }),
      entry({ categoryName: "Ropa deportiva", qty: 1, amount: 0 }),
    ]);
    expect(ana.gross).toBe(175);
    expect(ana.net).toBe(175);
    expect(ana.salesCount).toBe(1);
    expect(ana.units).toEqual([
      { category: "Fajas", sold: 1, returned: 0 },
      { category: "Maquillaje", sold: 1, returned: 0 },
      { category: "Ropa deportiva", sold: 1, returned: 0 },
      { category: "Suplementos", sold: 2, returned: 0 },
    ]);
  });
  it("separa cajeras, cuenta mayoristas, descuentos y lo que está por cobrar", () => {
    const rows = summarize(
      [
        entry({ qty: 2, amount: 100 }),
        entry({ saleId: "s2", wholesale: true, qty: 2, amount: 50 }),
        entry({ kind: "return", qty: -1, amount: -50 }),
        entry({ userId: "luz", saleId: "s3", amount: 50 }),
      ],
      new Set(["s2"]),
    );
    const ana = rows.find((r) => r.userId === "ana")!;
    const luz = rows.find((r) => r.userId === "luz")!;
    expect(ana).toMatchObject({
      salesCount: 2,
      wholesaleSales: 1,
      gross: 150,
      deductions: -50,
      net: 100,
      pendingCollection: 50,
      negative: false,
    });
    expect(ana.units).toEqual([
      { category: "Suplementos", sold: 4, returned: 1 },
    ]);
    expect(luz.net).toBe(50);
  });
  it("un reverso de un mes anterior se descuenta en el mes en que ocurre y se muestra", () => {
    const [ana] = summarize([
      entry({ amount: 25, categoryName: "Maquillaje" }),
      entry({
        kind: "void",
        saleId: "vieja",
        qty: -2,
        amount: -100,
        originPeriod: "2026-09",
        note: "Anulación de una venta de 2026-09: se descuenta en 2026-10.",
      }),
    ]);
    expect(ana.net).toBe(-75);
    expect(ana.negative).toBe(true);
    expect(ana.priorDeductions).toBe(-100);
    expect(ana.lateEntries).toBe(1);
  });
});

describe("venta: la marca mayorista viaja sin romper ventas anteriores", () => {
  const base = {
    offlineUuid: "7f0b2c51-3c8b-4a4e-9a55-0d9b3f6f1d10",
    cashSessionId: "0a3b2c51-3c8b-4a4e-9a55-0d9b3f6f1d10",
    items: [{ variantId: "1a3b2c51-3c8b-4a4e-9a55-0d9b3f6f1d10", qty: 1 }],
    payments: [{ method: "cash", amount: 100 }],
  };
  it("se conserva al validar y no aparece si no se envía", () => {
    expect(saleSchema.parse({ ...base, wholesale: true }).wholesale).toBe(true);
    // Sin valor por defecto: la huella (requestHash) de una venta offline
    // guardada antes de esta función no cambia.
    expect("wholesale" in saleSchema.parse(base)).toBe(false);
    expect(() => saleSchema.parse({ ...base, wholesale: "sí" })).toThrow();
  });
});

describe("aviso de Telegram (sólo administración)", () => {
  const view: SaleView = {
    number: "FS-0000001",
    createdAt: new Date("2026-10-09T19:05:00Z"),
    register: "Caja 1",
    cashier: "Ana",
    payments: [{ method: "cash", amount: 100 }],
    items: [{ name: "Proteína", qty: 1 }],
    total: 100,
    taxTotal: 0,
    taxIncluded: true,
    creditBalance: 0,
  };
  it("dice si fue al por mayor y el incentivo", () => {
    const text = renderSale({ ...view, wholesale: true, incentive: 25 });
    expect(text).toContain("Venta al por mayor (incentivo a la mitad)");
    expect(text).toContain("Incentivo: RD$ 25.00");
  });
  it("sin marca ni incentivo el aviso queda como antes", () => {
    expect(renderSale(view)).not.toMatch(/mayor|Incentivo/);
    expect(renderSale({ ...view, wholesale: false, incentive: 0 })).toBe(
      renderSale(view),
    );
  });
});

describe("regla de precio bajo (2-dic-2026): <= RD$ 350 paga 17.50 por unidad", () => {
  it("350 entra y 350.01 no; el precio se usa tal cual (con ITBIS)", () => {
    expect(LOW_PRICE_MAX).toBe(350);
    expect(LOW_PRICE_RATE).toBe(17.5);
    expect(effectiveRate(50, 350)).toBe(17.5);
    expect(effectiveRate(50, "350.00")).toBe(17.5);
    expect(effectiveRate(50, "350.01")).toBe(50);
    // Interruptor: con INCENTIVE_LOW_PRICE_RULE=off vale siempre la categoría.
    vi.stubEnv("INCENTIVE_LOW_PRICE_RULE", "off");
    expect(effectiveRate(50, 100)).toBe(50);
    vi.unstubAllEnvs();
    expect(effectiveRate(50, 100)).toBe(17.5);
    // Sin precio legible no hay regla de precio bajo: vale la categoría.
    expect(effectiveRate(50, undefined)).toBe(50);
    expect(effectiveRate(50, null)).toBe(50);
    expect(effectiveRate(50, "abc")).toBe(50);
    expect(effectiveRate(25, 349.99)).toBe(17.5);
    expect(effectiveRate(25, 450)).toBe(25);
  });
  it("categoría con tarifa 0 sigue en 0 (GV, Accesorios)", () => {
    expect(effectiveRate(0, 100)).toBe(0);
    expect(effectiveRate(0, 350)).toBe(0);
  });
  it("mide el precio de lista de la línea (unitPrice), antes del descuento", () => {
    expect(
      incentivePriceOf({
        unitPrice: "400.00",
        discount: "30",
      } as any).toNumber(),
    ).toBe(400);
    expect(
      effectiveRate(50, incentivePriceOf({ unitPrice: "400.00" }).toString()),
    ).toBe(50);
  });
  it("mayorista paga la mitad de 17.50 = 8.75 por unidad", () => {
    expect(incentiveAmount(1, effectiveRate(50, 250), true)).toBe(8.75);
    expect(incentiveAmount(3, effectiveRate(50, 250), true)).toBe(26.25);
    expect(incentiveAmount(3, effectiveRate(50, 250), false)).toBe(52.5);
  });
  it("venta mixta: líneas baratas y caras en la misma venta", () => {
    const total = [
      incentiveAmount(2, effectiveRate(50, 350), false), // 35
      incentiveAmount(1, effectiveRate(50, 350.01), false), // 50
      incentiveAmount(4, effectiveRate(0, 100), false), // 0
      incentiveAmount(2, effectiveRate(25, 200), false), // 35
    ].reduce((a, b) => a + b, 0);
    expect(total).toBe(120);
  });
  it("devolución parcial descuenta con la tarifa guardada (17.50, no 50)", () => {
    const earned = incentiveAmount(3, effectiveRate(50, 250), false); // 52.5
    expect(reversalAmount(earned, 3, 0, 1)).toBe(-17.5);
    expect(reversalAmount(earned, 3, 1, 2)).toBe(-35);
    const wholesale = incentiveAmount(3, effectiveRate(50, 250), true); // 26.25
    expect(reversalAmount(wholesale, 3, 0, 1)).toBe(-8.75);
  });
  it("anulación descuenta todo lo acreditado de la línea", () => {
    const earned = incentiveAmount(3, effectiveRate(50, 250), false);
    expect(reversalAmount(earned, 3, 0, 3)).toBe(-52.5);
    const [row] = summarize([
      entry({ qty: 3, amount: 52.5 }),
      entry({ kind: "void", qty: -3, amount: -52.5 }),
    ]);
    expect(row.net).toBe(0);
  });
  it("cobro de crédito: fracción cobrada × incentivo de unidades no devueltas", () => {
    const exact = (qty: number, ret: number) =>
      incentiveAmount(qty - ret, effectiveRate(50, 250), false);
    // 4 uds a 17.50 = 70; 1 devuelta -> 52.5; cobrado 40 % -> 21; luego 100 % -> 31.5 en total.
    expect(exact(4, 1) * 0.4).toBeCloseTo(21, 10);
    expect(exact(4, 1) * 1 - exact(4, 1) * 0.4).toBeCloseTo(31.5, 10);
  });
});
