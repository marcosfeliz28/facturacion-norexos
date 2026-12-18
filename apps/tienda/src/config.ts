import { alertsBaseFrom } from "./avisos";
import type { Area } from "./types";

const env = import.meta.env as Record<string, string | undefined>;

// TODO(Marcos): números de PRUEBA, NO reales. Se sobrescriben en Render con
// VITE_WHATSAPP_MAQUILLAJE / VITE_WHATSAPP_SUPLEMENTOS / VITE_WHATSAPP_FAJAS_TENIS
// (formato libre, p. ej. +1 809 555 0100). Mientras sigan siendo de prueba, el
// botón de WhatsApp muestra «configuración pendiente» y no abre nada.
export const WHATSAPP_PLACEHOLDER: Record<Area, string> = {
  ropa: "",
  maquillaje: "+1-000-000-0001",
  suplementos: "+1-000-000-0002",
  "fajas-tenis": "+1-000-000-0003",
};

export const WHATSAPP_BY_AREA: Record<Area, string> = {
  ropa: env.VITE_WHATSAPP_ROPA || WHATSAPP_PLACEHOLDER.ropa,
  maquillaje: env.VITE_WHATSAPP_MAQUILLAJE || WHATSAPP_PLACEHOLDER.maquillaje,
  suplementos:
    env.VITE_WHATSAPP_SUPLEMENTOS || WHATSAPP_PLACEHOLDER.suplementos,
  "fajas-tenis":
    env.VITE_WHATSAPP_FAJAS_TENIS || WHATSAPP_PLACEHOLDER["fajas-tenis"],
};

// Botones que no deben existir hasta que haya con qué respaldarlos.
export const FEATURES = {
  whatsapp: true,
  transferencia: env.VITE_FEATURE_TRANSFERENCIA === "1", // TODO: datos bancarios de Marcos
  pagoInternet: env.VITE_FEATURE_PAGO_INTERNET === "1", // TODO: pasarela (F5), sin decidir
  // Cuentas y avance de fidelidad (30-nov). Apagado por defecto: Mi espacio sigue
  // con los botones «Próximamente». Encenderlo es decisión de Marcos y exige que
  // el servidor tenga STORE_ACCOUNTS_ENABLED=true o fidelidad activa.
  accounts: ["1", "true"].includes(
    String(env.VITE_ACCOUNTS_ENABLED ?? "")
      .trim()
      .toLowerCase(),
  ),
  // Cuentas por teléfono (WhatsApp). Debe coincidir con ACCOUNTS_LOGIN_MODE=phone en la API; sin él, por correo.
  accountsPhone:
    String(env.VITE_ACCOUNTS_LOGIN_MODE ?? "")
      .trim()
      .toLowerCase() === "phone",
  // Cotizaciones guardadas y derechos de datos: apagados hasta activación coordinada con la API.
  quotes: ["1", "true"].includes(
    String(env.VITE_FEATURE_STORE_QUOTES ?? "")
      .trim()
      .toLowerCase(),
  ),
  accountPrivacy: ["1", "true"].includes(
    String(env.VITE_FEATURE_ACCOUNT_PRIVACY ?? "")
      .trim()
      .toLowerCase(),
  ),
  // «Avísame cuando llegue». Dos interruptores: este (tienda) y STOCK_ALERTS_ENABLED
  // en la API (apagada responde 404 y el formulario no se muestra).
  avisos: env.VITE_FEATURE_STOCK_ALERTS === "1",
} as const;

/** API de cuentas: VITE_ACCOUNTS_API_URL o, si no, la hermana de VITE_CATALOG_API_URL (…/public/catalog → …/public/accounts). */
export function accountsApiUrl(
  accountsUrl: string | undefined,
  catalogUrl: string | undefined,
): string {
  const own = (accountsUrl ?? "").trim().replace(/\/+$/, "");
  if (own) return own;
  const catalog = (catalogUrl ?? "").trim().replace(/\/+$/, "");
  return /\/catalog$/.test(catalog)
    ? catalog.replace(/\/catalog$/, "/accounts")
    : "";
}
export const ACCOUNTS_API_URL = accountsApiUrl(
  env.VITE_ACCOUNTS_API_URL,
  env.VITE_CATALOG_API_URL,
);
/** Base de la API de avisos (derivada de VITE_CATALOG_API_URL); vacía = sin avisos. */
export const STOCK_ALERTS_BASE = alertsBaseFrom(
  (env.VITE_CATALOG_API_URL ?? "").trim(),
);
