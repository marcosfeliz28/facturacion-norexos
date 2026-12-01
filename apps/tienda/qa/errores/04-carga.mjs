// Área 4: carga y rendimiento (963 productos, desplazamiento rápido, memoria, Inicio en móvil con CPU lenta y 3G emuladas).
// Las cifras dependen de esta máquina (4 CPU): sirven para comparar entre configuraciones, no como medida absoluta.
import { chromium, BASE, VIEWPORTS, record, newCtx, watch, logCount, logText, overflowX, shot, waitReady } from "./lib.mjs";

const browser = await chromium.launch();
const A = "carga";
async function step(area, id, fn) {
  try { const r = await fn(); return record(area, id, r?.ok ?? true, r?.ev ?? ""); }
  catch (e) { return record(area, id, false, "EXCEPCION " + String(e.message).split("\n")[0]); }
}
const heapMB = async (cdp) => { const m = await cdp.send("Performance.getMetrics"); const g = (n) => m.metrics.find((x) => x.name === n)?.value ?? 0; return { heap: +(g("JSHeapUsedSize") / 1048576).toFixed(1), nodes: g("Nodes"), listeners: g("JSEventListeners") }; };
const median = (a) => [...a].sort((x, y) => x - y)[Math.floor(a.length / 2)];

// 1. Todo el catálogo montado en un área (Cargar más hasta el final)
for (const vp of VIEWPORTS) {
  for (const area of ["maquillaje", "suplementos", "fajas-tenis"]) {
    const ctx = await newCtx(browser, vp); const page = await ctx.newPage(); const log = watch(page);
    const cdp = await ctx.newCDPSession(page); await cdp.send("Performance.enable");
    await step(A, `montar-todo-${area}-${vp.tag}`, async () => {
      await page.goto(`${BASE}/${area}`); await waitReady(page);
      const h0 = await heapMB(cdp);
      const t0 = Date.now(); let clicks = 0;
      while (await page.locator(".catalog-more button").count()) { await page.locator(".catalog-more button").click(); clicks++; }
      const ms = Date.now() - t0;
      await page.waitForTimeout(500);
      const h1 = await heapMB(cdp);
      const imgs = await page.evaluate(() => ({ total: document.images.length, loaded: [...document.images].filter((i) => i.complete && i.naturalWidth > 0).length }));
      return { ok: ms < 15000 && logCount(log) === 0, ev: `${clicks} clics en ${ms} ms; heap ${h0.heap}->${h1.heap} MB; nodos DOM ${h0.nodes}->${h1.nodes}; <img>=${imgs.total} (cargadas ${imgs.loaded}, lazy)` };
    });
    await ctx.close();
  }
}
// 2. /buscar con un término que coincide con casi todo: ¿se monta todo de golpe?
for (const vp of VIEWPORTS) {
  const ctx = await newCtx(browser, vp); const page = await ctx.newPage(); const log = watch(page);
  const cdp = await ctx.newCDPSession(page); await cdp.send("Performance.enable");
  await step(A, `buscar-termino-comun-monta-todos-los-resultados-${vp.tag}`, async () => {
    const t0 = Date.now();
    await page.goto(`${BASE}/buscar?q=a`); await page.waitForSelector("li.card");
    const ms = Date.now() - t0;
    const n = await page.locator("li.card").count();
    const h = await heapMB(cdp);
    const reqs = await page.evaluate(() => performance.getEntriesByType("resource").filter((r) => /\/products\//.test(r.name)).length);
    if (n > 100) await shot(page, `err-buscar-sin-paginar-${vp.tag}`, { clip: { x: 0, y: 0, width: vp.w, height: 500 } });
    return { ok: n <= 60, ev: `/buscar?q=a monta ${n} tarjetas sin paginar (el área pagina de 12 en 12); ${ms} ms; nodos DOM=${h.nodes}; heap=${h.heap} MB; fotos pedidas=${reqs}` };
  });
  await ctx.close();
}
// 3. Desplazamiento rápido en la lista completa de 404 tarjetas
for (const vp of VIEWPORTS) {
  const ctx = await newCtx(browser, vp); const page = await ctx.newPage(); const log = watch(page);
  await step(A, `desplazamiento-rapido-lista-completa-${vp.tag}`, async () => {
    await page.goto(`${BASE}/maquillaje`); await waitReady(page);
    while (await page.locator(".catalog-more button").count()) await page.locator(".catalog-more button").click();
    await page.evaluate(() => { window.__frames = []; let last = performance.now(); const loop = (t) => { window.__frames.push(t - last); last = t; window.__raf = requestAnimationFrame(loop); }; window.__raf = requestAnimationFrame(loop); });
    const H = await page.evaluate(() => document.documentElement.scrollHeight);
    const t0 = Date.now();
    for (let y = 0; y < H; y += 1500) { await page.mouse.wheel(0, 1500); await page.waitForTimeout(16); }
    for (let y = H; y > 0; y -= 2500) { await page.mouse.wheel(0, -2500); await page.waitForTimeout(16); }
    const ms = Date.now() - t0;
    const f = await page.evaluate(() => { cancelAnimationFrame(window.__raf); const a = window.__frames.slice(1).sort((x, y) => x - y); return { n: a.length, p50: a[Math.floor(a.length * 0.5)], p95: a[Math.floor(a.length * 0.95)], max: a[a.length - 1] }; });
    const o = await overflowX(page);
    return { ok: f.p95 < 100 && !o.over && logCount(log) === 0, ev: `alto ${H}px recorrido ida y vuelta en ${ms} ms; fotogramas: n=${f.n} p50=${f.p50?.toFixed(1)} ms p95=${f.p95?.toFixed(1)} ms máx=${f.max?.toFixed(0)} ms; consola=${logCount(log)}` };
  });
  await ctx.close();
}
// 4. Cargar más muy rápido (clics en ráfaga) y cambio de filtros en ráfaga
{
  const ctx = await newCtx(browser, VIEWPORTS[0]); const page = await ctx.newPage(); const log = watch(page);
  await page.goto(`${BASE}/fajas-tenis`); await waitReady(page);
  await step(A, "rafaga-de-clics-cargar-mas-y-cambio-de-categoria", async () => {
    for (let i = 0; i < 10; i++) await page.locator(".catalog-more button").click({ delay: 0, noWaitAfter: true }).catch(() => {});
    const sel = page.locator("select");
    for (let i = 0; i < 20; i++) await sel.selectOption(i % 2 ? "Tenis" : "Fajas");
    const txt = await page.locator(".catalog-count").innerText();
    const n = await page.locator("li.card").count();
    return { ok: logCount(log) === 0 && n === 12, ev: `«${txt}» tarjetas=${n} consola=${logCount(log)}` };
  });
  await ctx.close();
}
// 5. Carga del Inicio: móvil, CPU 4x/6x más lenta, red 3G (Fast 3G y Slow 3G). 3 repeticiones, sin caché.
const NET = {
  "sin-throttle": null,
  "fast3g": { latency: 150, downloadThroughput: (1.6 * 1024 * 1024) / 8, uploadThroughput: (750 * 1024) / 8 },
  "slow3g": { latency: 400, downloadThroughput: (400 * 1024) / 8, uploadThroughput: (400 * 1024) / 8 },
};
for (const [netName, net] of Object.entries(NET)) {
  for (const cpu of [1, 4, 6]) {
    if (netName === "sin-throttle" && cpu === 6) continue;
    const runs = [];
    for (let i = 0; i < 3; i++) {
      const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
      const page = await ctx.newPage();
      const cdp = await ctx.newCDPSession(page);
      await cdp.send("Network.enable"); await cdp.send("Network.setCacheDisabled", { cacheDisabled: true });
      if (net) await cdp.send("Network.emulateNetworkConditions", { offline: false, ...net });
      if (cpu > 1) await cdp.send("Emulation.setCPUThrottlingRate", { rate: cpu });
      let bytes = 0; cdp.on("Network.loadingFinished", (e) => { bytes += e.encodedDataLength; });
      await page.addInitScript(() => {
        window.__m = { lcp: 0, fcp: 0, long: 0 };
        new PerformanceObserver((l) => { for (const e of l.getEntries()) window.__m.lcp = e.startTime; }).observe({ type: "largest-contentful-paint", buffered: true });
        new PerformanceObserver((l) => { for (const e of l.getEntries()) if (e.name === "first-contentful-paint") window.__m.fcp = e.startTime; }).observe({ type: "paint", buffered: true });
        new PerformanceObserver((l) => { for (const e of l.getEntries()) window.__m.long += Math.max(0, e.duration - 50); }).observe({ type: "longtask", buffered: true });
      });
      const t0 = Date.now();
      await page.goto(`${BASE}/`, { waitUntil: "commit" });
      await page.waitForSelector("li.card", { timeout: 120000 });
      const cards = Date.now() - t0;
      await page.waitForTimeout(1500);
      const m = await page.evaluate(() => window.__m);
      const cls = await page.evaluate(() => new Promise((res) => { let v = 0; new PerformanceObserver((l) => { for (const e of l.getEntries()) if (!e.hadRecentInput) v += e.value; res(+v.toFixed(3)); }).observe({ type: "layout-shift", buffered: true }); setTimeout(() => res(+v.toFixed(3)), 300); }));
      runs.push({ cards, fcp: Math.round(m.fcp), lcp: Math.round(m.lcp), tbt: Math.round(m.long), kb: Math.round(bytes / 1024), cls });
      await ctx.close();
    }
    const med = (k) => median(runs.map((r) => r[k]));
    const ok = netName === "slow3g" ? med("cards") < 20000 : med("cards") < 8000;
    record(A, `inicio-movil-${netName}-cpu${cpu}x`, ok, `mediana de 3: tarjetas visibles ${med("cards")} ms; FCP ${med("fcp")} ms; LCP ${med("lcp")} ms; TBT aprox ${med("tbt")} ms; CLS ${med("cls")}; transferido ${med("kb")} KB (JS+CSS+catalog.json+fotos); corridas=${JSON.stringify(runs.map((r) => r.cards))}`);
  }
}
// 6. Desplazamiento rápido del Inicio con CPU 4x
{
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  const page = await ctx.newPage(); const cdp = await ctx.newCDPSession(page);
  await cdp.send("Emulation.setCPUThrottlingRate", { rate: 4 });
  await page.goto(`${BASE}/`); await waitReady(page);
  await step(A, "inicio-movil-scroll-rapido-cpu4x", async () => {
    await page.evaluate(() => { window.__f = []; let l = performance.now(); const loop = (t) => { window.__f.push(t - l); l = t; window.__r = requestAnimationFrame(loop); }; window.__r = requestAnimationFrame(loop); });
    for (let i = 0; i < 40; i++) { await page.mouse.wheel(0, 400); await page.waitForTimeout(16); }
    const f = await page.evaluate(() => { cancelAnimationFrame(window.__r); const a = window.__f.slice(1).sort((x, y) => x - y); return { p95: a[Math.floor(a.length * 0.95)], max: a[a.length - 1] }; });
    return { ok: f.p95 < 100, ev: `p95 fotograma ${f.p95?.toFixed(1)} ms, máx ${f.max?.toFixed(0)} ms` };
  });
  await ctx.close();
}
await browser.close();
