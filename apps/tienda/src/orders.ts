import { AccountError } from "./accounts";
import type { Area } from "./types";
import type { CartLine } from "./cart";
import { MAX_NAME, MAX_NOTE, MAX_PHONE } from "./limits";
import { whatsappFor } from "./whatsapp";

export interface Customer {
  name: string;
  phone: string;
  note: string;
}
export type Channel = "transferencia" | "whatsapp";
export interface QuoteResult {
  orderNumber: string;
  whatsappUrl?: string;
  saveNotice?: string;
  configPending?: boolean;
  /** El mensaje se recortó para caber en el enlace de WhatsApp. */ trimmed?: boolean;
}
export type QuoteSaver = (quote: {
  area: Area;
  total: number;
  lines: Array<{
    productId: string;
    variantId: string;
    name: string;
    variantLabel: string;
    quantity: number;
    unitPrice: number;
  }>;
}) => Promise<{ orderNumber: string }>;

export const CUENTA_BANCO_EJEMPLO =
  "TODO: datos bancarios (Marcos los define al final)";

export { MAX_NAME, MAX_NOTE, MAX_PHONE };
export interface FieldErrors {
  name?: string;
  phone?: string;
  note?: string;
}
export function validateCustomer(c: Customer): FieldErrors {
  const e: FieldErrors = {};
  if (c.name.trim().length < 2) e.name = "Escribe tu nombre.";
  else if (c.name.trim().length > MAX_NAME)
    e.name = `Máximo ${MAX_NAME} caracteres.`;
  const digits = c.phone.replace(/\D/g, "");
  if (!/^[\d\s()+-]+$/.test(c.phone) || digits.length < 7 || digits.length > 15)
    e.phone = "Teléfono no válido.";
  if (c.note.length > MAX_NOTE) e.note = `Máximo ${MAX_NOTE} caracteres.`;
  return e;
}

const orderNumber = () => {
  const d = new Date().toISOString().slice(2, 10).replace(/-/g, "");
  return `WEB-${d}-${Math.floor(Math.random() * 9000 + 1000)}`;
};

/**
 * Sin backend (hoy): el canal WhatsApp arma un enlace wa.me con el resumen y la
 * página lo abre. No guarda nada ni descuenta inventario: una cotización no es
 * una venta. Con número de prueba devuelve configPending.
 * TODO(F3): API de pedidos, PDF y transferencia.
 */
export async function submitQuote(
  group: Area,
  cart: CartLine[],
  customer: Customer,
  channel: Channel,
  save?: QuoteSaver,
): Promise<QuoteResult> {
  let n = orderNumber();
  let saveNotice: string | undefined;
  if (save) {
    try {
      const stored = await save({
        area: group,
        total: cart.reduce((sum, line) => sum + line.price * line.qty, 0),
        lines: cart.map((line) => ({
          productId: line.productId,
          variantId: line.variantId,
          name: line.name,
          variantLabel: line.label,
          quantity: line.qty,
          unitPrice: line.price,
        })),
      });
      n = stored.orderNumber;
    } catch (error) {
      const status = error instanceof AccountError ? error.status : 0;
      saveNotice =
        status === 429
          ? "No se guardó en tu cuenta porque alcanzaste el límite de cotizaciones."
          : status === 400 || status === 409
            ? "No se guardó en tu cuenta. Revisa la disponibilidad y los precios del catálogo."
            : status === 403
              ? "Revisa el consentimiento en Mi espacio para guardar cotizaciones."
              : "No pudimos confirmar el guardado. Puedes continuar por WhatsApp sin guardar.";
    }
  }
  const result = { orderNumber: n, ...(saveNotice ? { saveNotice } : {}) };
  if (channel !== "whatsapp") return { ...result, configPending: true };
  const r = whatsappFor(group, cart, customer, n);
  return "url" in r
    ? { ...result, whatsappUrl: r.url, trimmed: r.trimmed }
    : { ...result, configPending: true };
}
