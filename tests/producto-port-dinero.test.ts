import { describe, expect, it } from "vitest";
import {
  d,
  formatMoney,
  money,
  splitCents,
  usdToDop,
} from "../packages/shared/src/index";
import { parseInvoiceNumber } from "../apps/api/src/invoice";
import { dateRange } from "../apps/api/src/reports";
import { usdPrice } from "../apps/api/src/usd-rate";
import { safeErrorSummary } from "../apps/api/src/safe-log";

// Arreglos de dinero de la auditoría del 18-dic, portados al producto. Sin
// base de datos; lo de caja va en producto-port-dinero-postgres.test.ts.

describe("splitCents: ninguna parte sale del total", () => {
  const str = (x: { toString(): string }) => x.toString();
  it("0.04 entre 6 ya no deja una parte negativa", () => {
    const shares = splitCents(0.04, [1, 1, 1, 1, 1, 1]);
    expect(shares.map(str)).toEqual(["0", "0", "0.01", "0.01", "0.01", "0.01"]);
  });
  it("con total negativo todas las partes quedan entre el total y 0", () => {
    const shares = splitCents(-0.04, [1, 1, 1, 1, 1, 1]);
    expect(shares.reduce((s, x) => s.plus(x), d(0)).toNumber()).toBe(-0.04);
    for (const x of shares) expect(x.lte(0) && x.gte(-0.04)).toBe(true);
  });
  it("un reparto normal no cambia un centavo", () => {
    expect(splitCents(100, [1, 2]).map(str)).toEqual(["33.33", "66.67"]);
  });
  it("propiedad: con totales pequeños y muchas partes, todo queda en [0, total]", () => {
    let seed = 404;
    const rnd = () => (seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31;
    const int = (a: number, b: number) => a + Math.floor(rnd() * (b - a + 1));
    for (let n = 0; n < 300; n++) {
      const total = int(0, 30) / 100;
      const weights = Array.from({ length: int(1, 12) }, () =>
        rnd() < 0.2 ? 0 : int(1, 5),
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

describe("money y la tasa del dólar", () => {
  it("un cero redondeado no se imprime como «RD$ -0.00»", () => {
    expect(Object.is(money(-0.004), 0)).toBe(true);
    expect(formatMoney(money(-0.004))).not.toContain("-");
  });
  it("usdPrice redondea igual que la caja (3 × 58.425 = 175.28)", () => {
    expect(usdToDop(3, 58.425)).toBe(175.28);
    expect(usdPrice(3, 58.425)).toBe(175.28);
  });
});

describe("parseInvoiceNumber con el separador declarado", () => {
  it("«1,250» con coma decimal es 1.25", () =>
    expect(parseInvoiceNumber("1,250", ",")).toBe(1.25));
  it("«1.250» con punto decimal es 1.25", () =>
    expect(parseInvoiceNumber("1.250", ".")).toBe(1.25));
  it("«1,250» con punto decimal sigue siendo mil doscientos cincuenta", () =>
    expect(parseInvoiceNumber("1,250", ".")).toBe(1250));
  it("«1.250» sin separador declarado sigue siendo ambiguo", () =>
    expect(parseInvoiceNumber("1.250")).toBeNaN());
});

describe("dateRange de los reportes", () => {
  it("un día que no existe (30 de febrero) se rechaza", () => {
    expect(() => dateRange({ from: "2026-02-30", to: "2026-03-05" })).toThrow(
      "Rango de fechas inválido.",
    );
  });
  it("una hora sin zona se lee en hora de Santo Domingo", () => {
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
  it("fecha sola y fecha con zona siguen igual", () => {
    expect(dateRange({ from: "2026-11-19", to: "2026-11-19" }).gte).toEqual(
      new Date("2026-11-19T04:00:00.000Z"),
    );
    expect(
      dateRange({ from: "2026-11-19T00:00:00Z", to: "2026-11-19T01:00:00Z" })
        .gte,
    ).toEqual(new Date("2026-11-19T00:00:00.000Z"));
  });
});

describe("registro seguro de errores", () => {
  it("de un error de Prisma sólo quedan el tipo y el código", () => {
    const e = Object.assign(new Error("valor «Ana 8091234567»"), {
      name: "PrismaClientKnownRequestError",
      code: "P2002",
    });
    expect(safeErrorSummary(e)).toBe("PrismaClientKnownRequestError · P2002");
  });
  it("de otros errores, una línea sin correos ni números largos", () => {
    expect(
      safeErrorSummary(new Error("falló ana@x.com 8091234567\ndetalle")),
    ).toBe("Error · falló [correo] [número]");
  });
});
