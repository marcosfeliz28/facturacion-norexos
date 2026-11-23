// GV · lo que se muestra tras cerrar la caja. La caja de GV es ciega: a quien
// cierra sin permiso de ver lo esperado (la vendedora) el servidor le devuelve el
// cierre SIN diferencias ni montos esperados. La pantalla no debe asumirlas.
export type GvClosed = {
  differences?: Partial<Record<"cash" | "card" | "transfer" | "total", string>>;
  session?: Record<string, string | null | undefined>;
  receipts?: { receiptNumber: string; method: string; amountDop: string }[];
};

const METHODS = [
  ["cash", "Cash", "Efectivo"],
  ["card", "Card", "Tarjeta"],
  ["transfer", "Transfer", "Transferencia"],
] as const;

const num = (value: unknown) => {
  const n = Number(value);
  return Number.isFinite(n) ? n : 0;
};

export function gvCloseView(result: GvClosed | null | undefined) {
  const receipts = Array.isArray(result?.receipts) ? result.receipts : [];
  const differences = result?.differences;
  // Ciego: sin diferencias no hay nada que comparar; la dueña revisa el descuadre.
  if (!differences || typeof differences !== "object")
    return { blind: true as const, receipts, lines: [], total: undefined };
  const session = result?.session ?? {};
  return {
    blind: false as const,
    receipts,
    lines: METHODS.map(([key, suffix, label]) => ({
      key,
      label,
      expected: num(session[`expected${suffix}`]),
      counted: num(session[`counted${suffix}`]),
      difference: num(differences[key]),
    })),
    total: num(differences.total),
  };
}
