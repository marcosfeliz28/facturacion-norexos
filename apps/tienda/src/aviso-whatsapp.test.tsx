import { renderToString as render } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { addToCart, emptyCarts } from "./cart";
import { LegalLinks } from "./legal";
import { mockCatalog } from "./mock";
import { QuoteView } from "./pages";

const renderToString = (node: Parameters<typeof render>[0]) => render(node).replaceAll("<!-- -->", "");

const AVISO_TEXTO = "Al abrir WhatsApp, se cargará un borrador con tu nombre, teléfono, selección y nota, si la escribiste, dirigido a la asesora que elegiste. Tú decides si lo envías. No es una compra. No incluyas datos sensibles.";

function lineasDeMaquillaje() {
  const base = mockCatalog.items.find((p) => p.area === "maquillaje")!;
  const variant = base.variants.find((v) => v.availability !== "agotado")!;
  const r = addToCart(emptyCarts(), "maquillaje", base, variant.id);
  if (!r.ok) throw new Error("no se pudo preparar la prueba");
  return r.carts.maquillaje;
}

describe("aviso previo al botón de WhatsApp (borrador, 19-dic)", () => {
  const html = renderToString(<QuoteView group="maquillaje" lines={lineasDeMaquillaje()} catalog={mockCatalog} />);
  it("muestra el texto factual antes del botón y lo une al botón para el lector de pantalla", () => {
    expect(html).toContain(AVISO_TEXTO);
    expect(html.indexOf(AVISO_TEXTO)).toBeLessThan(html.indexOf("por WhatsApp</button>"));
    expect(html).toMatch(/id="quote-notice"/);
    expect(html).toMatch(/<button[^>]*aria-describedby="quote-notice"[^>]*>Enviar a [^<]+ por WhatsApp<\/button>/);
  });
  it("no inventa plazos, garantías ni datos legales", () => {
    const aviso = html.slice(html.indexOf('id="quote-notice"'), html.indexOf("por WhatsApp</button>"));
    expect(aviso).not.toMatch(/\d+\s*(d[ií]as|horas|meses)|garant|reembols|devoluci|RNC|ley\b/i);
  });
});

describe("espacios para enlaces de privacidad, términos y devoluciones", () => {
  it("sin enlaces confirmados no se muestra nada", () => {
    expect(renderToString(<LegalLinks />)).toBe("");
  });
  it("con enlaces confirmados salen con su nombre y dentro de una región con nombre", () => {
    const out = renderToString(<LegalLinks links={[{ label: "Privacidad", href: "/privacidad" }, { label: "Términos", href: "" }, { label: "Devoluciones", href: "/devoluciones" }]} />);
    expect(out).toContain('aria-label="Información legal de la tienda"');
    expect(out).toContain('<a href="/privacidad">Privacidad</a>');
    expect(out).toContain('<a href="/devoluciones">Devoluciones</a>');
    expect(out).not.toContain("Términos");
  });
});
