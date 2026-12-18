import { useEffect, useState } from "react";
import type { AccountsClient, SavedQuote } from "./accounts";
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

  const repeat = (id: string) =>
    void (async () => {
      setBusy(true);
      setError("");
      try {
        const quote = await client.repeatQuote(token, id);
        setQuotes((current) => [quote, ...current]);
        setSelected(quote);
      } catch {
        setError("No pudimos repetir la cotización. Inténtalo de nuevo.");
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
              <button type="button" onClick={() => setSelected(quote)}>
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
          <button
            type="button"
            disabled={busy}
            onClick={() => repeat(selected.id)}
          >
            Repetir cotización
          </button>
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
        Retención propuesta: 12 meses. Está pendiente de confirmación legal y no
        hay borrado automático activo.
      </p>
    </section>
  );
}
