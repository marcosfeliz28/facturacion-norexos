import { renderToString } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import {
  alertsBaseFrom,
  checkAlertsEnabled,
  offerAlert,
  runAlertSubmit,
  submitAlert,
  validateAlertInput,
} from "./avisos";
import { StockAlertForm } from "./AvisoReposicion";
import { mockCatalog } from "./mock";
import { ProductPage } from "./pages";

const API = "https://api.test/api/public/stock-alerts";
const VARIANT = "22222222-2222-4222-8222-222222222222";
const json = (body: unknown, status = 202) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

describe("avisos de reposición · base de la API", () => {
  it("sale de la URL del catálogo en vivo; sin ella no hay avisos", () => {
    expect(alertsBaseFrom("https://api.test/api/public/catalog")).toBe(API);
    expect(alertsBaseFrom("https://api.test/api/public/catalog/")).toBe(API);
    expect(alertsBaseFrom("")).toBe("");
    expect(alertsBaseFrom("https://api.test/otra-cosa")).toBe("");
  });
});

describe("avisos de reposición · interruptor", () => {
  it("se muestra solo si la API responde 200 {enabled:true}; 404 o error = oculto", async () => {
    const ok = vi.fn(async () => json({ enabled: true }, 200)) as unknown as typeof fetch;
    expect(await checkAlertsEnabled(API, ok)).toBe(true);
    expect(await checkAlertsEnabled(API, (async () => new Response("", { status: 404 })) as typeof fetch)).toBe(false);
    expect(await checkAlertsEnabled(API, (async () => json({ enabled: false }, 200)) as typeof fetch)).toBe(false);
    expect(await checkAlertsEnabled(API, (async () => { throw new TypeError("sin red"); }) as typeof fetch)).toBe(false);
    expect(await checkAlertsEnabled("", ok)).toBe(false);
    const call = (ok as unknown as ReturnType<typeof vi.fn>).mock.calls[0]!;
    expect(call[0]).toBe(`${API}/status`);
    expect((call[1] as RequestInit).credentials).toBe("omit");
    expect((call[1] as RequestInit).method).toBe("GET");
  });
});

describe("avisos de reposición · validación", () => {
  it("pide un correo válido y el consentimiento, con mensajes claros", () => {
    expect(validateAlertInput({ email: "", consent: true })).toEqual({ email: "Escribe tu correo." });
    expect(validateAlertInput({ email: "ana@", consent: true })).toEqual({ email: "Escribe un correo válido, por ejemplo nombre@correo.com." });
    expect(validateAlertInput({ email: "ana@correo.com", consent: false })).toEqual({ consent: "Marca la casilla para recibir el aviso." });
    expect(validateAlertInput({ email: " ana@correo.com ", consent: true })).toEqual({});
  });
});

describe("avisos de reposición · envío", () => {
  it("POST con JSON, sin cookies, con el correo recortado y la variante; el campo trampa va vacío", async () => {
    const f = vi.fn(async () => json({ ok: true })) as unknown as typeof fetch;
    const r = await submitAlert(API, { email: " Ana@Correo.com ", variantId: VARIANT, consent: true, website: "" }, f);
    expect(r).toEqual({ kind: "ok" });
    const [url, init] = (f as unknown as ReturnType<typeof vi.fn>).mock.calls[0]! as [string, RequestInit];
    expect(url).toBe(API);
    expect(init.method).toBe("POST");
    expect(init.credentials).toBe("omit");
    expect((init.headers as Record<string, string>)["content-type"]).toBe("application/json");
    expect(JSON.parse(String(init.body))).toEqual({ email: "Ana@Correo.com", variantId: VARIANT, consent: true, website: "" });
  });
  it("traduce las respuestas del servidor a estados de pantalla", async () => {
    const as = (status: number) => submitAlert(API, { email: "a@b.co", variantId: VARIANT, consent: true, website: "" }, (async () => new Response("{}", { status })) as typeof fetch);
    expect(await as(202)).toEqual({ kind: "ok" });
    expect(await as(400)).toEqual({ kind: "invalid" });
    expect(await as(429)).toEqual({ kind: "limit" });
    expect(await as(404)).toEqual({ kind: "off" });
    expect(await as(500)).toEqual({ kind: "error" });
    expect(await submitAlert(API, { email: "a@b.co", variantId: VARIANT, consent: true, website: "" }, (async () => { throw new TypeError("x"); }) as typeof fetch)).toEqual({ kind: "error" });
  });
  it("runAlertSubmit: no llama a la red si la validación falla; mensajes por estado", async () => {
    const send = vi.fn(async () => ({ kind: "ok" as const }));
    const bad = await runAlertSubmit({ email: "x", consent: false, website: "" }, VARIANT, send);
    expect(bad.status).toBe("invalid-input");
    expect(send).not.toHaveBeenCalled();
    const good = await runAlertSubmit({ email: "a@b.co", consent: true, website: "" }, VARIANT, send);
    expect(good).toMatchObject({ status: "done" });
    expect(good.message).toMatch(/Revisa tu correo/);
    expect(good.message).toMatch(/spam|no deseado/i);
    const lim = await runAlertSubmit({ email: "a@b.co", consent: true, website: "" }, VARIANT, async () => ({ kind: "limit" }));
    expect(lim).toMatchObject({ status: "error" });
    expect(lim.message).toMatch(/Demasiados intentos/);
    const err = await runAlertSubmit({ email: "a@b.co", consent: true, website: "" }, VARIANT, async () => ({ kind: "error" }));
    expect(err.message).toMatch(/No pudimos|intenta de nuevo/i);
  });
});

describe("avisos de reposición · formulario", () => {
  const html = renderToString(<StockAlertForm variantId={VARIANT} productName="Labial mate" submit={async () => ({ kind: "ok" })} />);
  it("es accesible: etiqueta, correo, consentimiento breve y botón", () => {
    expect(html).toContain("Avísame cuando llegue");
    expect(html).toMatch(/<label[^>]*>[^<]*Correo electrónico/);
    expect(html).toContain('type="email"');
    expect(html).toMatch(/autocomplete="email"/i);
  });
  it("tiene el campo trampa fuera de la vista y del teclado, y no es obligatorio", () => {
    expect(html).toMatch(/name="website"/);
    expect(html).toMatch(/tabindex="-1"/);
    expect(html).toMatch(/aria-hidden="true"/);
    expect(html).not.toMatch(/name="website"[^>]*required/);
  });
  it("incluye el texto de consentimiento y la baja", () => {
    expect(html).toMatch(/correo cuando llegue/);
    expect(html).toMatch(/darme de baja/);
  });
  it("regiones de estado para lectores de pantalla", () => {
    expect(html).toContain('role="status"');
  });
});

describe("avisos de reposición · en la ficha", () => {
  const v = (availability: "disponible" | "pocas" | "agotado") => ({ id: "v", label: "x", attributes: {}, price: 1, availability });
  it("se ofrece solo con el interruptor encendido y para una variante agotada", () => {
    expect(offerAlert(v("agotado"), true)).toBe(true);
    expect(offerAlert(v("agotado"), false)).toBe(false);
    expect(offerAlert(v("pocas"), true)).toBe(false);
    expect(offerAlert(v("disponible"), true)).toBe(false);
    expect(offerAlert(undefined, true)).toBe(false);
  });
  // Variante agotada del mock: v-1c (Nude). Con el interruptor encendido el
  // formulario aparece SOLO para la variante agotada elegida.
  it("el formulario no aparece por defecto (apagado)", () => {
    const out = renderToString(<ProductPage catalog={mockCatalog} slug="labial-mate" />);
    expect(out).not.toContain("Avísame cuando llegue");
  });
});
