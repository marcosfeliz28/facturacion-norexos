import type { Area } from "./types";
import type { CartLine } from "./cart";

export interface Customer { name: string; phone: string; note: string }
export type Channel = "transferencia" | "whatsapp";
export interface QuoteResult { orderNumber: string }

// TODO(F3, decisiones de Marcos pendientes): valores de EJEMPLO, no son reales.
export const WHATSAPP_VENDEDORA_EJEMPLO: Record<Area, string> = {
  maquillaje: "+1-000-000-0001",
  suplementos: "+1-000-000-0002",
  "fajas-tenis": "+1-000-000-0003",
};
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

/**
 * STUB: no envía nada ni descuenta inventario. Una cotización no es una venta.
 * TODO(F3): conectar API de pedidos, PDF, WhatsApp y transferencia.
 */
export async function submitQuote(
  _group: Area,
  _cart: CartLine[],
  _customer: Customer,
  _channel: Channel,
): Promise<QuoteResult> {
  return { orderNumber: "WEB-2026-0001" };
}
