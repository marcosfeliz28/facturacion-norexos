// Licencia de este equipo (Ajustes → Licencia). Solo aparece en la instalación
// local y solo para la administración. Funciona sin internet: todo va al
// servidor de esta PC. El diseño final lo hace el equipo de diseño.
import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { api, post } from "./api";
import {
  activationMessage,
  identityCopyText,
  limitText,
  licenseView,
  usageNotices,
} from "./licenseScreen";

export function LicenseSettings() {
  const client = useQueryClient();
  const status = useQuery({
    queryKey: ["local-license", "status"],
    queryFn: () => api("/local-license/status"),
    refetchInterval: 60000,
  });
  const identity = useQuery({
    queryKey: ["local-license", "identity"],
    queryFn: () => api("/local-license/identity"),
  });
  const usage = useQuery({
    queryKey: ["local-license", "usage"],
    queryFn: () => api("/local-license/usage"),
    refetchInterval: 60000,
  });
  const notices = usageNotices(usage.isError ? undefined : usage.data);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ ok: boolean; message: string } | null>(
    null,
  );
  const [copied, setCopied] = useState<"" | "ok" | "fail">("");
  const view = licenseView(status.isError ? undefined : status.data);
  const codes = identityCopyText(identity.data);

  const activate = async () => {
    setBusy(true);
    setResult(null);
    try {
      const next = await post("/local-license/activate", {
        license: text.trim(),
      });
      setResult({
        ok: licenseView(next).canSell,
        message: activationMessage(next),
      });
      if (licenseView(next).canSell) setText("");
    } catch (error) {
      setResult({ ok: false, message: activationMessage(undefined, error) });
    } finally {
      setBusy(false);
      await client.invalidateQueries({ queryKey: ["local-license"] });
    }
  };

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(codes);
      setCopied("ok");
    } catch {
      // Sin portapapeles: el texto queda visible para copiarlo a mano.
      setCopied("fail");
    }
  };

  return (
    <section
      className="license-settings"
      aria-labelledby="license-settings-title"
      aria-busy={status.isLoading || busy}
    >
      <div className="panel-heading">
        <h2 id="license-settings-title">Licencia de este equipo</h2>
      </div>
      <p>
        Funciona sin internet. La licencia es de pago único: la caja no vence.
      </p>

      {status.isLoading ? (
        <p role="status">Cargando la licencia…</p>
      ) : (
        <div
          className={`license-status license-status--${view.tone}`}
          role="status"
        >
          <strong>{view.title}</strong>
          <p>{view.message}</p>
          {view.supportLine && <p>{view.supportLine}</p>}
          {view.supportNotice && <p>{view.supportNotice}</p>}
        </div>
      )}

      {notices.map((notice) => (
        <p key={notice} role="alert" className="form-error">
          {notice}
        </p>
      ))}

      <h3>Límites de la licencia</h3>
      <ul aria-label="Límites de la licencia">
        {view.limits.map((row) => (
          <li key={row.label}>
            {row.label}: {limitText(row)}
          </li>
        ))}
      </ul>

      <h3>Datos de este equipo</h3>
      <p>Envíalos a Norexos al pedir la licencia. No son secretos.</p>
      <textarea
        readOnly
        rows={3}
        aria-label="Datos de este equipo"
        value={codes}
        onFocus={(event) => event.currentTarget.select()}
      />
      <button type="button" className="button" onClick={copy}>
        Copiar datos
      </button>
      {copied === "ok" && <p role="status">Datos copiados.</p>}
      {copied === "fail" && (
        <p role="status">
          No se pudo copiar. Selecciona el texto de arriba y cópialo a mano.
        </p>
      )}

      <h3>Activar licencia</h3>
      <label className="field">
        <span>Pega aquí el texto de la licencia</span>
        <textarea
          rows={4}
          value={text}
          onChange={(event) => setText(event.target.value)}
        />
      </label>
      <button
        type="button"
        className="button primary"
        disabled={busy || !text.trim()}
        onClick={activate}
      >
        {busy ? "Activando…" : "Activar"}
      </button>
      {result && (
        <p
          role={result.ok ? "status" : "alert"}
          className={result.ok ? undefined : "form-error"}
        >
          {result.message}
        </p>
      )}
    </section>
  );
}
