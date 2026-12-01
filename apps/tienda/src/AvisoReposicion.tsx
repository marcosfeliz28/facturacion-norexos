import { useEffect, useId, useState, type FormEvent } from "react";
import { FEATURES, STOCK_ALERTS_BASE } from "./config";
import { checkAlertsEnabled, offerAlert, runAlertSubmit, submitAlert, type AlertResult, type AlertView } from "./avisos";
import type { Variant } from "./types";

type Send = (body: { email: string; variantId: string; consent: boolean; website: string }) => Promise<AlertResult>;

/** «Avísame cuando llegue»: correo + consentimiento; el aviso se activa al confirmar por correo. */
export function StockAlertForm({ variantId, productName, submit }: { variantId: string; productName: string; submit?: Send }) {
  const id = useId();
  const [email, setEmail] = useState("");
  const [consent, setConsent] = useState(false);
  const [website, setWebsite] = useState(""); // campo trampa: una persona nunca lo ve
  const [pending, setPending] = useState(false);
  const [view, setView] = useState<AlertView | null>(null);
  const send: Send = submit ?? ((body) => submitAlert(STOCK_ALERTS_BASE, body));
  const errors = view?.status === "invalid-input" ? view.errors ?? {} : {};

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (pending) return;
    setPending(true);
    setView(null);
    try {
      setView(await runAlertSubmit({ email, consent, website }, variantId, send));
    } finally {
      setPending(false);
    }
  };

  if (view?.status === "done")
    return (
      <section className="stock-alert" aria-labelledby={`${id}-t`}>
        <h2 id={`${id}-t`}>Avísame cuando llegue</h2>
        <p role="status" className="stock-alert-done">{view.message}</p>
      </section>
    );

  return (
    <section className="stock-alert" aria-labelledby={`${id}-t`}>
      <h2 id={`${id}-t`}>Avísame cuando llegue</h2>
      <p className="muted">{productName} está agotado. Déjanos tu correo y te escribimos cuando entre mercancía.</p>
      <form className="stock-alert-form" noValidate onSubmit={onSubmit}>
        <label htmlFor={`${id}-email`}>Correo electrónico
          <input id={`${id}-email`} name="email" type="email" inputMode="email" autoComplete="email" maxLength={254} required
            value={email} onChange={(ev) => setEmail(ev.target.value)}
            aria-invalid={!!errors.email} aria-describedby={errors.email ? `${id}-email-err` : undefined} />
        </label>
        {errors.email && <p id={`${id}-email-err`} role="alert" className="error">{errors.email}</p>}
        <label className="stock-alert-consent">
          <input name="consent" type="checkbox" checked={consent} onChange={(ev) => setConsent(ev.target.checked)}
            aria-invalid={!!errors.consent} aria-describedby={errors.consent ? `${id}-consent-err` : undefined} />
          <span>Quiero recibir un correo cuando llegue este producto. Puedo darme de baja cuando quiera.</span>
        </label>
        {errors.consent && <p id={`${id}-consent-err`} role="alert" className="error">{errors.consent}</p>}
        {/* Trampa para bots: fuera de la vista y del teclado, sin etiqueta para lectores. */}
        <div className="stock-alert-hp" aria-hidden="true">
          <input name="website" type="text" tabIndex={-1} autoComplete="off" value={website} onChange={(ev) => setWebsite(ev.target.value)} />
        </div>
        <button type="submit" className="buy" disabled={pending} aria-busy={pending}>{pending ? "Enviando…" : "Avísame"}</button>
        <p role="status" aria-live="polite" className={view?.status === "error" ? "error" : "muted"}>{pending ? "Enviando tu solicitud…" : view?.status === "error" ? view.message : ""}</p>
      </form>
    </section>
  );
}

let probe: Promise<boolean> | null = null;
/** ¿Mostrar los avisos? Requiere el interruptor de la tienda y que la API los tenga encendidos. */
function useAlertsEnabled(): boolean {
  const [enabled, setEnabled] = useState(false);
  useEffect(() => {
    if (!FEATURES.avisos || !STOCK_ALERTS_BASE) return;
    let live = true;
    probe ??= checkAlertsEnabled(STOCK_ALERTS_BASE);
    void probe.then((on) => live && setEnabled(on));
    return () => { live = false; };
  }, []);
  return enabled;
}

/** Lo que usa la ficha: nada si está apagado o la variante no está agotada. */
export function StockAlertSection({ variant, productName }: { variant: Variant | undefined; productName: string }) {
  const enabled = useAlertsEnabled();
  if (!variant || !offerAlert(variant, enabled)) return null;
  return <StockAlertForm key={variant.id} variantId={variant.id} productName={productName} />;
}
