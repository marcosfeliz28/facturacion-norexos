// Paquete B (29-nov): la portada /venta/ da entrada al sistema («Acceso al
// sistema») y un camino de invitación controlada («Solicitar invitación»), sin
// abrir el registro público ni exponer el panel del operador. La portada no
// usa la palabra «piloto» (lo fija venta-lote1-21nov.test.ts).
import { readFileSync } from "node:fs";
import { expect, it } from "vitest";

const html = readFileSync("apps/web/public/venta/index.html", "utf8");
const anchors = [...html.matchAll(/<a\b[^>]*>[\s\S]*?<\/a\s*>/g)].map(
  (m) => m[0],
);
const attr = (tag: string, name: string) =>
  new RegExp(`\\s${name}="([^"]*)"`).exec(tag)?.[1];

const acceso = anchors.filter((a) => attr(a, "data-acceso") === "sistema");
const invitacion = anchors.filter(
  (a) => attr(a, "data-acceso") === "invitacion",
);

it("«Acceso al sistema» lleva a la raíz del mismo origen, en el menú, la portada y el pie", () => {
  expect(acceso.length).toBeGreaterThanOrEqual(3);
  for (const a of acceso) {
    expect(attr(a, "href"), a).toBe("/");
    expect(attr(a, "data-es"), a).toBe("Acceso al sistema");
    expect(attr(a, "data-en"), a).toBe("System access");
    // Mismo origen: no se abre otra pestaña ni se cede el opener.
    expect(attr(a, "target"), a).toBeUndefined();
  }
});

it("«Solicitar invitación» abre WhatsApp de ventas con un mensaje neutro, sin días ni precios", () => {
  expect(invitacion.length).toBeGreaterThanOrEqual(2);
  for (const a of invitacion) {
    const url = new URL(attr(a, "href")!);
    expect(url.origin + url.pathname).toBe("https://wa.me/18296101655");
    const text = url.searchParams.get("text") ?? "";
    expect(text).toMatch(/invitaci[oó]n/i);
    expect(text).not.toMatch(/\d+\s*d[ií]as|RD\$|US\$/i);
    expect(attr(a, "target")).toBe("_blank");
    expect(attr(a, "rel")).toBe("noopener noreferrer");
    expect(attr(a, "data-es")).toBe("Solicitar invitación");
    expect(attr(a, "data-en")).toBe("Request an invitation");
  }
});

it("la portada no abre el registro público ni enlaza al panel del operador ni a la API", () => {
  for (const a of anchors) {
    const href = attr(a, "href") ?? "";
    expect(href, a).not.toMatch(/^\/?(registro|plataforma|api)(\/|$|\?|#)/);
    expect(href, a).not.toMatch(/aceptar-invitacion|confirmar-correo/);
  }
  expect(html).not.toMatch(/<form\b/i);
});
