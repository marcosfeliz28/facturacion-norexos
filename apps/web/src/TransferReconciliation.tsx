import { usePremiumWorkspace } from "./PremiumWorkspace";
import { useLanguage } from "./inicioLanguage";
import { operationalAuxText } from "./operationalAuxLanguage";
import { ArrowRightLeft } from "lucide-react";
import "./operationalAux.css";
import { useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Button } from "@fitstore/ui";
import { can, formatMoney } from "@fitstore/shared";
import { api, post, useStore } from "./api";
import { CourierFeeEditor } from "./CourierFeeEditor";
import { suggestedCourierFee } from "./courier-utils";
import { QueryState } from "./helpers";
import {
  amountCents,
  bankGroup,
  BANK_GROUPS,
  reconciliationCsv,
  selectedTotalCents,
  verifyOneByOne,
  type PendingTransfer,
  type VerifyResult,
} from "./transfer-reconciliation-utils";
import "./transferReconciliation.css";

const dateTime = (value: string, english = false) =>
  new Date(value).toLocaleString(english ? "en-US" : "es-DO", {
    timeZone: "America/Santo_Domingo",
    dateStyle: "short",
    timeStyle: "short",
  });

type PhotoReview = {
  photo: { bank: string; date: string; reference: string; amount: string };
  warnings: string[];
  recommendation: "verificar" | "rechazar" | "revisar";
  note: string;
};

export function TransferReconciliation() {
  usePremiumWorkspace();
  const english = useLanguage() === "en";
  const t = (text: string) => operationalAuxText(english, text);
  const user = useStore((state) => state.user)!;
  const admin = can(user.permissions, "*");
  const client = useQueryClient();
  const [date, setDate] = useState("");
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [bankTotals, setBankTotals] = useState<Record<string, string>>({});
  const [results, setResults] = useState<
    (VerifyResult & { invoice: string })[]
  >([]);
  const [rejectId, setRejectId] = useState<string | null>(null);
  const [rejectReason, setRejectReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [photoReviews, setPhotoReviews] = useState<Record<string, PhotoReview>>({});
  const [photoError, setPhotoError] = useState<Record<string, string>>({});
  const busyRef = useRef(false);
  const query = useQuery<PendingTransfer[]>({
    queryKey: ["pending-transfers", date],
    queryFn: () =>
      api(
        "/payments/pending-transfers" +
          (date ? "?date=" + encodeURIComponent(date) : ""),
      ),
    enabled: admin,
    refetchInterval: 30000,
  });

  if (!admin)
    return (
      <p role="alert">{t("Esta pantalla es solo para administración.")}</p>
    );

  const rows = query.data ?? [];
  const toggle = (id: string) =>
    setSelected((old) => {
      const next = new Set(old);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  const refresh = () =>
    client.invalidateQueries({ queryKey: ["pending-transfers"] });
  const exportCsv = () => {
    const blob = new Blob([reconciliationCsv(rows)], {
      type: "text/csv;charset=utf-8",
    });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `transferencias-pendientes${date ? "-" + date : ""}.csv`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 10000);
  };
  const verifyGroup = async (groupRows: PendingTransfer[]) => {
    if (busyRef.current) return;
    const picked = groupRows.filter((row) => selected.has(row.id));
    if (!picked.length) return;
    busyRef.current = true;
    setBusy(true);
    setResults([]);
    try {
      const output = await verifyOneByOne(
        picked.map((row) => row.id),
        (id) => post("/payments/" + id + "/verify", {}),
      );
      setResults(
        output.map((result) => ({
          ...result,
          invoice: picked.find((row) => row.id === result.id)!.invoice,
        })),
      );
      setSelected((old) => {
        const next = new Set(old);
        for (const result of output) if (result.ok) next.delete(result.id);
        return next;
      });
      await refresh();
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  };
  const reject = async (id: string) => {
    if (busyRef.current || rejectReason.trim().length < 3) return;
    busyRef.current = true;
    setBusy(true);
    const invoice = rows.find((row) => row.id === id)?.invoice ?? "";
    try {
      await post("/payments/" + id + "/reject", {
        reason: rejectReason.trim(),
      });
      setResults([{ id, invoice, ok: true, message: "Rechazada con motivo" }]);
      setSelected((old) => {
        const next = new Set(old);
        next.delete(id);
        return next;
      });
      setRejectId(null);
      setRejectReason("");
      await refresh();
    } catch (error) {
      setResults([
        {
          id,
          invoice,
          ok: false,
          message:
            error instanceof Error ? error.message : "No se pudo rechazar.",
        },
      ]);
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  };
  const useFee = async (row: PendingTransfer, fee: number) => {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    try {
      await api(`/sales/${row.saleId}/courier`, {
        method: "PATCH",
        body: JSON.stringify({
          fee: String(fee),
          reason: "Diferencia del banco en la conciliación",
        }),
      });
      setResults([
        {
          id: row.id,
          invoice: row.invoice,
          ok: true,
          message: `Envío de RD$ ${fee} guardado`,
        },
      ]);
      await refresh();
    } catch (error) {
      setResults([
        {
          id: row.id,
          invoice: row.invoice,
          ok: false,
          message:
            error instanceof Error
              ? error.message
              : "No se pudo guardar el envío.",
        },
      ]);
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  };
  const uploadPhoto = async (row: PendingTransfer, file?: File) => {
    if (!file || busyRef.current) return;
    if (!["image/jpeg", "image/png", "image/webp"].includes(file.type) || file.size > 2 * 1024 * 1024) {
      setPhotoError((old) => ({ ...old, [row.id]: "Usa JPG, PNG o WebP de hasta 2 MB." }));
      return;
    }
    busyRef.current = true; setBusy(true);
    try {
      const body = new FormData();
      body.append("expectedAmount", String(row.amount));
      body.append("expectedReference", row.reference ?? "");
      body.append("file", file);
      await api(`/payments/${row.id}/proof`, { method: "POST", body });
      setPhotoError((old) => ({ ...old, [row.id]: "" }));
      setPhotoReviews((old) => { const next = { ...old }; delete next[row.id]; return next; });
      await refresh();
    } catch (error) {
      setPhotoError((old) => ({ ...old, [row.id]: error instanceof Error ? error.message : "No se pudo subir la foto." }));
    } finally { busyRef.current = false; setBusy(false); }
  };
  const analyzePhoto = async (row: PendingTransfer) => {
    if (busyRef.current) return;
    busyRef.current = true; setBusy(true);
    try {
      const review = await post<PhotoReview>(`/payments/${row.id}/proof-review`, {});
      setPhotoReviews((old) => ({ ...old, [row.id]: review }));
      setPhotoError((old) => ({ ...old, [row.id]: "" }));
    } catch (error) {
      setPhotoError((old) => ({ ...old, [row.id]: error instanceof Error ? error.message : "No se pudo analizar la foto." }));
    } finally { busyRef.current = false; setBusy(false); }
  };

  return (
    <section className="transfer-reconciliation operational-aux operational-aux-transfer norexos-premium-workspace">
      <div className="page-heading">
        <span className="operational-aux-emblem" aria-hidden="true">
          <ArrowRightLeft size={34} strokeWidth={1.6} />
        </span>
        <div>
          <div className="eyebrow">{t("ADMINISTRACIÓN")}</div>
          <h1>{t("Conciliar transferencias")}</h1>
          <p>
            {t(
              "Compara cada factura con el banco antes de verificarla. El total ayuda a revisar; no verifica pagos por sí solo.",
            )}
          </p>
        </div>
      </div>
      <div className="panel reconciliation-toolbar">
        <label className="field">
          <span>{t("Fecha del pago (opcional)")}</span>
          <input
            type="date"
            value={date}
            onChange={(event) => {
              setDate(event.target.value);
              setSelected(new Set());
              setBankTotals({});
              setResults([]);
            }}
          />
        </label>
        <Button
          variant="secondary"
          onClick={() => {
            setDate("");
            setSelected(new Set());
            setBankTotals({});
            setResults([]);
          }}
        >
          {t("Todas las fechas")}
        </Button>
        <Button variant="secondary" onClick={exportCsv} disabled={!rows.length}>
          {t("Exportar lista a CSV")}
        </Button>
      </div>
      {results.length > 0 && (
        <div className="panel" role="status" aria-live="polite">
          <h2>{t("Resultado de cada transferencia")}</h2>
          <ul>
            {results.map((result) => (
              <li
                key={result.id}
                className={
                  result.ok ? "reconciliation-ok" : "reconciliation-error"
                }
              >
                {result.invoice}: {result.message}
              </li>
            ))}
          </ul>
        </div>
      )}
      <QueryState english={english} query={query}>
        {rows.length === 0 ? (
          <div className="panel">
            {t("No hay transferencias pendientes para esta fecha.")}
          </div>
        ) : (
          BANK_GROUPS.map((group) => {
            const groupRows = rows.filter(
              (row) => bankGroup(row.bank) === group,
            );
            if (!groupRows.length) return null;
            const selectedCount = groupRows.filter((row) =>
              selected.has(row.id),
            ).length;
            const total = selectedTotalCents(groupRows, selected);
            const rawBankTotal = bankTotals[group] ?? "";
            const validBankTotal = /^\d{1,12}(?:\.\d{1,2})?$/.test(
              rawBankTotal,
            );
            const difference = validBankTotal
              ? amountCents(rawBankTotal) - total
              : null;
            return (
              <section
                className="panel reconciliation-bank"
                key={group}
                aria-label={`${t("Banco ")}${group}`}
              >
                <h2>
                  {group}{" "}
                  <small>
                    ({groupRows.length} {t("pendientes)")}
                  </small>
                </h2>
                <div className="reconciliation-list">
                  {groupRows.map((row) => (
                    <article className="reconciliation-row" key={row.id}>
                      <label className="reconciliation-select">
                        <input
                          type="checkbox"
                          checked={selected.has(row.id)}
                          disabled={busy}
                          onChange={() => toggle(row.id)}
                        />
                        <span className="sr-only">
                          {t("Seleccionar factura")} {row.invoice}
                        </span>
                      </label>
                      <div className="reconciliation-details">
                        <strong>
                          {row.invoice} ·{" "}
                          <span className="operational-aux-money">
                            {formatMoney(Number(row.amount))}
                          </span>
                        </strong>
                        <span>
                          {t("Envío:")}{" "}
                          <span className="operational-aux-money">
                            {formatMoney(Number(row.courierFee))}
                          </span>{" "}
                          {t("· Esperado:")}{" "}
                          <span className="operational-aux-money">
                            {formatMoney(Number(row.expected))}
                          </span>
                        </span>
                        <span>
                          {dateTime(row.date, english)} ·{" "}
                          {row.customer || t("Sin cliente")}
                        </span>
                        <span>
                          {t("Banco:")} {row.bank || t("Sin banco")}{" "}
                          {t("· Referencia:")}{" "}
                          {row.reference || t("Sin referencia")}
                        </span>
                        <span>
                          {t("Factura hecha por:")}{" "}
                          <b>
                            {row.seller || row.cashier || t("Sin identificar")}
                          </b>
                          {row.cashier && row.cashier !== row.seller
                            ? " · cobro: " + row.cashier
                            : ""}
                        </span>
                        <div className="reconciliation-photo">
                          <label className="field">
                            <span>Foto del comprobante de {row.invoice} {row.hasProof ? "· adjunta" : "· pendiente"}</span>
                            <input type="file" accept="image/jpeg,image/png,image/webp" disabled={busy}
                              onChange={(event) => { void uploadPhoto(row, event.currentTarget.files?.[0]); event.currentTarget.value = ""; }} />
                          </label>
                          {row.hasProof && <Button variant="secondary" disabled={busy}
                            onClick={() => void analyzePhoto(row)}>Leer foto con IA</Button>}
                          {photoError[row.id] && <p role="alert">{photoError[row.id]}</p>}
                          {photoReviews[row.id] && <div className="panel" role="status">
                            <strong>Propuesta: {photoReviews[row.id].recommendation}</strong>
                            <p>Foto: {photoReviews[row.id].photo.bank} · {photoReviews[row.id].photo.date} · ref. {photoReviews[row.id].photo.reference} · RD$ {photoReviews[row.id].photo.amount}</p>
                            {photoReviews[row.id].warnings.map((warning) => <p key={warning}>{warning}</p>)}
                            <p>{photoReviews[row.id].note}</p>
                          </div>}
                        </div>
                        {selectedCount === 1 &&
                          selected.has(row.id) &&
                          validBankTotal &&
                          (() => {
                            const suggestion = suggestedCourierFee(
                              rawBankTotal,
                              row.amount,
                            );
                            return suggestion !== null &&
                              amountCents(row.courierFee) !==
                                suggestion * 100 ? (
                              <Button
                                variant="secondary"
                                disabled={busy}
                                onClick={() => void useFee(row, suggestion)}
                              >
                                {t("Usar RD$")} {suggestion} {t("como envío")}
                              </Button>
                            ) : null;
                          })()}
                        <details>
                          <summary>{t("Editar envío")}</summary>
                          <CourierFeeEditor
                            key={`${row.saleId}:${row.courierFee}`}
                            saleId={row.saleId}
                            initialFee={row.courierFee}
                            onSaved={() => void refresh()}
                          />
                        </details>
                        {rejectId === row.id && (
                          <form
                            className="reconciliation-reject"
                            onSubmit={(event) => {
                              event.preventDefault();
                              void reject(row.id);
                            }}
                          >
                            <label className="field">
                              <span>{t("Motivo del rechazo")}</span>
                              <input
                                autoFocus
                                required
                                minLength={3}
                                maxLength={1000}
                                value={rejectReason}
                                onChange={(event) =>
                                  setRejectReason(event.target.value)
                                }
                              />
                            </label>
                            <Button
                              type="submit"
                              disabled={busy || rejectReason.trim().length < 3}
                            >
                              {t("Confirmar rechazo")}
                            </Button>
                            <Button
                              type="button"
                              variant="secondary"
                              onClick={() => {
                                setRejectId(null);
                                setRejectReason("");
                              }}
                            >
                              {t("Cancelar")}
                            </Button>
                          </form>
                        )}
                      </div>
                      {rejectId !== row.id && (
                        <Button
                          variant="secondary"
                          disabled={busy}
                          onClick={() => {
                            setRejectId(row.id);
                            setRejectReason("");
                          }}
                        >
                          {t("Rechazar")}
                        </Button>
                      )}
                    </article>
                  ))}
                </div>
                <div className="reconciliation-totals">
                  <p>
                    <strong>{t("Seleccionadas:")}</strong> {selectedCount} ·{" "}
                    <strong>{t("Total esperado seleccionado:")}</strong>{" "}
                    <span className="operational-aux-money">
                      {formatMoney(total / 100)}
                    </span>
                  </p>
                  <label className="field">
                    <span>{t("Total del banco (RD$)")}</span>
                    <input
                      type="text"
                      inputMode="decimal"
                      maxLength={15}
                      pattern="[0-9]{1,12}([.][0-9]{1,2})?"
                      placeholder="0.00"
                      value={rawBankTotal}
                      onChange={(event) =>
                        setBankTotals((old) => ({
                          ...old,
                          [group]: event.target.value,
                        }))
                      }
                    />
                  </label>
                  <p role="status">
                    <strong>{t("Diferencia:")}</strong>{" "}
                    {difference === null ? (
                      rawBankTotal ? (
                        t(
                          "Usa números y punto decimal, sin separador de miles.",
                        )
                      ) : (
                        t("Escribe el total del banco")
                      )
                    ) : difference === 0 ? (
                      t("Cuadrado · RD$ 0.00")
                    ) : (
                      <span className="operational-aux-money">
                        {formatMoney(difference / 100)}
                      </span>
                    )}
                  </p>
                  <Button
                    disabled={!selectedCount || busy}
                    onClick={() => void verifyGroup(groupRows)}
                  >
                    {busy ? t("Procesando…") : t("Verificar seleccionadas")}
                  </Button>
                </div>
              </section>
            );
          })
        )}
      </QueryState>
    </section>
  );
}
