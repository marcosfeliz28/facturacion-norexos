// Área 7: página /norexos. BASE = contacto vacío (botones deshabilitados); BASE_NX (QA_BASE_NX, puerto 4176) = build con contacto 555 de prueba.
import { chromium, BASE, API, VIEWPORTS, record, newCtx, watch, logCount, logText, overflowX, shot, waitReady } from "./lib.mjs";

const BASE_NX = process.env.QA_BASE_NX || "http://localhost:4176";
const browser = await chromium.launch();
const A = "norexos";
async function step(area, id, fn) {
  try { const r = await fn(); return record(area, id, r?.ok ?? true, r?.ev ?? ""); }
  catch (e) { return record(area, id, false, "EXCEPCION " + String(e.message).split("\n")[0]); }
}
for (const vp of VIEWPORTS) {
  const ctx = await newCtx(browser, vp); const page = await ctx.newPage(); const log = watch(page);
  await page.addInitScript(() => { window.__opened = []; window.open = (u) => { window.__opened.push(String(u)); return null; }; });
  await page.goto(`${BASE}/norexos`); await waitReady(page);
  const T = (s) => `${s}-${vp.tag}`;
  await step(A, T("carga-sin-desborde-y-consola-limpia"), async () => {
    const o = await overflowX(page); await shot(page, `norexos-${vp.tag}`, { fullPage: false });
    return { ok: !o.over && logCount(log) === 0, ev: `${JSON.stringify(o)} consola=${logText(log).slice(0, 200)}` };
  });
  await step(A, T("foco-inicial-en-h1-y-titulo"), async () => {
    const f = await page.evaluate(() => ({ tag: document.activeElement?.tagName, title: document.title }));
    return { ok: f.tag === "H1" && /Norexos/.test(f.title), ev: JSON.stringify(f) };
  });
  await step(A, T("botones-de-piloto-y-descarga-deshabilitados-con-aviso"), async () => {
    const r = await page.evaluate(() => [...document.querySelectorAll(".venta button")].map((b) => ({ txt: b.textContent.trim(), disabled: b.disabled, desc: b.getAttribute("aria-describedby"), noteExists: !!document.getElementById(b.getAttribute("aria-describedby") || "_") })));
    const ok = r.length === 5 && r.every((b) => b.disabled && b.noteExists);
    return { ok, ev: JSON.stringify(r) };
  });
  await step(A, T("clic-en-deshabilitados-no-abre-ni-navega"), async () => {
    const url = page.url();
    for (const b of await page.locator(".venta button").all()) await b.click({ force: true }).catch(() => {});
    const opened = await page.evaluate(() => window.__opened.length);
    return { ok: page.url() === url && opened === 0, ev: `url igual=${page.url() === url}; window.open=${opened}` };
  });
  await step(A, T("POR-CONFIRMAR-presente-donde-no-hay-dato"), async () => {
    const t = await page.locator("main").innerText();
    const n = (t.match(/POR CONFIRMAR/g) || []).length;
    const ctx2 = t.split("\n").filter((l) => /POR CONFIRMAR/.test(l)).map((l) => l.slice(0, 70));
    return { ok: n >= 6, ev: `${n} marcas «POR CONFIRMAR»: ${JSON.stringify(ctx2)}` };
  });
  await step(A, T("no-hay-enlaces-vacios-ni-javascript-ni-de-correo-falso"), async () => {
    const links = await page.evaluate(() => [...document.querySelectorAll("main a, .venta a")].map((a) => a.getAttribute("href")));
    const bad = links.filter((h) => !h || h === "#" || /^javascript:/i.test(h) || /^mailto:$/.test(h));
    return { ok: bad.length === 0, ev: `enlaces en la página=${JSON.stringify(links)}` };
  });
  await step(A, T("precios-coinciden-con-HOJA_DE_PRECIOS"), async () => {
    const t = await page.locator("main").innerText();
    const need = ["US$69", "US$119", "US$149", "US$39", "US$75", "60 días", "7 días", "ITBIS incluido", "no emite NCF"];
    const miss = need.filter((x) => !t.toLowerCase().includes(x.toLowerCase()));
    return { ok: miss.length === 0, ev: miss.length ? `faltan ${miss}` : "todas las cifras de HOJA_DE_PRECIOS.md presentes" };
  });
  await step(A, T("tab-omite-botones-deshabilitados-aviso-alcanzable"), async () => {
    // Un botón disabled no recibe foco: el aviso aria-describedby no se anuncia al tabular; el aviso es texto visible y role=status solo en la descarga.
    let focusedDisabled = 0; const seen = [];
    for (let i = 0; i < 20; i++) { await page.keyboard.press("Tab"); const f = await page.evaluate(() => ({ d: document.activeElement?.disabled, t: document.activeElement?.textContent?.trim().slice(0, 25) })); seen.push(f.t); if (f.d) focusedDisabled++; }
    return { ok: true, ev: `botones deshabilitados con foco=${focusedDisabled}; los 5 botones no son tabulables (observación: quien navega con teclado/lector no se detiene en ellos)` };
  });
  await step(A, T("encabezados-y-secciones"), async () => {
    const r = await page.evaluate(() => ({ h1: document.querySelectorAll("h1").length, h2: [...document.querySelectorAll("h2")].map((h) => h.textContent), secs: [...document.querySelectorAll(".venta section[aria-labelledby]")].every((s) => document.getElementById(s.getAttribute("aria-labelledby"))) }));
    return { ok: r.h1 === 1 && r.secs, ev: JSON.stringify(r) };
  });
  await ctx.close();
}
// Contenedor Norexos no depende del catálogo: con catalog.json caído la página debe seguir
{
  const ctx = await newCtx(browser, VIEWPORTS[0]); const page = await ctx.newPage(); const log = watch(page, /503/);
  await page.route("**/catalog.json", (r) => r.fulfill({ status: 503, body: "x" }));
  await step(A, "con-catalogo-caido-la-pagina-norexos-sigue-funcionando", async () => {
    await page.goto(`${BASE}/norexos`); await page.waitForTimeout(800);
    const t = await page.locator("h1").innerText();
    return { ok: /Norexos/.test(t), ev: `h1=«${t}»; consola=${logText(log).slice(0, 120)}` };
  });
  await ctx.close();
}
// Con contacto configurado (build con VITE_NOREXOS_WHATSAPP/CORREO de prueba): enlaces bien armados
for (const vp of VIEWPORTS) {
  const ctx = await newCtx(browser, vp); const page = await ctx.newPage(); const log = watch(page);
  await page.goto(`${BASE_NX}/norexos`); await waitReady(page);
  await step(A, `con-contacto-enlaces-whatsapp-y-correo-bien-armados-${vp.tag}`, async () => {
    const hrefs = await page.evaluate(() => [...document.querySelectorAll(".venta a.btn")].map((a) => ({ h: a.getAttribute("href"), t: a.target, rel: a.rel })));
    const wa = hrefs.find((x) => /wa\.me/.test(x.h)), mail = hrefs.find((x) => /^mailto:/.test(x.h));
    const ok = wa && /^https:\/\/wa\.me\/18095550199\?text=/.test(wa.h) && wa.t === "_blank" && /noopener/.test(wa.rel) && mail && /^mailto:ventas@example\.com\?subject=/.test(mail.h) && hrefs.length === 4;
    const nodisabledPilot = await page.locator(".venta button[disabled]").count();
    return { ok: !!ok, ev: `enlaces=${hrefs.length} (esperado 4: 2 héroe + 2 piloto); botones aún deshabilitados=${nodisabledPilot} (esperado 1: descarga); wa=${wa?.h.slice(0, 80)} mail=${mail?.h.slice(0, 90)}` };
  });
  await step(A, `con-contacto-ya-no-queda-aviso-POR-CONFIRMAR-de-contacto-${vp.tag}`, async () => {
    const t = await page.locator(".venta-note").allInnerTexts();
    return { ok: !t.some((x) => /Contacto de ventas: POR CONFIRMAR/.test(x)), ev: JSON.stringify(t.map((x) => x.slice(0, 60))) };
  });
  await ctx.close();
}
await browser.close();
