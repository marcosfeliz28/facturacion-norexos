import type { CartLine } from "./cart";
import { formatRD } from "./format";
import { AVISO } from "./whatsapp";

/**
 * PDF de «Cotización / Proforma» hecho a mano en el navegador (pedido de Marcos, 16-dic):
 * sin librerías ni servidor, solo texto con Helvetica. No lleva datos personales del cliente.
 */
export interface Proforma {
  orderNumber: string;
  date: Date;
  area: string;
  lines: CartLine[];
}

const W = 595,
  H = 842,
  LEFT = 50,
  RIGHT = 545,
  ROW = 16,
  TOP = 700,
  BOTTOM = 110;

// Helvetica guarda los acentos del español en WinAnsi (latin1); lo demás se simplifica.
const latin1 = (t: string) =>
  t
    .replace(/[…]/g, "...")
    .replace(/[–—]/g, "-")
    .replace(/[“”]/g, '"')
    .replace(/[‘’]/g, "'")
    .replace(/[^\x20-\xff]/g, "?");
const pdfText = (t: string) =>
  `(${latin1(t).replace(/[()\\]/g, (m) => `\\${m}`)})`;
// Ancho aproximado en Helvetica (milésimas de em) para alinear cifras a la derecha.
const widthOf = (t: string, size: number) =>
  ([...t].reduce(
    (s, ch) =>
      s +
      (/[0-9$]/.test(ch)
        ? 556
        : /[ .,:]/.test(ch)
          ? 278
          : /[RD]/.test(ch)
            ? 722
            : 556),
    0,
  ) *
    size) /
  1000;
const clip = (t: string, max: number) =>
  t.length <= max ? t : `${t.slice(0, max - 3)}...`;

function page(
  lines: CartLine[],
  p: Proforma,
  pageNo: number,
  pages: number,
  last: boolean,
  total: number,
): string {
  const ops: string[] = [];
  const text = (x: number, y: number, t: string, size = 10, bold = false) =>
    ops.push(
      `BT /${bold ? "F2" : "F1"} ${size} Tf ${x.toFixed(1)} ${y} Td ${pdfText(t)} Tj ET`,
    );
  const right = (x: number, y: number, t: string, size = 10, bold = false) =>
    text(x - widthOf(t, size), y, t, size, bold);
  const rule = (y: number, w = 0.6) =>
    ops.push(`${w} w ${LEFT} ${y} m ${RIGHT} ${y} l S`);
  const d = p.date;
  text(LEFT, 790, "MACGEN", 26, true);
  text(LEFT, 768, "Cotización / Proforma", 13);
  right(RIGHT, 792, `No. ${p.orderNumber}`, 10, true);
  right(
    RIGHT,
    778,
    `Fecha: ${String(d.getDate()).padStart(2, "0")}/${String(d.getMonth() + 1).padStart(2, "0")}/${d.getFullYear()}`,
  );
  right(RIGHT, 764, `Área: ${p.area}`);
  rule(745, 1.2);
  text(LEFT, 722, "Producto", 10, true);
  right(395, 722, "Cant.", 10, true);
  right(470, 722, "Precio", 10, true);
  right(RIGHT, 722, "Subtotal", 10, true);
  rule(714);
  let y = TOP;
  for (const l of lines) {
    text(
      LEFT,
      y,
      clip(
        `${l.name}${l.label && l.label !== "Único" ? ` (${l.label})` : ""}`,
        58,
      ),
    );
    right(395, y, String(l.qty));
    right(470, y, formatRD(l.price));
    right(RIGHT, y, formatRD(l.price * l.qty));
    y -= ROW;
  }
  if (last) {
    rule(y + ROW - 6);
    right(RIGHT, y - 8, `Total: ${formatRD(total)}`, 12, true);
    text(LEFT, y - 36, AVISO, 9);
    text(
      LEFT,
      y - 50,
      "Precios en RD$. La disponibilidad la confirma la asesora por WhatsApp.",
      9,
    );
  }
  rule(70, 0.4);
  text(LEFT, 56, "MACGEN · Santo Domingo", 8);
  right(RIGHT, 56, `Página ${pageNo} de ${pages}`, 8);
  return ops.join("\n");
}

export function buildProformaPdf(p: Proforma): Uint8Array<ArrayBuffer> {
  const total = p.lines.reduce((s, l) => s + l.price * l.qty, 0);
  const perPage = Math.floor((TOP - BOTTOM) / ROW);
  const chunks: CartLine[][] = [];
  for (let i = 0; i < Math.max(p.lines.length, 1); i += perPage)
    chunks.push(p.lines.slice(i, i + perPage));
  // Objetos: 1 catálogo, 2 páginas, 3-4 fuentes, luego página + contenido por cada hoja.
  const objs: string[] = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "",
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>",
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>",
  ];
  const kids: string[] = [];
  chunks.forEach((chunk, i) => {
    const stream = page(
      chunk,
      p,
      i + 1,
      chunks.length,
      i === chunks.length - 1,
      total,
    );
    const pageId = objs.length + 1;
    kids.push(`${pageId} 0 R`);
    objs.push(
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${W} ${H}] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents ${pageId + 1} 0 R >>`,
    );
    objs.push(`<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`);
  });
  objs[1] = `<< /Type /Pages /Kids [${kids.join(" ")}] /Count ${kids.length} >>`;
  let out = "%PDF-1.4\n%\xe2\xe3\xcf\xd3\n";
  const offsets = objs.map((body, i) => {
    const at = out.length;
    out += `${i + 1} 0 obj\n${body}\nendobj\n`;
    return at;
  });
  const xref = out.length;
  out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n${offsets.map((o) => `${String(o).padStart(10, "0")} 00000 n \n`).join("")}`;
  out += `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Uint8Array.from(out, (ch) => ch.charCodeAt(0));
}
