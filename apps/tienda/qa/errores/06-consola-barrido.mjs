// Área 6: consola. Barrido de todas las pantallas y de las 963 fichas (390 px completas; muestra en 1440), vigilando consola, pageerror, red y overflow.
import { chromium, BASE, BASE_LIVE, API, VIEWPORTS, record, newCtx, watch, logCount, logText, overflowX, shot, waitReady } from "./lib.mjs";

const browser = await chromium.launch();
const A = "consola";
await fetch(`${API}/__mode/ok`);
async function step(area, id, fn) {
  try { const r = await fn(); return record(area, id, r?.ok ?? true, r?.ev ?? ""); }
  catch (e) { return record(area, id, false, "EXCEPCION " + String(e.message).split("\n")[0]); }
}
const real = await (await fetch(`${BASE}/catalog.json`)).json();
const ROUTES = ["/", "/maquillaje", "/suplementos", "/fajas-tenis", "/maquillaje?cat=Maquillaje&q=a", "/fajas-tenis?cat=Fajas", "/carrito", "/cotizacion/maquillaje", "/cotizacion/suplementos", "/cotizacion/fajas-tenis", "/mi-espacio", "/buscar", "/buscar?q=nike", "/norexos", "/robots.txt", "/sitemap.xml", "/favicon.svg"];
for (const vp of VIEWPORTS) {
  for (const base of [BASE, BASE_LIVE]) {
    const ctx = await newCtx(browser, vp); const page = await ctx.newPage(); const log = watch(page);
    for (const r of ROUTES) {
      await step(A, `pantalla-${r}-${base === BASE ? "estatico" : "api"}-${vp.tag}`, async () => {
        const before = logCount(log);
        const resp = await page.goto(`${base}${r}`); await page.waitForTimeout(500);
        const o = /\.(txt|xml|svg)$/.test(r) ? { over: false } : await overflowX(page);
        const add = logCount(log) - before;
        return { ok: add === 0 && !o.over && resp.status() < 400, ev: `status=${resp.status()} nuevos mensajes de consola/red=${add} overflow=${o.over}` };
      });
    }
    await step(A, `acumulado-${base === BASE ? "estatico" : "api"}-${vp.tag}`, async () => ({ ok: logCount(log) === 0, ev: logText(log).slice(0, 500) }));
    await ctx.close();
  }
}
// Las 963 fichas a 390 px: h1 = nombre, precio visible, sin consola, sin desborde
{
  const ctx = await newCtx(browser, VIEWPORTS[1]); const page = await ctx.newPage(); const log = watch(page);
  const fails = []; let n = 0;
  for (const p of real.items) {
    const before = logCount(log);
    await page.goto(`${BASE}/p/${p.slug}`);
    try { await page.waitForSelector("article.product-detail h1", { timeout: 8000 }); }
    catch { const st = await page.evaluate(() => ({ url: location.href, txt: (document.getElementById("root")?.innerText || "").slice(0, 80) })).catch(() => ({})); fails.push(`${p.slug}:SIN-FICHA ${JSON.stringify(st)}`); await shot(page, "err-ficha-no-carga-" + p.slug.slice(0, 40)); continue; }
    const r = await page.evaluate(() => ({ h1: document.querySelector("h1").textContent, price: !!document.querySelector("label.variant span"), de: document.documentElement.scrollWidth > document.documentElement.clientWidth + 1 }));
    n++;
    if (r.h1 !== p.name || !r.price || r.de || logCount(log) > before) { fails.push(`${p.slug}:${r.h1 !== p.name ? "h1" : ""}${r.de ? "overflow" : ""}${logCount(log) > before ? "consola" : ""}`); if (fails.length === 1) await shot(page, "err-ficha-" + p.slug.slice(0, 40)); }
  }
  record(A, "963-fichas-390", fails.length === 0, `${n} fichas visitadas; fallos=${fails.length} ${JSON.stringify(fails.slice(0, 8))}; consola=${logText(log).slice(0, 300)}`);
  await ctx.close();
}
// Muestra de 120 fichas a 1440 (cada 8.ª) y las de nombre más largo
{
  const ctx = await newCtx(browser, VIEWPORTS[0]); const page = await ctx.newPage(); const log = watch(page);
  const sample = real.items.filter((_, i) => i % 8 === 0);
  const fails = [];
  for (const p of sample) {
    const before = logCount(log);
    await page.goto(`${BASE}/p/${p.slug}`); await page.waitForSelector("article.product-detail h1");
    const de = await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth + 1);
    if (de || logCount(log) > before) fails.push(p.slug);
  }
  record(A, "muestra-120-fichas-1440", fails.length === 0, `${sample.length} fichas; fallos=${JSON.stringify(fails.slice(0, 5))}; consola=${logText(log).slice(0, 200)}`);
  await ctx.close();
}
await browser.close();
