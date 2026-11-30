import { WHATSAPP_BY_AREA, WHATSAPP_PLACEHOLDER } from "./config";
import type { CartLine } from "./cart";
import type { Customer } from "./orders";
import { AREA_LABEL, type Area } from "./types";

export const AVISO = "Cotización / Proforma, no fiscal, ITBIS incluido, sujeto a disponibilidad.";
const MAX_ENCODED = 1800; // wa.me falla con textos muy largos

const money = (n: number) => `RD$ ${n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
export const digitsOf = (phone: string) => phone.replace(/\D/g, "");

/** Número de prueba (o ausente): no se debe abrir WhatsApp con él. */
export function isPlaceholderNumber(phone: string, area?: Area): boolean {
  const d = digitsOf(phone);
  if (d.length < 8) return true;
  if (/^1?000/.test(d)) return true;
  return area ? d === digitsOf(WHATSAPP_PLACEHOLDER[area]) : false;
}

export function buildSummary(area: Area, lines: CartLine[], c: Customer, orderNumber: string, maxEncoded = MAX_ENCODED): string {
  const total = lines.reduce((s, l) => s + l.price * l.qty, 0);
  const head = [`Hola, quiero esta cotización de ${AREA_LABEL[area]} (${orderNumber}):`, ""];
  const tail = ["", `Total: ${money(total)}`, AVISO, "", `Cliente: ${c.name.trim()}`, `Teléfono: ${c.phone.trim()}`];
  if (c.note.trim()) tail.push(`Nota: ${c.note.trim()}`);
  const fmt = (l: CartLine) => `- ${l.name}${l.label && l.label !== "Único" ? ` (${l.label})` : ""} x${l.qty} · ${money(l.price)} c/u = ${money(l.price * l.qty)}`;
  const body: string[] = [];
  for (let i = 0; i < lines.length; i++) {
    const rest = lines.length - i - 1;
    const more = `… y ${rest} producto(s) más`;
    const trial = [...head, ...body, fmt(lines[i]), ...(rest ? [more] : []), ...tail].join("\n");
    if (encodeURIComponent(trial).length > maxEncoded && i > 0) {
      body.push(`… y ${lines.length - i} producto(s) más`);
      break;
    }
    body.push(fmt(lines[i]));
  }
  return [...head, ...body, ...tail].join("\n");
}

/** https://wa.me/<solo dígitos>?text=<resumen codificado> */
export function buildWhatsAppUrl(phone: string, text: string): string {
  return `https://wa.me/${digitsOf(phone)}?text=${encodeURIComponent(text)}`;
}

export function whatsappFor(area: Area, lines: CartLine[], c: Customer, orderNumber: string): { url: string } | { pending: true } {
  const phone = WHATSAPP_BY_AREA[area];
  if (isPlaceholderNumber(phone, area)) return { pending: true };
  return { url: buildWhatsAppUrl(phone, buildSummary(area, lines, c, orderNumber)) };
}
