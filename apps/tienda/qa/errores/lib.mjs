// Utilidades compartidas de las pruebas de QA (solo lectura sobre la app: no modifican código de la tienda).
import { createRequire } from "node:module";
import { appendFileSync, mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const req = createRequire(import.meta.url);
export const { chromium } = (() => {
  for (const p of [process.env.PLAYWRIGHT_PATH, "playwright", "/opt/node-tools/node_modules/playwright"].filter(Boolean)) {
    try { return req(p); } catch { /* siguiente */ }
  }
  throw new Error("No se encontró playwright (define PLAYWRIGHT_PATH)");
})();

export const BASE = process.env.QA_BASE || "http://localhost:4174"; // build por defecto (sin API, WhatsApp de prueba)
export const BASE_LIVE = process.env.QA_BASE_LIVE || "http://localhost:4175"; // build instrumentado (API falsa + WhatsApp 555)
export const API = process.env.QA_API || "http://localhost:4180";
export const OUT = process.env.QA_OUT || join(here, "capturas");
export const RESULTS = process.env.QA_RESULTS || join(here, "resultados.jsonl");
mkdirSync(OUT, { recursive: true });

export const VIEWPORTS = [{ w: 1440, h: 900, tag: "1440" }, { w: 390, h: 844, tag: "390" }];

/** Registro de cada prueba: {area, id, ok, evidencia}. Los conteos del informe salen de aquí. */
export function record(area, id, ok, evidencia = "") {
  const r = { area, id, ok: !!ok, evidencia: String(evidencia).slice(0, 600), t: new Date().toISOString() };
  appendFileSync(RESULTS, JSON.stringify(r) + "\n");
  console.log(`${r.ok ? "OK   " : "FALLA"} [${area}] ${id}${evidencia ? " :: " + String(evidencia).slice(0, 240) : ""}`);
  return r.ok;
}

export async function newCtx(browser, vp = VIEWPORTS[0], opts = {}) {
  return browser.newContext({ viewport: { width: vp.w, height: vp.h }, ...opts });
}

/** Escucha consola, errores de página y peticiones fallidas. `ignore` = regex de mensajes esperados. */
export function watch(page, ignore = null) {
  const log = { console: [], pageerror: [], failed: [], http: [] };
  const skip = (t) => ignore && ignore.test(t);
  page.on("console", (m) => { if (["error", "warning"].includes(m.type()) && !skip(m.text())) log.console.push(`${m.type()}: ${m.text()}`); });
  page.on("pageerror", (e) => { if (!skip(e.message)) log.pageerror.push(e.message); });
  page.on("requestfailed", (r) => { const t = `${r.url()} ${r.failure()?.errorText}`; if (!skip(t)) log.failed.push(t); });
  page.on("response", (r) => { if (r.status() >= 400 && !skip(r.url())) log.http.push(`${r.status()} ${r.url()}`); });
  return log;
}
export const logCount = (l) => l.console.length + l.pageerror.length + l.failed.length + l.http.length;
export const logText = (l) => JSON.stringify(l);

export async function overflowX(page) {
  return page.evaluate(() => {
    const de = document.documentElement;
    const wide = [...document.querySelectorAll("body *")]
      .filter((e) => { const r = e.getBoundingClientRect(); return r.width > 0 && r.right > de.clientWidth + 1 && getComputedStyle(e).position !== "fixed"; })
      .slice(0, 5).map((e) => `${e.tagName.toLowerCase()}.${String(e.className).slice(0, 30)} right=${Math.round(e.getBoundingClientRect().right)}`);
    return { scrollWidth: de.scrollWidth, clientWidth: de.clientWidth, over: de.scrollWidth > de.clientWidth + 1, wide };
  });
}

export async function shot(page, name, opts = {}) {
  const file = join(OUT, `${name}.jpg`);
  await page.screenshot({ path: file, type: "jpeg", quality: 50, ...opts });
  return file;
}

export const cartOf = (page) => page.evaluate(() => JSON.parse(localStorage.getItem("tienda.carts.v1") || "null"));
export const headerCount = (page) => page.locator(".header-cart span").first().innerText();
export async function waitReady(page) {
  await page.waitForSelector("main h1, main .grid, main p", { timeout: 20000 });
  await page.waitForLoadState("networkidle").catch(() => {});
}
export function resetResults() { writeFileSync(RESULTS, ""); }
