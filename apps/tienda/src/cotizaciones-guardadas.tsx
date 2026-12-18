import { useEffect, useState } from "react";
import {
  AccountError,
  type AccountsClient,
  type SavedQuote,
  type RepeatPreview,
} from "./accounts";
import { formatRD } from "./format";
import { AREA_LABEL } from "./types";

export function SavedQuotesPanel({
  client,
  token,
  initialQuotes,
}: {
  client: AccountsClient;
  token: string;
  initialQuotes?: SavedQuote[];
}) {
  const [quotes, setQuotes] = useState<SavedQuote[]>(initialQuotes ?? []);
  const [selected, setSelected] = useState<SavedQuote | null>(null);
  const [data, setData] = useState<Record<string, unknown> | null>(null);
  const [preview, setPreview] = useState<RepeatPreview | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const load = async () => {
    const result = await client.quotes(token);
    setQuotes(result.quotes);
  };
  useEffect(() => {
    if (initialQuotes === undefined)
      void load().catch(() =>
        setError("No pudimos cargar tus cotizaciones. Inténtalo de nuevo."),
      );
  }, [token]);

  const repeat = (id: string, confirmation?: string) =>
    void (async () => {
      setBusy(true);
      setError("");
      try {
        const quote = await client.repeatQuote(token, id, confirmation);
        if ("needsConfirmation" in quote) {
          setPreview(quote);
          return;
        }
        setPreview(null);
        setData(null);
        setQuotes((current) => [quote, ...current]);
        setSelected(quote);
      } catch (error) {
        setPreview(null);
        const status = error instanceof AccountError ? error.status : 0;
        setError(
          status === 400 || status === 409
            ? "La selección ya no está disponible. Revisa el catálogo antes de repetir."
            : status === 429
              ? "Alcanzaste el límite de cotizaciones. Inténtalo más tarde."
              : "No pudimos confirmar la repetición. Revisa tu historial antes de intentarlo de nuevo.",
        );
      } finally {
        setBusy(false);
      }
    })();

  const viewData = () =>
    void (async () => {
      setBusy(true);
      setError("");
      try {
        setData(await client.data(token));
      } catch {
        setError("No pudimos cargar tus datos. Inténtalo de nuevo.");
      } finally {
        setBusy(false);
      }
    })();

  const exportData = () =>
    void (async () => {
      setBusy(true);
      setError("");
      try {
        const payload = data ?? (await client.data(token));
        setData(payload);
        const url = URL.createObjectURL(
          new Blob([JSON.stringify(payload, null, 2)], {
            type: "application/json;charset=utf-8",
          }),
        );
        const link = document.createElement("a");
        link.href = url;
        link.download = "datos-cuenta-macgen.json";
        link.click();
        URL.revokeObjectURL(url);
      } catch {
        setError("No pudimos exportar tus datos. Inténtalo de nuevo.");
      } finally {
        setBusy(false);
      }
    })();

  return (
    <section className="saved-quotes" aria-labelledby="saved-quotes-title">
      <h2 id="saved-quotes-title">Mis cotizaciones</h2>
      <p className="muted">
        Guardamos únicamente el resumen de la cotización; no guardamos datos de
        pago.
      </p>
      {error ? (
        <p className="error" role="alert">
          {error}
        </p>
      ) : null}
      {!quotes.length ? (
        <p>No tienes cotizaciones guardadas.</p>
      ) : (
        <ul>
          {quotes.map((quote) => (
            <li key={quote.id}>
              <button
                type="button"
                disabled={busy}
                onClick={() => {
                  setPreview(null);
                  setError("");
                  setSelected(quote);
                }}
              >
                <strong>{quote.number}</strong>
                <span>
                  {AREA_LABEL[quote.area]} · {formatRD(quote.total)}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
      {selected ? (
        <article
          className="saved-quote-detail"
          aria-labelledby="saved-quote-detail-title"
        >
          <h3 id="saved-quote-detail-title">{selected.number}</h3>
          <ul>
            {selected.lines.map((line) => (
              <li key={line.variantId}>
                {line.name}
                {line.variantLabel ? ` · ${line.variantLabel}` : ""} ·{" "}
                {line.quantity} × {formatRD(line.unitPrice)}
              </li>
            ))}
          </ul>
          <p>
            <strong>Total: {formatRD(selected.total)}</strong>
          </p>
          {preview ? (
            <section aria-label="Revisión de la cotización">
              <div role="status" aria-atomic="true">
                <h4>Revisa los cambios antes de repetir</h4>
                <p>Aún no se ha guardado una nueva cotización.</p>
                {preview.omitted.length > 0 && (
                  <>
                    <strong>Productos que se omitirán</strong>
                    <ul>
                      {preview.omitted.map((line) => (
                        <li key={line.variantId}>
                          {line.name} · {line.reason}
                        </li>
                      ))}
                    </ul>
                  </>
                )}
                {preview.changes.length > 0 && (
                  <>
                    <strong>Cambios de precio por unidad</strong>
                    <ul>
                      {preview.changes.map((line) => (
                        <li key={line.variantId}>
                          {line.name} · Antes {formatRD(line.before)}, ahora{" "}
                          {formatRD(line.after)}
                        </li>
                      ))}
                    </ul>
                  </>
                )}
                <strong>Selección actual</strong>
                <ul>
                  {preview.lines.map((line) => (
                    <li key={line.variantId}>
                      {line.name} {line.variantLabel} · {line.quantity} ×{" "}
                      {formatRD(line.unitPrice)}
                    </li>
                  ))}
                </ul>
                <strong>Nuevo total {formatRD(preview.total)}</strong>
              </div>
              <div className="saved-quotes-actions">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => setPreview(null)}
                >
                  Cancelar
                </button>
                <button
                  type="button"
                  disabled={
                    busy || !preview.confirmation || !preview.lines.length
                  }
                  onClick={() => repeat(selected.id, preview.confirmation)}
                >
                  Aceptar cambios y repetir
                </button>
              </div>
            </section>
          ) : (
            <button
              type="button"
              disabled={busy}
              onClick={() => repeat(selected.id)}
            >
              Repetir cotización
            </button>
          )}
        </article>
      ) : null}
      <div className="saved-quotes-actions">
        <button type="button" disabled={busy} onClick={viewData}>
          Ver mis datos
        </button>
        <button type="button" disabled={busy} onClick={exportData}>
          Exportar mis datos
        </button>
      </div>
      {data ? (
        <pre className="account-data" tabIndex={0}>
          {JSON.stringify(data, null, 2)}
        </pre>
      ) : null}
      <p className="muted">
        Retención propuesta: 12 meses. Está pendiente de confirmación legal.
      </p>
    </section>
  );
}
