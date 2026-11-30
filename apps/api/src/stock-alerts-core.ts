import { randomBytes } from "node:crypto";

// Avisos de reposición de la tienda: piezas puras (sin base ni red) para poder
// probarlas a fondo. Docs: docs/tienda/AVISOS_REPOSICION.md.

/** Mismo tenant por defecto que la rama producto-nexora. */
export const DEFAULT_TENANT_ID = "00000000-0000-0000-0000-000000000001";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const isUuid = (v: unknown): v is string =>
  typeof v === "string" && UUID.test(v);

// Dirección práctica (RFC 5322 simplificado): parte local de caracteres
// «atom», dominio con etiquetas LDH y al menos un punto, TLD de 2+ letras.
// Sin comillas, sin comentarios, sin Unicode, sin espacios ni saltos de línea.
const LOCAL =
  /^[a-z0-9!#$%&'*+/=?^_`{|}~-]+(?:\.[a-z0-9!#$%&'*+/=?^_`{|}~-]+)*$/;
const LABEL = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;
const TLD = /^[a-z]{2,24}$/;

/** Correo normalizado (minúsculas) o null si no es válido. */
export function parseEmail(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const email = raw.trim().toLowerCase();
  if (email.length < 6 || email.length > 254) return null;
  const at = email.indexOf("@");
  if (at < 1 || at !== email.lastIndexOf("@")) return null;
  const local = email.slice(0, at);
  const domain = email.slice(at + 1);
  if (local.length > 64 || !LOCAL.test(local)) return null;
  const labels = domain.split(".");
  if (labels.length < 2) return null;
  if (!labels.every((l) => LABEL.test(l))) return null;
  if (!TLD.test(labels[labels.length - 1]!)) return null;
  return email;
}

/** «a***@c***.com»: lo único que se registra en logs. Nunca el correo completo. */
export function maskEmail(email: string): string {
  const at = email.indexOf("@");
  if (at < 1) return "***";
  const dot = email.lastIndexOf(".");
  const domain = email.slice(at + 1);
  const tld = dot > at ? email.slice(dot) : "";
  const head = domain.slice(0, 1);
  return `${email[0]}${"*".repeat(3)}@${head}${"*".repeat(3)}${tld}`;
}

/** Token aleatorio de 256 bits (43 caracteres base64url). */
export const newToken = () => randomBytes(32).toString("base64url");
export const isToken = (v: unknown): v is string =>
  typeof v === "string" && /^[A-Za-z0-9_-]{43}$/.test(v);

const cleanUrl = (v: string | undefined) => {
  const s = (v ?? "").trim().replace(/\/+$/, "");
  return /^https?:\/\/[^\s]+$/i.test(s) ? s : "";
};

export type StockAlertConfig = {
  enabled: boolean;
  tenantId: string;
  /** Base pública de ESTA API (los enlaces de confirmar y de baja apuntan aquí). */
  apiUrl: string;
  /** Base de la tienda (el enlace al producto). */
  storeUrl: string;
};

/** Se lee del entorno en cada uso: apagar o encender no requiere reiniciar pruebas. */
export function stockAlertConfig(
  env: Record<string, string | undefined> = process.env,
): StockAlertConfig {
  const flag = (env.STOCK_ALERTS_ENABLED ?? "").trim().toLowerCase();
  const tenant = (env.STOCK_ALERT_TENANT_ID ?? "").trim();
  return {
    enabled: flag === "true" || flag === "1",
    tenantId: isUuid(tenant) ? tenant.toLowerCase() : DEFAULT_TENANT_ID,
    apiUrl: cleanUrl(env.STOCK_ALERT_API_URL),
    storeUrl: cleanUrl(env.STOCK_ALERT_STORE_URL),
  };
}

export type Rendered = { subject: string; text: string };
// Sin saltos de línea ni caracteres de control (cabeceras de correo).
const oneLine = (s: string, max = 80) =>
  [...s]
    .map((c) => (c.charCodeAt(0) < 32 || c.charCodeAt(0) === 127 ? " " : c))
    .join("")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, max);

type Common = {
  productName: string;
  variantLabel: string;
  unsubscribeUrl: string;
};
const what = (c: Common) => {
  const name = oneLine(c.productName);
  const label = oneLine(c.variantLabel, 60);
  return label && label !== "Único" ? `${name} (${label})` : name;
};

export function renderConfirmEmail(
  c: Common & { confirmUrl: string },
): Rendered {
  return {
    subject: "Confirma tu aviso de reposición",
    text: [
      "Hola,",
      "",
      `Pediste que te avisemos cuando llegue ${what(c)}.`,
      "Para activar el aviso, confirma tu correo aquí:",
      c.confirmUrl,
      "",
      "Si no lo pediste tú, ignora este mensaje: no recibirás nada más.",
      "",
      "Darte de baja:",
      c.unsubscribeUrl,
    ].join("\n"),
  };
}

export function renderRestockEmail(
  c: Common & { productUrl: string },
): Rendered {
  return {
    subject: `Ya llegó: ${oneLine(c.productName, 60)}`,
    text: [
      "Hola,",
      "",
      `Buenas noticias: ya llegó ${what(c)}.`,
      "Míralo aquí antes de que se agote:",
      c.productUrl,
      "",
      "Este fue tu único aviso para este producto.",
      "Darte de baja:",
      c.unsubscribeUrl,
    ].join("\n"),
  };
}
