// Recorrido Mi espacio -> Carrito -> Cotización, con datos de prueba, SIN enviar cotizaciones.
// Uso: levantar `vite preview` de apps/tienda y ejecutar
//   QA_URL=http://127.0.0.1:4173 QA_OUT=<carpeta de capturas> node qa/mi-espacio-recorrido.mjs
// QA_PLAYWRIGHT cambia el módulo (por defecto @playwright/test). Chromium se lanza sin opciones.
import { createRequire } from "node:module";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const require = createRequire(import.meta.url);
const { chromium } = require(process.env.QA_PLAYWRIGHT ?? "@playwright/test");
const BASE = process.env.QA_URL ?? "http://127.0.0.1:4173";
const OUT = process.env.QA_OUT ?? "qa/mi-espacio-capturas";
mkdirSync(OUT, { recursive: true });

const WIDTHS = (process.env.QA_WIDTHS ?? "320,390,768,1440").split(",").map(Number);
const COUNTS = [0, 2, 3, 10, 20];
const THEMES = ["violeta", "esmeralda", "cobalto", "ambar"];
const AREAS = [["maquillaje", "Maquillaje"], ["suplementos", "Suplementos"], ["fajas-tenis", "Fajas y tenis"]];

const buildCarts = (count) => {
  const carts = { maquillaje: [], suplementos: [], "fajas-tenis": [] };
  for (let i = 0; i < count; i += 1) {
    const [area] = AREAS[i % 3];
    carts[area].push({ variantId: `qa-v-${i}`, productId: `qa-${i}`, slug: `qa-${i}`, name: `Producto de prueba ${i}`, label: "Única", price: 100, qty: 1 });
  }
  return carts;
};

const failures = [];
const results = [];
const check = (ok, label, detail = "") => { if (!ok) { const f = `${label} ${detail}`.trim(); failures.push(f); console.log("   - " + f.slice(0, 400)); } };

const snap = (page) => page.evaluate(() => {
  const a = document.activeElement;
  const hdr = [...document.querySelectorAll(".top, .mobile-search")].filter((el) => getComputedStyle(el).display !== "none").reduce((m, el) => Math.max(m, el.getBoundingClientRect().bottom), 0);
  return {
    url: location.pathname + location.hash,
    activeId: a?.id ?? "", activeTag: a?.tagName ?? "", activeText: (a?.textContent ?? "").trim().slice(0, 40),
    focusVisible: a ? a.matches(":focus-visible") : false,
    overflow: document.documentElement.scrollWidth > document.documentElement.clientWidth + 1,
    accent: document.documentElement.dataset.accent, headerBottom: hdr, innerHeight: window.innerHeight,
    storedAccent: localStorage.getItem("macgen-accent"), storedCarts: localStorage.getItem("tienda.carts.v1"),
  };
});

// Controles táctiles de la pantalla actual con alguna dimensión menor a 44 px.
const smallTargets = (page) => page.evaluate(() => [...document.querySelectorAll("header a, header button, main a, main button, main input, main select, main textarea")]
  .filter((el) => { const r = el.getBoundingClientRect(); const s = getComputedStyle(el); return r.width > 0 && r.height > 0 && s.visibility !== "hidden" && !el.closest(".sr-only"); })
  .map((el) => { const r = el.getBoundingClientRect(); return { el: `${el.tagName.toLowerCase()}.${el.className}`.slice(0, 50), text: (el.getAttribute("aria-label") ?? el.textContent ?? "").trim().slice(0, 40), w: Math.round(r.width), h: Math.round(r.height) }; })
  .filter((t) => t.w < 43.5 || t.h < 43.5));

const visibleBelowHeader = (page, selector) => page.evaluate((sel) => {
  const el = document.querySelector(sel);
  if (!el) return { found: false };
  const r = el.getBoundingClientRect();
  const hdr = [...document.querySelectorAll(".top, .mobile-search")].filter((e) => getComputedStyle(e).display !== "none").reduce((m, e) => Math.max(m, e.getBoundingClientRect().bottom), 0);
  const hit = document.elementFromPoint(r.left + Math.min(10, r.width / 2), r.top + r.height / 2);
  return { found: true, top: Math.round(r.top), bottom: Math.round(r.bottom), hdr: Math.round(hdr), ih: window.innerHeight, covered: !(hit && (hit === el || el.contains(hit))) };
}, selector);

async function activate(page, selector, mode) {
  if (mode === "touch") await page.tap(selector);
  else { await page.focus(selector); await page.keyboard.press("Enter"); }
}

async function run(browser, width, count, mode, theme) {
  const tag = `${width}px/${count}/${mode}/${theme}`;
  const context = await browser.newContext({ viewport: { width, height: 800 }, hasTouch: mode === "touch", isMobile: mode === "touch" && width < 768, reducedMotion: mode === "touch" ? "reduce" : "no-preference" });
  const carts = buildCarts(count);
  const seeded = count ? JSON.stringify(carts) : null;
  await context.addInitScript(([t, c]) => {
    if (window.sessionStorage.getItem("qa-sembrado")) return;
    window.sessionStorage.setItem("qa-sembrado", "1");
    localStorage.setItem("macgen-accent", t);
    if (c) localStorage.setItem("tienda.carts.v1", c);
  }, [theme, seeded]);
  // Nada de red real de pedidos: cualquier llamada de API/pedido/WhatsApp se registra y se aborta.
  const forbidden = [];
  await context.route(/\/api\/|\/orders|wa\.me|whatsapp/i, (route) => { forbidden.push(`${route.request().method()} ${route.request().url()}`); return route.abort(); });
  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.addInitScript(() => { window.__opened = 0; window.open = () => { window.__opened += 1; return null; }; });
  const shot = async (name) => page.screenshot({ path: join(OUT, `${name}-${width}-${theme}-${count}-${mode}.png`) });

  await page.goto(BASE + "/");
  await page.waitForSelector("ul.grid");
  const home = await snap(page);
  check(home.accent === theme, tag, `tema inicial ${home.accent}`);

  // 1) Cabecera -> Mi espacio.
  const accountBox = await page.locator("#account-link").boundingBox();
  check(accountBox && accountBox.width >= 43.5 && accountBox.height >= 43.5, tag, `entrada Mi espacio ${JSON.stringify(accountBox)}`);
  check((await page.locator("#account-link").getAttribute("aria-label")) === "Mi espacio", tag, "nombre accesible de Mi espacio");
  if (mode === "keyboard") {
    await page.locator("body").click({ position: { x: 1, y: 1 } }).catch(() => {});
    await page.evaluate(() => document.activeElement?.blur());
    for (let i = 0; i < 12 && (await page.evaluate(() => document.activeElement?.id)) !== "account-link"; i += 1) await page.keyboard.press("Tab");
    check((await page.evaluate(() => document.activeElement?.id)) === "account-link", tag, "Tab no llega a Mi espacio");
    const fv = await snap(page);
    check(fv.focusVisible, tag, "el disparador no muestra foco visible");
    await page.keyboard.press("Enter");
  } else await page.tap("#account-link");
  await page.waitForURL("**/mi-espacio");
  await page.waitForFunction(() => document.activeElement?.tagName === "H1");
  let s = await snap(page);
  check(s.activeText === "Mi espacio", tag, `foco en Mi espacio: ${s.activeText}`);
  if (mode === "keyboard") check(s.focusVisible, tag, "foco no visible en Mi espacio");
  check(!s.overflow, tag, "desborde horizontal en Mi espacio");
  check(s.accent === theme && s.storedAccent === theme, tag, "tema perdido en Mi espacio");
  check((await page.locator('button:disabled:has-text("Próximamente")').count()) === 3, tag, "botones Próximamente");
  let small = await smallTargets(page);
  check(small.length === 0, tag, `Mi espacio objetivos < 44: ${JSON.stringify(small)}`);
  if (mode === "keyboard") await shot("mi-espacio");

  const areaChecks = [];
  for (const [area, label] of AREAS) {
    const lines = carts[area].length;
    // 2) Mi espacio -> carrito del área (ancla).
    await activate(page, `a[aria-label="Ver carrito de ${label}"]`, mode);
    await page.waitForURL(`**/carrito#h-${area}`);
    await page.waitForFunction((id) => document.activeElement?.id === id, `h-${area}`);
    s = await snap(page);
    check(s.activeId === `h-${area}`, tag, `${area}: foco ${s.activeId}`);
    const vis = await visibleBelowHeader(page, `#h-${area}`);
    check(vis.found && vis.top >= vis.hdr - 1 && vis.bottom <= vis.ih && !vis.covered, tag, `${area}: título no visible ${JSON.stringify(vis)}`);
    check(!s.overflow, tag, `${area}: desborde en carrito`);
    check(s.storedCarts === seeded, tag, `${area}: carritos alterados en carrito`);
    if (mode === "keyboard") { check(s.focusVisible, tag, `${area}: foco no visible en título del carrito`); if (width === 390 || width === 1440) await shot(`carrito-${area}`); }
    small = await smallTargets(page);
    check(small.length === 0, tag, `${area}: carrito objetivos < 44: ${JSON.stringify(small)}`);

    // 3) Carrito -> cotización.
    if (lines) {
      await activate(page, `section[data-area="${area}"] a[href^="/cotizacion/"]`, mode);
      await page.waitForURL(`**/cotizacion/${area}`);
      await page.waitForFunction(() => document.activeElement?.id === "quote-title");
      s = await snap(page);
      check(s.activeId === "quote-title", tag, `${area}: foco en cotización ${s.activeId}`);
      if (mode === "keyboard") check(s.focusVisible, tag, `${area}: foco no visible en cotización`);
      const back = page.locator('a:has-text("Volver al carrito")');
      check((await back.count()) === 1 && (await back.isVisible()), tag, `${area}: sin retorno visible`);
      const bb = await back.boundingBox();
      check(bb && bb.height >= 43.5 && bb.width >= 43.5, tag, `${area}: retorno < 44 ${JSON.stringify(bb)}`);
      check((await back.getAttribute("href")) === `/carrito#h-${area}`, tag, `${area}: retorno apunta a otra área`);
      check(!s.overflow, tag, `${area}: desborde en cotización`);
      check(s.storedCarts === seeded && s.accent === theme, tag, `${area}: estado/tema alterado en cotización`);
      small = await smallTargets(page);
      // Los campos y botones del formulario son controles; el resto debe cumplir 44 px.
      check(small.length === 0, tag, `${area}: cotización objetivos < 44: ${JSON.stringify(small)}`);
      if (mode === "keyboard" && (width === 390 || width === 1440)) await shot(`cotizacion-${area}`);
      // Ida y vuelta: enlace «Volver al carrito».
      await activate(page, 'a:has-text("Volver al carrito")', mode);
      await page.waitForURL(`**/carrito#h-${area}`);
      await page.waitForFunction((id) => document.activeElement?.id === id, `h-${area}`);
      s = await snap(page);
      check(s.activeId === `h-${area}` && s.storedCarts === seeded && s.accent === theme, tag, `${area}: regreso por enlace ${s.activeId}`);
      // Atrás del navegador: cotización -> carrito.
      await page.goBack();
      await page.waitForURL(`**/cotizacion/${area}`);
      await page.waitForFunction(() => document.activeElement?.id === "quote-title");
      await page.goBack();
      await page.waitForURL(`**/carrito#h-${area}`);
      await page.waitForFunction((id) => document.activeElement?.id === id, `h-${area}`);
      s = await snap(page);
      check(s.activeId === `h-${area}` && s.storedCarts === seeded, tag, `${area}: botón Atrás ${s.activeId}`);
    } else {
      // Área vacía: sin «Pedir cotización» en el carrito; la ruta de cotización vacía ofrece retorno.
      check((await page.locator(`section[data-area="${area}"] a[href^="/cotizacion/"]`).count()) === 0, tag, `${area}: vacía con botón de cotización`);
      await page.goto(`${BASE}/cotizacion/${area}`);
      await page.waitForSelector("main h1");
      check((await page.locator('a:has-text("Volver al carrito")').count()) === 1, tag, `${area}: cotización vacía sin retorno`);
      await page.goto(`${BASE}/mi-espacio`);
      await page.waitForSelector("h1#my-space-title");
    }
    // Carga directa por URL y recarga con el ancla (carrito vacío o con artículos).
    await page.goto(`${BASE}/carrito#h-${area}`);
    await page.waitForFunction((id) => document.activeElement?.id === id, `h-${area}`, { timeout: 8000 }).catch(() => {});
    await page.waitForTimeout(500); // el ajuste bajo la cabecera se repite tras pintar (hasta ~150 ms)
    s = await snap(page);
    check(s.activeId === `h-${area}`, tag, `${area}: URL directa foco ${s.activeId}`);
    const vis2 = await visibleBelowHeader(page, `#h-${area}`);
    check(vis2.found && vis2.top >= vis2.hdr - 1 && vis2.bottom <= vis2.ih && !vis2.covered, tag, `${area}: URL directa título fuera de pantalla ${JSON.stringify(vis2)}`);
    await page.reload();
    await page.waitForFunction((id) => document.activeElement?.id === id, `h-${area}`, { timeout: 8000 }).catch(() => {});
    await page.waitForTimeout(500);
    s = await snap(page);
    const vis3 = await visibleBelowHeader(page, `#h-${area}`);
    check(vis3.found && vis3.top >= vis3.hdr - 1 && vis3.bottom <= vis3.ih && !vis3.covered, tag, `${area}: tras recarga título fuera de pantalla ${JSON.stringify(vis3)}`);
    check(s.activeId === `h-${area}` && s.storedCarts === seeded && s.accent === theme, tag, `${area}: recarga ${s.activeId}`);
    areaChecks.push({ area, lines });
    // Volver a Mi espacio desde la cabecera.
    await activate(page, "#account-link", mode);
    await page.waitForURL("**/mi-espacio");
    await page.waitForFunction(() => document.activeElement?.tagName === "H1");
  }

  // 4) Cerrar Mi espacio devuelve el foco al disparador.
  await activate(page, 'button:has-text("Cerrar Mi espacio")', mode);
  await page.waitForFunction(() => document.activeElement?.id === "account-link", null, { timeout: 5000 }).catch(() => {});
  s = await snap(page);
  check(s.activeId === "account-link", tag, `al cerrar Mi espacio el foco quedó en ${s.activeId || s.activeTag}`);
  check(s.storedCarts === seeded && s.storedAccent === theme, tag, "estado final alterado");

  const opened = await page.evaluate(() => window.__opened);
  check(forbidden.length === 0, tag, `solicitudes de pedido/API bloqueadas: ${forbidden.join(", ")}`);
  check(opened === 0, tag, "se abrió una ventana (WhatsApp)");
  check(errors.length === 0, tag, `errores de página: ${errors.join("; ")}`);
  results.push({ tag, areas: areaChecks, forbiddenRequests: forbidden.length, windowsOpened: opened });
  await context.close();
}

const browser = await chromium.launch();
try {
  let n = 0;
  for (const width of WIDTHS) for (const count of COUNTS) for (const mode of ["keyboard", "touch"]) {
    const theme = THEMES[n % 4]; n += 1;
    const before = failures.length;
    try { await run(browser, width, count, mode, theme); } catch (e) { failures.push(`${width}/${count}/${mode}/${theme} EXCEPCIÓN ${String(e).split("\n")[0]}`); }
    console.log(`${failures.length === before ? "OK  " : "FALLA"} ${width}px ${count} productos ${mode} ${theme}`);
  }
} finally { await browser.close(); }
mkdirSync(OUT, { recursive: true });
writeFileSync(join(OUT, `resultados-${WIDTHS.join("_")}.json`), JSON.stringify({ combinaciones: results.length, fallas: failures }, null, 2));
console.log(`\n${results.length} combinaciones sin excepción, ${failures.length} fallas`);
for (const f of failures) console.log(" - " + f);
process.exit(failures.length ? 1 : 0);
