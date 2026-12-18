import { AccountError, type SavedQuote } from "./accounts";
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
  confirmedLines?: CartLine[];
  /** Hay referencia, pero no se pudieron confirmar los importes. El PDF solo puede ser un borrador. */
  referenceOnly?: boolean;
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
}) => Promise<{ orderNumber: string; stored?: SavedQuote }>;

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

/** El servidor confirma el detalle de la cotización. Nunca completar precios con el carrito. */
function confirmedDetail(
  group: Area,
  number: string,
  quote?: SavedQuote,
): CartLine[] | undefined {
  if (
    !quote ||
    quote.number !== number ||
    quote.area !== group ||
    !Array.isArray(quote.lines) ||
    !quote.lines.length
  )
    return;
  const lines: CartLine[] = [];
  let cents = 0;
  for (const line of quote.lines) {
    if (
      !line ||
      typeof line.name !== "string" ||
      !line.name.trim() ||
      typeof line.variantId !== "string" ||
      (line.variantLabel != null && typeof line.variantLabel !== "string") ||
      !Number.isInteger(line.quantity) ||
      line.quantity < 1 ||
      !Number.isFinite(line.unitPrice) ||
      line.unitPrice < 0
    )
      return;
    cents += Math.round(line.unitPrice * 100) * line.quantity;
    lines.push({
      variantId: line.variantId,
      productId: line.productId ?? "",
      slug: "",
      name: line.name,
      label: line.variantLabel ?? "",
      qty: line.quantity,
      price: line.unitPrice,
    });
  }
  if (Number.isSafeInteger(cents) && cents / 100 === quote.total) return lines;
}

/** El guardado es opcional. El enlace y la proforma usan el mismo detalle. */
export async function submitQuote(
  group: Area,
  cart: CartLine[],
  customer: Customer,
  channel: Channel,
  save?: QuoteSaver,
  to: Area = group,
): Promise<QuoteResult> {
  let n = orderNumber();
  // Comprobar el destino elegido antes de consumir el cupo de la cuenta.
  let link =
    channel === "whatsapp"
      ? whatsappFor(group, cart, customer, n, to)
      : undefined;
  if (link && "pending" in link) return { orderNumber: n, configPending: true };
  let saveNotice: string | undefined;
  let confirmedLines: CartLine[] | undefined;
  let referenceOnly = false;
  if (save) {
    try {
      const result = await save({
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
      n = result.orderNumber;
      if (channel === "whatsapp") {
        confirmedLines = confirmedDetail(group, n, result.stored);
        referenceOnly = !confirmedLines;
        link = whatsappFor(
          group,
          confirmedLines ?? [],
          customer,
          n,
          to,
          undefined,
          referenceOnly ? "reference" : "saved",
        );
      }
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
  return {
    orderNumber: n,
    ...(saveNotice ? { saveNotice } : {}),
    ...(confirmedLines ? { confirmedLines } : {}),
    ...(referenceOnly ? { referenceOnly } : {}),
    ...(link && "url" in link
      ? { whatsappUrl: link.url, trimmed: link.trimmed }
      : { configPending: true }),
  };
}
