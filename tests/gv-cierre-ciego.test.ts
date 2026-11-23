import { describe, expect, it } from "vitest";
import { gvCloseView } from "../apps/web/src/gvCierre";

const receipts = [
  { receiptNumber: "GV-0001", method: "cash", amountDop: "1500.00" },
  { receiptNumber: "GV-0002", method: "card", amountDop: "800.00" },
];

describe("GV · pantalla del cierre de caja", () => {
  it("caso de Clary (23-nov): el servidor ciego no manda diferencias y la pantalla no se cae", () => {
    // Respuesta real de POST /gv/cash/close para una vendedora: { session, receipts } sin differences.
    const blind = { session: { id: "x", countedCash: "1500" }, receipts };
    const view = gvCloseView(blind);
    expect(view.blind).toBe(true);
    expect(view.lines).toEqual([]);
    expect(view.total).toBeUndefined();
    expect(view.receipts).toHaveLength(2);
  });

  it("un cierre de quien sí ve lo esperado muestra cada método y el total", () => {
    const view = gvCloseView({
      session: {
        expectedCash: "1500",
        countedCash: "1490",
        expectedCard: "800",
        countedCard: "800",
        expectedTransfer: "0",
        countedTransfer: "0",
      },
      differences: { cash: "-10", card: "0", transfer: "0", total: "-10" },
      receipts,
    });
    expect(view.blind).toBe(false);
    expect(view.lines).toEqual([
      {
        key: "cash",
        label: "Efectivo",
        expected: 1500,
        counted: 1490,
        difference: -10,
      },
      {
        key: "card",
        label: "Tarjeta",
        expected: 800,
        counted: 800,
        difference: 0,
      },
      {
        key: "transfer",
        label: "Transferencia",
        expected: 0,
        counted: 0,
        difference: 0,
      },
    ]);
    expect(view.total).toBe(-10);
  });

  it("respuestas raras no tumban la pantalla", () => {
    for (const odd of [
      null,
      undefined,
      {},
      { receipts: null },
      { differences: "x", receipts },
      { differences: {}, session: null },
    ] as never[]) {
      expect(() => gvCloseView(odd)).not.toThrow();
    }
    expect(
      gvCloseView({ differences: {}, session: null }).lines.every(
        (l) => l.difference === 0,
      ),
    ).toBe(true);
  });
});
