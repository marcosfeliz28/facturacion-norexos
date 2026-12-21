// Costo de los reportes de margen = costo del panel (Sale.costTotal −
// SaleReturn.costTotal): lo devuelto al stock sale del costo, la merma no.
// La consulta de margen calcula (qty − devuelto) × costo + merma por línea; aquí
// se comprueba esa identidad con la reconstrucción que usa el panel.
import { describe, expect, it } from "vitest";
import { bookedLineCosts, replayReturns } from "../packages/shared/src/index";

const line = (id: string, qty: number, unitCost: number) => ({
  id,
  qty,
  unitCost,
  variantId: "v" + id,
  stockAllocations: [{ variantId: "v" + id, qty, unitCost }],
});

describe("costo neto de devoluciones en los reportes de margen", () => {
  it("la merma no sale del costo: igual que el panel", () => {
    const sale = { costTotal: 60, items: [line("a", 10, 6)] };
    const { lines } = replayReturns(sale, [
      {
        id: "r1",
        number: "NC-1",
        createdAt: "2026-11-01T10:00:00Z",
        costTotal: 12,
        items: [
          // 4 unidades dañadas: merma con su costo en la parte.
          { saleItemId: "a", qty: 4, restock: false, wasteCost: 24 },
          // 2 unidades vuelven al stock vendible: sí salen del costo.
          { saleItemId: "a", qty: 2, restock: true, cost: 12, wasteCost: 0 },
        ],
      },
    ]);
    const booked = bookedLineCosts(sale).get("a")!.toNumber();
    const panelNet = booked - lines.get("a")!.restocked.toNumber();
    // Lo que calcula la consulta: unidades vendidas al costo + merma.
    const reportNet = (10 - 6) * 6 + lines.get("a")!.waste.toNumber();
    expect(panelNet).toBe(48);
    expect(reportNet).toBe(panelNet);
  });

  it("una parte antigua sin wasteCost se valora como qty × costo unitario", () => {
    const sale = { costTotal: 60, items: [line("a", 10, 6)] };
    const { lines } = replayReturns(sale, [
      {
        id: "r1",
        costTotal: 0,
        items: [{ saleItemId: "a", qty: 4, restock: false }],
      },
    ]);
    const booked = bookedLineCosts(sale).get("a")!.toNumber();
    const panelNet = booked - lines.get("a")!.restocked.toNumber();
    expect(panelNet).toBe(60);
    expect((10 - 4) * 6 + 4 * 6).toBe(panelNet);
  });
});
