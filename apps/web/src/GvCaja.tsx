// GV · caja propia: abrir, ver cobros del día y cerrar con arqueo ciego
// (la vendedora declara; el sistema muestra las diferencias al cerrar).
import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Button } from "@fitstore/ui";
import { formatMoney } from "@fitstore/shared";
import { api, post } from "./api";
import { QueryState, toast } from "./helpers";
import { GvProofField } from "./GvProof";
import { gvCloseView, type GvClosed } from "./gvCierre";
import { CASH_AMOUNT_HINT, parseCashAmount } from "./cashAmountInput";

type Cash = {
  id: string;
  openingAmount: string;
  openedAt: string;
  payments: number;
  cardPayments: number;
  overdue: boolean;
  expected?: Record<string, string>;
};
type Alerts = {
  cashOverdue: boolean;
  staleBalances: {
    enrollmentId: string;
    clientName: string;
    course: string;
    pending: string;
    daysSinceLastPayment: number;
  }[];
};

const LABEL = { cash: "Efectivo", card: "Tarjeta", transfer: "Transferencia" };

export function GvCaja() {
  const client = useQueryClient();
  const current = useQuery<Cash | null>({
    queryKey: ["gv-cash"],
    queryFn: async () => {
      const c = await api<Cash & { open: boolean }>("/gv/cash/current");
      return c.open ? c : null;
    },
  });
  const alerts = useQuery<Alerts>({
    queryKey: ["gv-alerts"],
    queryFn: () => api("/gv/alerts"),
  });
  const [opening, setOpening] = useState("0");
  const [counted, setCounted] = useState({ cash: "", card: "", transfer: "" });
  const [batchProof, setBatchProof] = useState("");
  const [notes, setNotes] = useState("");
  const [result, setResult] = useState<GvClosed | null>(null);
  // Dinero: sin interfaz optimista. Vacío o mal escrito no se manda (ni como 0
  // ni como NaN); el botón espera un número válido.
  const openingAmount = parseCashAmount(opening);
  const countedAmounts = {
    cash: parseCashAmount(counted.cash),
    card: parseCashAmount(counted.card),
    transfer: parseCashAmount(counted.transfer),
  };
  const countsReady =
    countedAmounts.cash !== null &&
    countedAmounts.card !== null &&
    countedAmounts.transfer !== null;
  const countTyped = Object.values(counted).some((v) => v.trim() !== "");
  const run = async (work: () => Promise<unknown>) => {
    try {
      await work();
      await client.invalidateQueries({ queryKey: ["gv-cash"] });
    } catch (cause: any) {
      toast(cause.message, true);
    }
  };
  return (
    <QueryState query={current}>
      <div className="gv-toolbar">
        {alerts.data?.staleBalances.length ? (
          <p role="alert">
            {alerts.data.staleBalances.length} inscrita(s) con saldo y último
            abono de más de 15 días.
          </p>
        ) : null}
        <div className="gv-card" aria-label="Qué te falta">
          <h3>Qué te falta hoy</h3>
          <ul>
            {!current.data ? (
              <li>⚠ Abre tu caja de GV antes de cobrar.</li>
            ) : (
              <>
                <li>✓ Caja abierta.</li>
                {current.data.cardPayments > 0 && (
                  <li>
                    {batchProof ? "✓" : "⚠"} Foto del cierre de lote del
                    terminal (hubo {current.data.cardPayments} pago(s) con
                    tarjeta).
                  </li>
                )}
                <li>
                  ⚠ Al terminar tu turno (tarde y noche) cierra la caja. No la
                  dejes abierta de un día para otro.
                </li>
              </>
            )}
          </ul>
          <small>
            Cada pago con tarjeta o transferencia lleva la foto del voucher o
            del comprobante.
          </small>
        </div>
        {!current.data ? (
          <>
            <label className="field">
              <span>Fondo inicial (RD$)</span>
              <input
                inputMode="decimal"
                value={opening}
                aria-invalid={openingAmount === null}
                onChange={(e) => setOpening(e.target.value)}
              />
            </label>
            {openingAmount === null && <p role="alert">{CASH_AMOUNT_HINT}</p>}
            <Button
              disabled={openingAmount === null}
              onClick={() =>
                run(async () => {
                  if (openingAmount === null) throw new Error(CASH_AMOUNT_HINT);
                  setResult(null);
                  await post("/gv/cash/open", { openingAmount });
                })
              }
            >
              Abrir caja GV
            </Button>
          </>
        ) : (
          <>
            <p>
              Caja abierta con fondo de{" "}
              {formatMoney(Number(current.data.openingAmount))} ·{" "}
              {current.data.payments} cobro(s).
              {current.data.overdue && " Es de un día anterior: ciérrala."}
            </p>
            <p>
              Cuenta el dinero y escribe cuánto hay en cada forma de pago. Si no
              hubo, escribe 0.
            </p>
            {(["cash", "card", "transfer"] as const).map((k) => (
              <label className="field" key={k}>
                <span>Contado en {LABEL[k].toLowerCase()} (RD$)</span>
                <input
                  inputMode="decimal"
                  required
                  value={counted[k]}
                  aria-invalid={counted[k].trim() !== "" && countedAmounts[k] === null}
                  onChange={(e) =>
                    setCounted((c) => ({ ...c, [k]: e.target.value }))
                  }
                />
              </label>
            ))}
            {countTyped && !countsReady && <p role="alert">{CASH_AMOUNT_HINT}</p>}
            {current.data.cardPayments > 0 && (
              <GvProofField
                label="Foto del cierre de lote del terminal (obligatoria)"
                value={batchProof}
                onChange={setBatchProof}
              />
            )}
            <label className="field">
              <span>Notas (justificación si el conteo no cuadra)</span>
              <input
                value={notes}
                maxLength={500}
                onChange={(e) => setNotes(e.target.value)}
              />
            </label>
            <Button
              disabled={
                !countsReady ||
                (current.data.cardPayments > 0 && !batchProof)
              }
              onClick={() =>
                run(async () => {
                  const { cash, card, transfer } = countedAmounts;
                  if (cash === null || card === null || transfer === null)
                    throw new Error(CASH_AMOUNT_HINT);
                  setResult(
                    await post<GvClosed>("/gv/cash/close", {
                      countedCash: cash,
                      countedCard: card,
                      countedTransfer: transfer,
                      batchProof: batchProof || undefined,
                      notes: notes.trim(),
                    }),
                  );
                  setCounted({ cash: "", card: "", transfer: "" });
                  setBatchProof("");
                  setNotes("");
                })
              }
            >
              Cerrar caja GV
            </Button>
          </>
        )}
      </div>
      {result &&
        (() => {
          const view = gvCloseView(result);
          return (
            <div className="gv-card">
              <h3>Cierre hecho · {view.receipts.length} recibo(s)</h3>
              {view.blind ? (
                <p>
                  Tu cierre quedó registrado. La dueña revisa la diferencia.
                </p>
              ) : (
                view.lines.map((line) => (
                  <p key={line.key}>
                    {line.label}: el sistema registró{" "}
                    {formatMoney(line.expected)} · tú declaraste{" "}
                    {formatMoney(line.counted)} · diferencia{" "}
                    {formatMoney(line.difference)}
                  </p>
                ))
              )}
              <ul>
                {view.receipts.map((r) => (
                  <li key={r.receiptNumber}>
                    {r.receiptNumber} · {r.method} ·{" "}
                    {formatMoney(Number(r.amountDop))}
                  </li>
                ))}
              </ul>
              {view.total !== undefined && (
                <p>
                  <strong>Diferencia total: {formatMoney(view.total)}</strong>
                </p>
              )}
            </div>
          );
        })()}
    </QueryState>
  );
}
