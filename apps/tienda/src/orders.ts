import type { Area } from "./types";
import type { CartLine } from "./cart";
import { whatsappFor } from "./whatsapp";

export interface Customer { name: string; phone: string; note: string }
export type Channel = "transferencia" | "whatsapp";
export interface QuoteResult { orderNumber: string; whatsappUrl?: string; configPending?: boolean }

export const CUENTA_BANCO_EJEMPLO = "TODO: datos bancarios (Marcos los define al final)";

export interface FieldErrors { name?: string; phone?: string; note?: string }
export function validateCustomer(c: Customer): FieldErrors {
  const e: FieldErrors = {};
  if (c.name.trim().length < 2) e.name = "Escribe tu nombre.";
  const digits = c.phone.replace(/\D/g, "");
  if (!/^[\d\s()+-]+$/.test(c.phone) || digits.length < 7 || digits.length > 15) e.phone = "Teléfono no válido.";
  if (c.note.length > 500) e.note = "Máximo 500 caracteres.";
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
): Promise<QuoteResult> {
  const n = orderNumber();
  if (channel !== "whatsapp") return { orderNumber: n, configPending: true };
  const r = whatsappFor(group, cart, customer, n);
  return "url" in r ? { orderNumber: n, whatsappUrl: r.url } : { orderNumber: n, configPending: true };
}
