import { readFileSync } from "node:fs";
import { join } from "node:path";
import { renderToString } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { DOWNLOAD_ENABLED, NorexosPage, PILOT_MESSAGE, focusHeading, pilotRequestLinks } from "./norexos";

const html = renderToString(<NorexosPage />);
const text = html.replace(/<[^>]+>/g, " ").replace(/&#x27;/g, "'").replace(/\s+/g, " ");

describe("página /norexos: contenido", () => {
  it("muestra los precios reales de HOJA_DE_PRECIOS.md", () => {
    for (const price of ["US$69", "US$119", "US$149", "US$39 al año", "US$75"]) expect(text).toContain(price);
    expect(text).toContain("1 sucursal y 5 cajas");
    expect(text).toContain("3 sucursales y 10 cajas");
    expect(text).toContain("1 sucursal y hasta 3 cajas");
  });
  it("dice ITBIS incluido, piloto de 60 días y prueba de 7 días", () => {
    expect(text).toContain("ITBIS incluido");
    expect(text).toContain("60 días sin costo");
    expect(text).toContain("prueba de 7 días");
  });
  it("aclara que no emite NCF ni e-CF y que el registro está cerrado", () => {
    expect(text).toContain("no emite NCF ni e-CF");
    expect(text).toContain("registro público está cerrado");
  });
  it("tiene preguntas frecuentes y marca lo pendiente como POR CONFIRMAR", () => {
    expect(html).toContain("Preguntas frecuentes");
    expect(text).toContain("POR CONFIRMAR");
  });
  it("no usa precios en RD$, el nombre Nexora ni promete prueba gratis abierta", () => {
    expect(text).not.toMatch(/RD\$/);
    expect(text).not.toMatch(/Nexora/);
    expect(text).not.toMatch(/Empezar prueba gratis/i);
  });
});

describe("página /norexos: accesibilidad básica", () => {
  it("tiene exactamente un h1, enfocable por código", () => {
    expect(html.match(/<h1[\s>]/g)).toHaveLength(1);
    expect(html).toMatch(/<h1[^>]*tabindex="-1"/);
  });
  it("cada sección tiene un h2 y hay h3 por plan", () => {
    expect(html.match(/<h2[\s>]/g)!.length).toBeGreaterThanOrEqual(5);
    expect(html.match(/<h3[\s>]/g)).toHaveLength(3);
  });
  it("todos los botones tienen nombre", () => {
    const buttons = [...html.matchAll(/<button[^>]*>([\s\S]*?)<\/button>/g)];
    expect(buttons.length).toBeGreaterThanOrEqual(3);
    for (const b of buttons) expect(b[1]!.replace(/<[^>]+>/g, "").trim()).not.toBe("");
  });
  it("aria-labelledby y aria-describedby apuntan a ids que existen", () => {
    for (const m of html.matchAll(/aria-labelledby="([^"]+)"/g)) expect(html).toContain(`id="${m[1]}"`);
    for (const m of html.matchAll(/aria-describedby="([^"]+)"/g)) expect(html).toContain(`id="${m[1]}"`);
  });
  it("focusHeading enfoca el título sin saltar la página", () => {
    const focus = vi.fn();
    focusHeading({ focus });
    expect(focus).toHaveBeenCalledWith({ preventScroll: true });
    expect(() => focusHeading(null)).not.toThrow();
  });
});

describe("botón «Descargar instalador»", () => {
  it("está deshabilitado y con aviso honesto", () => {
    expect(DOWNLOAD_ENABLED).toBe(false);
    const m = html.match(/<button[^>]*>Descargar instalador<\/button>/);
    expect(m?.[0]).toMatch(/\sdisabled(=""|\s|>)/);
    expect(html).toContain('id="descarga-aviso"');
    expect(text).toContain("Disponible pronto");
  });
  it("no hay ningún enlace de descarga", () => {
    expect(html).not.toMatch(/href="[^"]*\.(exe|msi|zip)"/i);
    expect(html).not.toMatch(/\sdownload(=|\s|>)/);
  });
});

describe("botones «Solicitar piloto»", () => {
  it("sin contacto configurado quedan deshabilitados con aviso POR CONFIRMAR", () => {
    expect(html).toMatch(/<button[^>]*disabled[^>]*>Solicitar piloto por WhatsApp<\/button>/);
    expect(html).toMatch(/<button[^>]*disabled[^>]*>Solicitar piloto por correo<\/button>/);
    expect(text).toContain("Contacto de ventas: POR CONFIRMAR");
  });
  it("con contacto válido arma el enlace de WhatsApp y el de correo", () => {
    const l = pilotRequestLinks({ whatsapp: "+1 809 555 0123", correo: "ventas@ejemplo.test" });
    expect(l.whatsapp).toBe(`https://wa.me/18095550123?text=${encodeURIComponent(PILOT_MESSAGE)}`);
    expect(l.correo).toMatch(/^mailto:ventas@ejemplo\.test\?subject=/);
  });
  it("rechaza vacíos, números de prueba y correos mal formados", () => {
    expect(pilotRequestLinks({ whatsapp: "", correo: "" })).toEqual({ whatsapp: null, correo: null });
    expect(pilotRequestLinks({ whatsapp: "+1-000-000-0001", correo: "sin-arroba" })).toEqual({ whatsapp: null, correo: null });
  });
});

describe("enrutado", () => {
  const app = readFileSync(join(__dirname, "App.tsx"), "utf8");
  it("/norexos se atiende antes de esperar el catálogo", () => {
    expect(app.indexOf('seg[0] === "norexos"')).toBeGreaterThan(-1);
    expect(app.indexOf('seg[0] === "norexos"')).toBeLessThan(app.indexOf("if (error)"));
  });
});
