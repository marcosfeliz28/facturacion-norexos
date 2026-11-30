import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { stockChange } from "../apps/api/src/inventory";
import {
  drainStockEntries,
  noteStockEntry,
  onStockEntry,
} from "../apps/api/src/stock-alerts-signal";

// El disparador: stockChange (único punto que mueve Variant.stock) anota la
// variante cuando la existencia pasa de ≤ 0 a > 0. No toca base ni red.
let saved: string | undefined;
beforeEach(() => {
  saved = process.env.STOCK_ALERTS_ENABLED;
  drainStockEntries();
});
afterEach(() => {
  if (saved === undefined) delete process.env.STOCK_ALERTS_ENABLED;
  else process.env.STOCK_ALERTS_ENABLED = saved;
});

describe("noteStockEntry", () => {
  it("apagado: no anota nada ni avisa a nadie", () => {
    delete process.env.STOCK_ALERTS_ENABLED;
    const l = vi.fn();
    const off = onStockEntry(l);
    noteStockEntry("v1", 0, 5);
    off();
    expect(drainStockEntries()).toEqual([]);
    expect(l).not.toHaveBeenCalled();
  });
  it("de 0 (o negativo) a más de 0 anota; las demás transiciones no", () => {
    process.env.STOCK_ALERTS_ENABLED = "true";
    noteStockEntry("cero", 0, 5);
    noteStockEntry("negativo", "-2.000", "1.000");
    noteStockEntry("sigue-en-stock", 3, 8); // ya había
    noteStockEntry("venta", 8, 3);
    noteStockEntry("sigue-agotado", 0, 0);
    noteStockEntry("sigue-negativo", -5, -1);
    expect(drainStockEntries().sort()).toEqual(["cero", "negativo"]);
    expect(drainStockEntries()).toEqual([]); // se vacía al entregar
  });
  it("un oyente roto no rompe a quien anota", () => {
    process.env.STOCK_ALERTS_ENABLED = "true";
    const off = onStockEntry(() => {
      throw new Error("boom");
    });
    expect(() => noteStockEntry("v", 0, 1)).not.toThrow();
    off();
  });
});

describe("stockChange anota entradas sin cambiar su comportamiento", () => {
  const actor = { id: "u1", branchId: "main" } as any;
  const fakeTx = () => {
    const calls: string[] = [];
    return {
      calls,
      variant: {
        update: async (a: any) => {
          calls.push("variant.update:" + a.data.stock);
        },
      },
      warehouse: { findUnique: async () => ({ id: "w1" }) },
      inventoryMovement: {
        create: async () => {
          calls.push("movement");
        },
      },
      alert: { upsert: async () => undefined },
    };
  };
  const variant = (stock: number) => ({
    id: "var-1",
    stock,
    totalStock: stock,
    costAvg: 10,
    allowNegativeStock: false,
    product: { name: "P", unit: "unidad" },
  });

  it("una entrada de mercancía sobre existencia 0 anota la variante", async () => {
    process.env.STOCK_ALERTS_ENABLED = "true";
    const tx = fakeTx();
    await stockChange(tx, actor, variant(0), 6, "purchase", "Compra");
    expect(tx.calls).toEqual(["variant.update:6", "movement"]);
    expect(drainStockEntries()).toEqual(["var-1"]);
  });
  it("una venta o un ajuste negativo no anotan", async () => {
    process.env.STOCK_ALERTS_ENABLED = "true";
    await stockChange(fakeTx(), actor, variant(5), -2, "sale", "Venta");
    await stockChange(fakeTx(), actor, variant(5), -5, "adjustment", "Ajuste");
    expect(drainStockEntries()).toEqual([]);
  });
  it("apagado: igual que antes, sin anotar", async () => {
    delete process.env.STOCK_ALERTS_ENABLED;
    const tx = fakeTx();
    await stockChange(tx, actor, variant(0), 6, "purchase", "Compra");
    expect(tx.calls).toEqual(["variant.update:6", "movement"]);
    expect(drainStockEntries()).toEqual([]);
  });
  it("si anotar fallara, la operación del POS sigue", async () => {
    process.env.STOCK_ALERTS_ENABLED = "true";
    const off = onStockEntry(() => {
      throw new Error("boom");
    });
    const tx = fakeTx();
    await expect(
      stockChange(tx, actor, variant(0), 1, "purchase", "Compra"),
    ).resolves.toBeUndefined();
    off();
  });
});
