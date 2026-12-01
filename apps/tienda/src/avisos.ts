import type { Variant } from "./types";

// «Avísame cuando llegue»: cliente de la API pública de avisos de reposición
// (POST /api/public/stock-alerts). Solo habla con la API propia, sin cookies.
// Dos interruptores: el de la tienda (VITE_FEATURE_STOCK_ALERTS, ver config.ts)
// y el de la API (STOCK_ALERTS_ENABLED: apagado responde 404 y no se muestra).

/** Base de la API de avisos, derivada de VITE_CATALOG_API_URL (…/api/public/catalog). */
export function alertsBaseFrom(catalogApiUrl: string): string {
  const url = catalogApiUrl.trim().replace(/\/+$/, "");
  return /\/api\/public\/catalog$/.test(url) ? url.replace(/catalog$/, "stock-alerts") : "";
}

/** ¿La API tiene los avisos encendidos? 200 {enabled:true} sí; 404, error o cualquier otra cosa no. */
export async function checkAlertsEnabled(base: string, fetchImpl: typeof fetch = fetch): Promise<boolean> {
  if (!base) return false;
  try {
    const r = await fetchImpl(`${base}/status`, { method: "GET", headers: { accept: "application/json" }, credentials: "omit" });
    if (!r.ok) return false;
    const body = (await r.json()) as { enabled?: unknown };
    return body.enabled === true;
  } catch {
    return false;
  }
}

/** El formulario se ofrece solo con el interruptor encendido y para una variante agotada. */
export const offerAlert = (variant: Variant | undefined, enabled: boolean): boolean => enabled && variant?.availability === "agotado";

export type AlertInput = { email: string; consent: boolean; website: string };

// Misma idea que la API (que valida a fondo): aquí solo se evita el viaje inútil.
const EMAIL = /^[^\s@]+@[^\s@.]+(?:\.[^\s@.]+)+$/;

export function validateAlertInput(input: { email: string; consent: boolean }): { email?: string; consent?: string } {
  const email = input.email.trim();
  const errors: { email?: string; consent?: string } = {};
  if (!email) errors.email = "Escribe tu correo.";
  else if (email.length > 254 || !EMAIL.test(email)) errors.email = "Escribe un correo válido, por ejemplo nombre@correo.com.";
  if (!input.consent) errors.consent = "Marca la casilla para recibir el aviso.";
  return errors;
}

export type AlertResult = { kind: "ok" } | { kind: "invalid" } | { kind: "limit" } | { kind: "off" } | { kind: "error" };

export async function submitAlert(
  base: string,
  body: { email: string; variantId: string; consent: boolean; website: string },
  fetchImpl: typeof fetch = fetch,
): Promise<AlertResult> {
  try {
    const r = await fetchImpl(base, {
      method: "POST",
      headers: { "content-type": "application/json", accept: "application/json" },
      credentials: "omit",
      body: JSON.stringify({ email: body.email.trim(), variantId: body.variantId, consent: body.consent, website: body.website }),
    });
    if (r.status === 202 || r.status === 200) return { kind: "ok" };
    if (r.status === 400) return { kind: "invalid" };
    if (r.status === 429) return { kind: "limit" };
    if (r.status === 404) return { kind: "off" };
    return { kind: "error" };
  } catch {
    return { kind: "error" };
  }
}

export type AlertView = {
  status: "invalid-input" | "done" | "error";
  message: string;
  errors?: { email?: string; consent?: string };
};

/** Valida, envía y devuelve lo que la pantalla debe decir (sin tocar el DOM). */
export async function runAlertSubmit(
  input: AlertInput,
  variantId: string,
  send: (body: { email: string; variantId: string; consent: boolean; website: string }) => Promise<AlertResult>,
): Promise<AlertView> {
  const errors = validateAlertInput(input);
  if (errors.email || errors.consent) return { status: "invalid-input", message: "Revisa los datos marcados.", errors };
  const r = await send({ email: input.email, variantId, consent: input.consent, website: input.website });
  switch (r.kind) {
    case "ok":
      return { status: "done", message: "Revisa tu correo para confirmar el aviso. Si no lo ves, mira en spam o correo no deseado." };
    case "invalid":
      return { status: "error", message: "No pudimos aceptar esos datos. Revisa tu correo e intenta de nuevo." };
    case "limit":
      return { status: "error", message: "Demasiados intentos. Espera unos minutos y vuelve a intentarlo." };
    case "off":
      return { status: "error", message: "Los avisos no están disponibles por ahora." };
    default:
      return { status: "error", message: "No pudimos registrar tu aviso. Intenta de nuevo en un momento." };
  }
}
