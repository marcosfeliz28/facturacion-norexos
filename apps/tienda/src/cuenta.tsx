import { useEffect, useRef, useState, type FormEvent } from "react";
import { FEATURES } from "./config";
import {
  AccountError,
  LOYALTY_EXCEPTIONS_NOTE,
  LOYALTY_HOW_NOTE,
  accountsClient,
  loyaltyHeadline,
  sessionStore,
  tokenFromHash,
  type AccountsClient,
  type Me,
} from "./accounts";
import { SavedQuotesPanel } from "./cotizaciones-guardadas";

type Mode = "entrar" | "crear" | "olvide" | "nueva";

const clean = (e: unknown) =>
  e instanceof AccountError
    ? e.message
    : "No se pudo completar. Inténtalo de nuevo.";

/**
 * Cuenta de la tienda dentro de Mi espacio (solo con VITE_ACCOUNTS_ENABLED). Reutiliza las clases del formulario de cotización;
 * el diseño final lo decide Dot. Marcado para Dot: formulario de entrada/registro, tarjeta de avance «3 de 5» y estado «Tienes 10 %».
 */
export function AccountPanel({
  client,
  initial,
  phone = FEATURES.accountsPhone,
  privacy = FEATURES.accountPrivacy,
  quotes = FEATURES.quotes,
}: {
  client?: AccountsClient;
  initial?: { mode?: Mode; me?: Me };
  /** Modo teléfono: sin correo, sin verificación ni «olvidé mi contraseña». */
  phone?: boolean;
  privacy?: boolean;
  quotes?: boolean;
}) {
  const api = useRef(client ?? accountsClient()).current;
  const [mode, setMode] = useState<Mode>(initial?.mode ?? "entrar");
  const [me, setMe] = useState<Me | null>(initial?.me ?? null);
  const [token, setToken] = useState<string | null>(null);
  const [resetToken, setResetToken] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [info, setInfo] = useState("");

  const load = async (t: string) => {
    try {
      setMe(await api.me(t));
      setToken(t);
    } catch (e) {
      if (e instanceof AccountError && e.status === 401) {
        sessionStore.clear();
        setToken(null);
        setMe(null);
      } else setError(clean(e));
    }
  };

  useEffect(() => {
    // Enlace del correo: se usa una vez y se borra de la barra de direcciones y del historial.
    const link = tokenFromHash(window.location.hash);
    if (link) {
      window.history.replaceState(
        window.history.state,
        "",
        window.location.pathname + window.location.search,
      );
      if (link.kind === "verificar")
        api.verify(link.token).then(
          () => setInfo("Correo confirmado. Ya puedes entrar."),
          (e) => setError(clean(e)),
        );
      else {
        setResetToken(link.token);
        setMode("nueva");
      }
    }
    const saved = sessionStore.get();
    if (saved) void load(saved);
  }, []);

  const run = async (work: () => Promise<void>) => {
    setBusy(true);
    setError("");
    setInfo("");
    try {
      await work();
    } catch (e) {
      setError(clean(e));
    } finally {
      setBusy(false);
    }
  };
  const field = (form: FormData, key: string) =>
    String(form.get(key) ?? "").trim();

  const onCreate = (ev: FormEvent<HTMLFormElement>) => {
    ev.preventDefault();
    const f = new FormData(ev.currentTarget);
    void run(async () => {
      const r = await api.register({
        name: field(f, "name"),
        ...(phone ? {} : { email: field(f, "email") }),
        password: String(f.get("password") ?? ""),
        ...(field(f, "phone") ? { phone: field(f, "phone") } : {}),
        ...(privacy ? { consent: f.get("consent") === "on" } : {}),
      });
      setInfo(r.message);
      setMode("entrar");
    });
  };
  const onLogin = (ev: FormEvent<HTMLFormElement>) => {
    ev.preventDefault();
    const f = new FormData(ev.currentTarget);
    void run(async () => {
      const r = await api.login(
        field(f, phone ? "phone" : "email"),
        String(f.get("password") ?? ""),
        phone,
      );
      sessionStore.set(r.token);
      await load(r.token);
    });
  };
  const onForgot = (ev: FormEvent<HTMLFormElement>) => {
    ev.preventDefault();
    const f = new FormData(ev.currentTarget);
    void run(async () => {
      setInfo((await api.forgot(field(f, "email"))).message);
      setMode("entrar");
    });
  };
  const onReset = (ev: FormEvent<HTMLFormElement>) => {
    ev.preventDefault();
    const f = new FormData(ev.currentTarget);
    void run(async () => {
      await api.reset(resetToken ?? "", String(f.get("password") ?? ""));
      setResetToken(null);
      setInfo("Contraseña cambiada. Entra con la nueva.");
      setMode("entrar");
    });
  };
  const onLogout = () =>
    void run(async () => {
      if (token) await api.logout(token).catch(() => undefined);
      sessionStore.clear();
      setToken(null);
      setMe(null);
    });
  const onDelete = (ev: FormEvent<HTMLFormElement>) => {
    ev.preventDefault();
    const f = new FormData(ev.currentTarget);
    void run(async () => {
      if (!token) return;
      await api.remove(token, String(f.get("password") ?? ""));
      sessionStore.clear();
      setToken(null);
      setMe(null);
      setInfo("Tu cuenta fue borrada.");
    });
  };
  const onConsent = () =>
    void run(async () => {
      if (!token) return;
      // Si el navegador bloquea el almacenamiento, la sesión solo vive en memoria.
      const saved = sessionStore.get();
      const checkSession = () => {
        if ((saved && saved !== token) || sessionStore.get() !== saved) {
          setToken(null);
          setMe(null);
          throw new AccountError("La sesión cambió. Vuelve a entrar.", 401);
        }
      };
      checkSession();
      const { consentAt, consentVersion } = await api.consent(token);
      checkSession();
      setMe((current) =>
        current ? { ...current, privacy: { consentAt, consentVersion } } : null,
      );
    });

  if (me)
    return (
      <section className="account-panel" aria-labelledby="account-title">
        <h2 id="account-title">Mi cuenta</h2>
        <p>Hola, {me.name}.</p>
        {me.loyalty && (
          <>
            <p className="price" aria-live="polite">
              {loyaltyHeadline(me.loyalty)}
            </p>
            {me.loyalty.eligible ? (
              <p className="notice">{LOYALTY_EXCEPTIONS_NOTE}</p>
            ) : (
              <p className="muted">{LOYALTY_EXCEPTIONS_NOTE}</p>
            )}
            <p className="muted">{LOYALTY_HOW_NOTE}</p>
          </>
        )}
        {privacy && !me.privacy?.consentAt ? (
          <div className="notice">
            <p>
              Acepta el uso de tus datos para guardar y mostrar tus
              cotizaciones. No guardamos datos de pago.
            </p>
            <button type="button" disabled={busy} onClick={onConsent}>
              Aceptar y continuar
            </button>
          </div>
        ) : null}
        {quotes && token && privacy && me.privacy?.consentAt ? (
          <SavedQuotesPanel client={api} token={token} />
        ) : null}
        {error ? (
          <p className="error" role="alert">
            {error}
          </p>
        ) : null}
        <p>
          <button type="button" onClick={onLogout} disabled={busy}>
            Salir
          </button>
        </p>
        <details>
          <summary>Borrar mi cuenta</summary>
          <form className="quote-form" onSubmit={onDelete}>
            <label>
              Tu contraseña
              <input
                name="password"
                type="password"
                autoComplete="current-password"
                required
              />
            </label>
            <button type="submit" disabled={busy}>
              Borrar mi cuenta
            </button>
          </form>
        </details>
      </section>
    );

  return (
    <section className="account-panel" aria-labelledby="account-title">
      <h2 id="account-title">Cuenta</h2>
      <p className="muted">
        Usa tu {phone ? "teléfono" : "correo"} para crear tu cuenta o iniciar
        sesión. Puedes seguir comprando como visitante, sin cuenta.
      </p>
      {info ? (
        <p className="notice" role="status">
          {info}
        </p>
      ) : null}
      {error ? (
        <p className="error" role="alert">
          {error}
        </p>
      ) : null}
      {mode === "crear" ? (
        <form className="quote-form" onSubmit={onCreate}>
          <label>
            Nombre
            <input
              name="name"
              autoComplete="name"
              required
              minLength={2}
              maxLength={80}
            />
          </label>
          {phone ? null : (
            <label>
              Correo
              <input name="email" type="email" autoComplete="email" required />
            </label>
          )}
          <label>
            Contraseña (mínimo 10 caracteres)
            <input
              name="password"
              type="password"
              autoComplete="new-password"
              required
              minLength={10}
              maxLength={72}
            />
          </label>
          {phone ? (
            <label>
              Teléfono (809, 829 o 849)
              <input
                name="phone"
                type="tel"
                autoComplete="tel"
                inputMode="tel"
                required
              />
            </label>
          ) : (
            <label>
              Teléfono (opcional, para reconocer tus compras en caja)
              <input name="phone" type="tel" autoComplete="tel" />
            </label>
          )}
          {privacy ? (
            <label className="account-consent">
              <input name="consent" type="checkbox" required />
              Acepto que MACGEN guarde los datos de mi cuenta y mis cotizaciones
              para mostrármelos y permitir que los repita.
            </label>
          ) : null}
          <button type="submit" className="buy" disabled={busy}>
            Crear mi cuenta
          </button>
          <button type="button" onClick={() => setMode("entrar")}>
            Ya tengo cuenta
          </button>
        </form>
      ) : mode === "olvide" ? (
        <form className="quote-form" onSubmit={onForgot}>
          <label>
            Correo
            <input name="email" type="email" autoComplete="email" required />
          </label>
          <button type="submit" className="buy" disabled={busy}>
            Enviarme un enlace
          </button>
          <button type="button" onClick={() => setMode("entrar")}>
            Volver
          </button>
        </form>
      ) : mode === "nueva" ? (
        <form className="quote-form" onSubmit={onReset}>
          <label>
            Contraseña nueva (mínimo 10 caracteres)
            <input
              name="password"
              type="password"
              autoComplete="new-password"
              required
              minLength={10}
              maxLength={72}
            />
          </label>
          <button type="submit" className="buy" disabled={busy}>
            Cambiar contraseña
          </button>
        </form>
      ) : (
        <form className="quote-form" onSubmit={onLogin}>
          {phone ? (
            <label>
              Teléfono
              <input
                name="phone"
                type="tel"
                autoComplete="tel"
                inputMode="tel"
                required
              />
            </label>
          ) : (
            <label>
              Correo
              <input name="email" type="email" autoComplete="email" required />
            </label>
          )}
          <label>
            Contraseña
            <input
              name="password"
              type="password"
              autoComplete="current-password"
              required
            />
          </label>
          <button type="submit" className="buy" disabled={busy}>
            Entrar
          </button>
          <button type="button" onClick={() => setMode("crear")}>
            Crear mi cuenta
          </button>
          {phone ? null : (
            <button type="button" onClick={() => setMode("olvide")}>
              Olvidé mi contraseña
            </button>
          )}
        </form>
      )}
    </section>
  );
}
