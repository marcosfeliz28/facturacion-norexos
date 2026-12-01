// 29-nov: lote «030» del verifón se trataba como SIN LOTE (cajera bloqueada).
import { describe, expect, it } from "vitest";
import { isNoBatch } from "../apps/api/src/cash";

const REAL = ["030", "30", "100", "300", "001", "12", "A7", "4081234"];
const JUNK = [
  "0",
  "00",
  "xx",
  "x",
  "11",
  "-",
  ".",
  "SIN LOTE",
  "N/A",
  "S/L",
  "no hay",
  "Null",
];

describe("isNoBatch", () => {
  for (const real of REAL)
    it(`«${real}» es un lote real`, () => expect(isNoBatch(real)).toBe(false));
  for (const junk of JUNK)
    it(`«${junk}» cuenta como SIN LOTE`, () =>
      expect(isNoBatch(junk)).toBe(true));
});
