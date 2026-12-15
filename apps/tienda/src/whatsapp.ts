import { WHATSAPP_BY_AREA, WHATSAPP_PLACEHOLDER } from "./config";
import type { CartLine } from "./cart";
import { MAX_NAME, MAX_NOTE, MAX_PHONE } from "./limits";
import type { Customer } from "./orders";
import { AREA_LABEL, type Area } from "./types";

export const AVISO = "Cotización / Proforma, no fiscal, ITBIS incluido, sujeto a disponibilidad.";
/** Texto codificado máximo: con el prefijo wa.me el enlace completo queda bajo ~1900 (límite práctico 2000). */
export const MAX_ENCODED = 1800;

const money = (n: number) => `RD$ ${n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
export const digitsOf = (phone: string) => phone.replace(/\D/g, "");

/** Número de prueba (o ausente): no se debe abrir WhatsApp con él. */
export function isPlaceholderNumber(phone: string, area?: Area): boolean {
  const d = digitsOf(phone);
  if (d.length < 8) return true;
  if (/^1?000/.test(d)) return true;
  return area ? d === digitsOf(WHATSAPP_PLACEHOLDER[area]) : false;
}

export interface Summary { text: string; /** Se acortó algo (productos, nota, nombre) para que el enlace no pase del límite. */ trimmed: boolean }

const enc = (t: string) => encodeURIComponent(t).length;
/** Recorta por caracteres (no parte emojis) y marca el corte con «…». */
const clip = (t: string, max: number) => {
  const chars = Array.from(t);
  return chars.length <= max ? t : `${chars.slice(0, Math.max(0, max - 1)).join("")}…`;
};

export function buildSummaryDetailed(area: Area, lines: CartLine[], c: Customer, orderNumber: string, maxEncoded = MAX_ENCODED): Summary {
  const total = lines.reduce((s, l) => s + l.price * l.qty, 0);
  const head = [`Hola, quiero esta cotización de ${AREA_LABEL[area]} (${orderNumber}):`, ""];
  const assemble = (lim: { name: number; note: number; item: number }) => {
    const name = clip(c.name.trim(), lim.name);
    const note = clip(c.note.trim(), lim.note);
    let trimmed = name !== c.name.trim() || note !== c.note.trim();
    const tail = ["", `Total: ${money(total)}`, AVISO, "", `Cliente: ${name}`, `Teléfono: ${clip(c.phone.trim(), MAX_PHONE)}`];
    if (note) tail.push(`Nota: ${note}`);
    const fmt = (l: CartLine) => {
      const itemName = clip(l.name, lim.item);
      if (itemName !== l.name) trimmed = true;
      return `- ${itemName}${l.label && l.label !== "Único" ? ` (${clip(l.label, 60)})` : ""} x${l.qty} · ${money(l.price)} c/u = ${money(l.price * l.qty)}`;
    };
    const body: string[] = [];
    for (let i = 0; i < lines.length; i++) {
      const rest = lines.length - i - 1;
      const more = `… y ${rest} producto(s) más`;
      const trial = [...head, ...body, fmt(lines[i]), ...(rest ? [more] : []), ...tail].join("\n");
      if (enc(trial) > maxEncoded && i > 0) {
        body.push(`… y ${lines.length - i} producto(s) más`);
        trimmed = true;
        break;
      }
      body.push(fmt(lines[i]));
    }
    return { text: [...head, ...body, ...tail].join("\n"), trimmed };
  };
  const lim = { name: MAX_NAME, note: MAX_NOTE, item: 160 };
  let r = assemble(lim);
  // Si ni con un solo producto cabe, se acortan primero la nota, luego el nombre y al final el producto.
  for (const [key, floor] of [["note", 0], ["name", 4], ["item", 12]] as const) {
    while (enc(r.text) > maxEncoded && lim[key] > floor) {
      lim[key] = Math.max(floor, Math.floor(lim[key] / 2));
      r = assemble(lim);
      r.trimmed = true;
    }
  }
  return r;
}

export const buildSummary = (area: Area, lines: CartLine[], c: Customer, orderNumber: string, maxEncoded = MAX_ENCODED): string =>
  buildSummaryDetailed(area, lines, c, orderNumber, maxEncoded).text;

/** https://wa.me/<solo dígitos>?text=<resumen codificado> */
export function buildWhatsAppUrl(phone: string, text: string): string {
  return `https://wa.me/${digitsOf(phone)}?text=${encodeURIComponent(text)}`;
}

export function whatsappFor(area: Area, lines: CartLine[], c: Customer, orderNumber: string): { url: string; trimmed: boolean } | { pending: true } {
  const phone = WHATSAPP_BY_AREA[area];
  if (isPlaceholderNumber(phone, area)) return { pending: true };
  const summary = buildSummaryDetailed(area, lines, c, orderNumber);
  return { url: buildWhatsAppUrl(phone, summary.text), trimmed: summary.trimmed };
}

export function contactNumber(value: string): string | null {
  if (!/^\+?[\d ().-]+$/.test(value.trim()) || isPlaceholderNumber(value)) return null;
  const local = digitsOf(value).replace(/^1/, "");
  return /^(809|829|849)(?!555|[2-9]11)[2-9]\d{6}$/.test(local) ? "1" + local : null;
}

/** Una consulta sin identificar al cliente, registrar pedido ni vaciar la selección. */
export function directChat(area: Area, lines: readonly CartLine[], phone = WHATSAPP_BY_AREA[area]) {
  if (!lines.length) return null;
  const destination = contactNumber(phone);
  const text = [
    "Hola, MACGEN. ¿Me confirman precio y disponibilidad de " + AREA_LABEL[area] + "?",
    ...lines.map((l, i) => (i + 1) + ". " + l.name +
      (l.label && l.label !== "Único" ? " (" + l.label + ")" : "") +
      " × " + l.qty + " — " + money(l.qty * l.price)),
    "Total de referencia " + money(lines.reduce((sum, l) => sum + l.qty * l.price, 0)) + " con ITBIS.",
  ].join("\n");
  const long = enc(text) > MAX_ENCODED;
  const url = destination ? (long ? "https://wa.me/" + destination : buildWhatsAppUrl(destination, text)) : null;
  return { text, long, url };
}
