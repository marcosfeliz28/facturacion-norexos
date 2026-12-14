import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { needsOwnCode } from "../apps/web/src/ScanAssign";
describe("pistola: asignar códigos", () => {
  it("pide código solo si falta o es igual al SKU", () => {
    expect(needsOwnCode({ sku: "A1", barcode: "a1 " })).toBe(true);
    expect(needsOwnCode({ sku: "A1", barcode: "" })).toBe(true);
    expect(needsOwnCode({ sku: "A1", barcode: "7501234567890" })).toBe(false);
  });
  it("guarda con el PATCH existente y solo envía el código", () => {
    const src = readFileSync("apps/web/src/ScanAssign.tsx", "utf8");
    expect(src).toContain('"/variants/" + current.v.id, { barcode: value }, "PATCH"');
    expect(src).not.toMatch(/price|costAvg|stock:/);
  });
});
