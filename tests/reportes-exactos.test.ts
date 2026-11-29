import { describe, expect, it } from "vitest";
import { num, pct } from "../apps/api/src/reportes/base";
import { limpiaPdf, renderPdf } from "../apps/api/src/reportes/export-pdf";

describe("redondeo exacto de los reportes", () => {
  it("mitad hacia arriba en centavos, sin errores de flotante", () => {
    expect(num("3816.835")).toBe(3816.84);
    expect(num("1212.505")).toBe(1212.51);
    expect(num("2450.095")).toBe(2450.1);
    expect(num(0.1 + 0.2)).toBe(0.3);
    expect(num(null)).toBe(0);
    expect(num("basura")).toBe(0);
    expect(num("1.005")).toBe(1.01);
  });
  it("porcentajes a una décima, igual para positivos y negativos", () => {
    expect(pct(3.75, 100)).toBe(3.8);
    expect(pct(-3.75, 100)).toBe(-3.8);
    expect(pct(1, 0)).toBe(0);
    expect(pct(50, 200)).toBe(25);
  });
});

describe("texto del PDF", () => {
  it("cambia lo que Helvetica no dibuja y conserva acentos y ñ", () => {
    expect(limpiaPdf("(200 − 150) ÷ 200")).toBe("(200 - 150) / 200");
    expect(limpiaPdf("Casa↔Tienda")).toBe("Casa<->Tienda");
    expect(limpiaPdf("Té verde ñandú 😀")).toBe("Té verde ñandú ");
    expect(limpiaPdf("RD$ 1,250.00 – “ok”")).toBe("RD$ 1,250.00 – “ok”");
  });
});

describe("PDF de un reporte", () => {
  const modelo = (filas: any[]): any => ({
    nombre: "t",
    titulo: "Formas de pago − prueba",
    negocio: "Tienda",
    desde: "2026-11-01",
    hasta: "2026-11-24",
    generadoPor: "QA",
    emitido: "24-nov",
    guia: { que: "", como: "", columnas: {}, ejemplo: "" },
    resumen: "",
    cifras: [],
    grafica: null,
    secciones: [
      {
        titulo: "Detalle",
        columnas: [
          { clave: "Nombre", etiqueta: "Nombre", formato: "texto" },
          ...[
            "Efectivo",
            "Tarjeta",
            "Transferencia",
            "Otros",
            "Total",
            "Extra",
          ].map((c) => ({ clave: c, etiqueta: c, formato: "moneda" })),
        ],
        filas,
        totales: null,
      },
    ],
  });
  it("las cifras grandes salen completas, no «RD$...»", async () => {
    const f = {
      Nombre: "Producto con un nombre bastante largo para la columna",
      Efectivo: 2234160368.34,
      Tarjeta: 1234567890.12,
      Transferencia: 998877665.44,
      Otros: -47300,
      Total: 4420000000.9,
      Extra: 1234567.89,
    };
    const buf = await renderPdf(modelo([f, f, f]), { comprimir: false });
    const texto = buf.toString("latin1");
    expect(texto.startsWith("%PDF")).toBe(true);
    expect(texto).not.toContain("RD$...");
    expect(texto).not.toMatch(/undefined|NaN|\[object/);
  });
});
