// Antirrobo (hallazgos 5, 19, 22, 24 y 27 de QA nube, 22-nov): pruebas contra
// PostgreSQL real con la app Nest. Producto, empresa con administradora.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { startProductApp } from "./setup/product-pg-app";

let t: Awaited<ReturnType<typeof startProductApp>>;
beforeAll(async () => {
  t = await startProductApp("nexora_antirrobo");
}, 180_000);
afterAll(async () => {
  await t?.stop();
});

describe("Hallazgo 5 · rótulo del estado de resultados", () => {
  it("la ganancia bruta dice «con ITBIS − costo» (la fórmula no cambia)", async () => {
    const day = new Date().toLocaleDateString("en-CA", {
      timeZone: "America/Santo_Domingo",
    });
    const r = await t.get(`/reports/income-statement?from=${day}&to=${day}`);
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    const row = r.body.rows.find((x: any) =>
      String(x.Concepto).startsWith("Ganancia bruta"),
    );
    expect(row.Concepto).toBe("Ganancia bruta (ventas con ITBIS − costo)");
  });
});
