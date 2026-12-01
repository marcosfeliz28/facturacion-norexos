// 30-nov: corrección del lote del verifón de una caja ya cerrada (la cajera
// escribió «029» en vez de «030»). Parte pura: validación del cuerpo y la
// clave con la que se detecta un lote repetido entre cajas.
import { describe, expect, it } from "vitest";
import { batchKey, cashBatchCorrectionSchema } from "../apps/api/src/cash";

const ok = {
  batchNumber: "030",
  reason: "La cajera escribió 029 y el voucher dice 030",
};

describe("cashBatchCorrectionSchema", () => {
  it("acepta lote y motivo válidos y recorta espacios", () => {
    const r = cashBatchCorrectionSchema.parse({
      ...ok,
      batchNumber: "  030 ",
    });
    expect(r.batchNumber).toBe("030");
    expect(r.managerPin).toBeUndefined();
  });
  it("el motivo exige 10 letras sin contar espacios (como SIN LOTE)", () => {
    expect(
      cashBatchCorrectionSchema.safeParse({ ...ok, reason: "ab cd ef gh" })
        .success,
    ).toBe(false);
    expect(
      cashBatchCorrectionSchema.safeParse({ ...ok, reason: "          x" })
        .success,
    ).toBe(false);
    expect(
      cashBatchCorrectionSchema.safeParse({ ...ok, reason: "abcdefghij" })
        .success,
    ).toBe(true);
  });
  it("rechaza lote vacío, demasiado largo o ausente", () => {
    for (const batchNumber of ["", "   ", "x".repeat(41), undefined])
      expect(
        cashBatchCorrectionSchema.safeParse({ ...ok, batchNumber }).success,
      ).toBe(false);
  });
  it("el PIN, si viene, son 4 a 6 dígitos", () => {
    expect(
      cashBatchCorrectionSchema.safeParse({ ...ok, managerPin: "482913" })
        .success,
    ).toBe(true);
    for (const managerPin of ["12", "12345678", "abcd"])
      expect(
        cashBatchCorrectionSchema.safeParse({ ...ok, managerPin }).success,
      ).toBe(false);
  });
  it("ignora campos de más (no se puede colar un monto)", () => {
    const r = cashBatchCorrectionSchema.parse({ ...ok, countedCash: 5 });
    expect(Object.keys(r)).not.toContain("countedCash");
  });
});

describe("batchKey", () => {
  it("normaliza espacios, guiones, puntos y mayúsculas", () => {
    expect(batchKey(" 0-30 ")).toBe("030");
    expect(batchKey("a.7")).toBe("a7");
    expect(batchKey("A 7")).toBe(batchKey("a7"));
  });
  it("«030» y «30» siguen siendo lotes distintos", () => {
    expect(batchKey("030")).not.toBe(batchKey("30"));
  });
});
