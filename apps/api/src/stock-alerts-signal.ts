// Aviso de «entró mercancía» desde inventory.stockChange hacia los avisos de
// reposición de la tienda. Archivo diminuto y sin dependencias para que
// inventory.ts lo importe sin ciclos. NO toca la base ni la red: solo anota el
// id de la variante en memoria. Quien lo atiende (StockAlertsWorker) vuelve a
// leer la existencia ya confirmada, así que una transacción deshecha no avisa
// a nadie, y el barrido periódico cubre lo que este aviso no alcance.

const pending = new Set<string>();
const listeners = new Set<() => void>();

const on = () => {
  const v = (process.env.STOCK_ALERTS_ENABLED ?? "").trim().toLowerCase();
  return v === "true" || v === "1";
};

/** Existencia de una variante pasó de ≤ 0 a > 0 (entrada o ajuste positivo). */
export function noteStockEntry(
  variantId: string,
  before: unknown,
  after: unknown,
): void {
  if (!on()) return;
  if (!(Number(before) <= 0 && Number(after) > 0)) return;
  pending.add(variantId);
  for (const listener of listeners) {
    try {
      listener();
    } catch {
      // un oyente roto nunca frena la operación del POS
    }
  }
}

export function onStockEntry(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** Entrega (y vacía) los ids anotados. */
export function drainStockEntries(): string[] {
  const ids = [...pending];
  pending.clear();
  return ids;
}
