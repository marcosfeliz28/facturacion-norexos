// N1-035: conector de existencias en vivo de la tienda (MACGEN). Parte pura:
// configuración, estado público, firma y horario. APAGADO por defecto: sin
// STOCK_VIVO_ENABLED=on no se crea conexión, bucle ni nada.
import { createHash, createHmac } from "node:crypto";
import { availabilityOf } from "../public-catalog-core";

/** Lo único que sale de Nexora por variante: nunca cantidades, costos ni SKU. */
export type Estado = "disponible" | "pocas" | "agotado" | "consultar";
export const ESTADOS: readonly Estado[] = [
  "disponible",
  "pocas",
  "agotado",
  "consultar",
];

/** Candado de sesión del lector único. NO es 734918203 (el del disparador). */
export const CANDADO_LECTOR = 735035035;
export const LATIDO_MS = 60_000;
export const LOTE_EVENTOS = 500;
export const MAX_CAMBIOS_POR_ENVIO = 200;
export const RUTA_INGESTA = "/ingest";
/** Versión del protocolo lector ↔ receptor ↔ pestaña (acta N1-035 §2). */
export const V = 2;

export type ConfigStockVivo = {
  enabled: boolean;
  url: string;
  secret: string;
  rama: string;
  intervaloMs: number;
  conciliarCadaMs: number;
  /** Variantes de Ropa pedidas por el receptor (correspondencia privada). */
  ropa: boolean;
};

const entero = (
  v: string | undefined,
  min: number,
  max: number,
  def: number,
) => {
  const n = Number(v);
  return Number.isInteger(n) && n >= min && n <= max ? n : def;
};

/** Solo https, salvo localhost (pruebas). */
export const urlValida = (u: string) => {
  try {
    const x = new URL(u);
    if (x.username || x.password) return false;
    return (
      x.protocol === "https:" ||
      (x.protocol === "http:" &&
        ["127.0.0.1", "localhost", "[::1]"].includes(x.hostname))
    );
  } catch {
    return false;
  }
};

export function configStockVivo(
  env: Record<string, string | undefined> = process.env,
): ConfigStockVivo {
  return {
    enabled: env.STOCK_VIVO_ENABLED?.trim() === "on",
    url: (env.STOCK_VIVO_URL ?? "").trim().replace(/\/+$/, ""),
    secret: env.STOCK_VIVO_SECRET ?? "",
    rama: env.PUBLIC_CATALOG_BRANCH?.trim() || "main",
    intervaloMs: entero(env.STOCK_VIVO_INTERVALO_MS, 1000, 2000, 1500),
    conciliarCadaMs:
      entero(env.STOCK_VIVO_CONCILIAR_HORAS, 1, 24, 6) * 3_600_000,
    ropa: env.STOCK_VIVO_ROPA?.trim() === "on",
  };
}

/** Motivo para no arrancar aunque la bandera esté encendida (sin repetir el secreto). */
export const configInvalida = (c: ConfigStockVivo) =>
  !urlValida(c.url)
    ? "STOCK_VIVO_URL debe ser https (o localhost en pruebas)"
    : c.secret.length < 32
      ? "STOCK_VIVO_SECRET debe tener al menos 32 caracteres"
      : null;

/**
 * Estado público de una variante. No publicada, precio ≤ 0 o dato dudoso
 * (no finito) → «consultar»; si no, el mismo corte que la ruta pública.
 */
export function estadoDe(v: {
  publicada: boolean;
  price: number;
  sellable: number;
}): Estado {
  if (!v.publicada || !Number.isFinite(v.price) || !(v.price > 0))
    return "consultar";
  if (!Number.isFinite(v.sellable)) return "consultar";
  return availabilityOf(v.sellable);
}

/** Texto firmado: marca de tiempo, método y ruta, y el cuerpo (que lleva el seq). */
export const textoFirmado = (ts: string, cuerpo: string) =>
  `${ts}\nPOST ${RUTA_INGESTA}\n${cuerpo}`;
export const firmar = (secret: string, ts: string, cuerpo: string) =>
  createHmac("sha256", secret).update(textoFirmado(ts, cuerpo)).digest("hex");

/** Huella de un cuerpo enviado: el acuse del receptor debe traer la misma. */
export const huella = (cuerpo: string) =>
  createHash("sha256").update(cuerpo).digest("hex");

/**
 * Próxima conciliación diaria: 00:05 en Santo Domingo, después de `ahora`.
 * shortcut: RD es UTC−4 fijo (sin horario de verano); si eso cambia, usar Intl.
 */
export function proximaConciliacionRD(ahora: number) {
  const d = new Date(ahora);
  let t = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), 4, 5);
  while (t <= ahora) t += 86_400_000;
  return t;
}

/**
 * Deduplicación: lo último que el receptor confirmó por variante. Solo se
 * envía lo que cambia. En una conciliación completa, lo que ya no aparece
 * pasa a «consultar» (dejó de publicarse).
 */
export function diferencias(
  enviado: ReadonlyMap<string, Estado>,
  nuevos: ReadonlyMap<string, Estado>,
  completa: boolean,
) {
  const out: { id: string; estado: Estado }[] = [];
  for (const [id, estado] of nuevos)
    if (enviado.get(id) !== estado) out.push({ id, estado });
  if (completa)
    for (const [id, estado] of enviado)
      if (!nuevos.has(id) && estado !== "consultar")
        out.push({ id, estado: "consultar" });
  return out;
}
