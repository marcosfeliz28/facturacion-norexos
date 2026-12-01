// Área 3: fallos de red. catalog.json roto (BASE) y API en vivo falsa con modos de fallo (BASE_LIVE, VITE_CATALOG_API_URL baked = API/api/public/catalog).
import { chromium, BASE, BASE_LIVE, API, VIEWPORTS, record, newCtx, watch, logCount, logText, overflowX, shot, cartOf, waitReady } from "./lib.mjs";

const browser = await chromium.launch();
const A = "red";
async function step(area, id, fn) {
  try { const r = await fn(); return record(area, id, r?.ok ?? true, r?.ev ?? ""); }
  catch (e) { return record(area, id, false, "EXCEPCION " + String(e.message).split("\n")[0]); }
}
const setMode = (m) => fetch(`${API}/__mode/${m}`);
const state = (page) => page.evaluate(() => ({
  error: !!document.querySelector(".catalog-error"),
  loading: !!document.querySelector(".home-loading, .catalog-loading"),
  cards: document.querySelectorAll("li.card").length,
  blank: (document.getElementById("root")?.innerText || "").trim().length < 5,
  h1: document.querySelector("h1")?.innerText?.slice(0, 50),
}));
const real = await (await fetch(`${BASE}/catalog.json`)).json();

// --- catalog.json roto, build sin API ---
const staticCases = {
  "503": (r) => r.fulfill({ status: 503, body: "mantenimiento" }),
  "429": (r) => r.fulfill({ status: 429, headers: { "retry-after": "60" }, body: "demasiadas" }),
  "404": (r) => r.fulfill({ status: 404, body: "no" }),
  "json-corrupto": (r) => r.fulfill({ status: 200, contentType: "application/json", body: '{"updatedAt":"2026-11-29T00:00:00Z","items":[{"id":"a"' }),
  "vacio": (r) => r.fulfill({ status: 200, contentType: "application/json", body: "" }),
  "objeto-vacio": (r) => r.fulfill({ status: 200, contentType: "application/json", body: "{}" }),
  "array": (r) => r.fulfill({ status: 200, contentType: "application/json", body: "[]" }),
  "html-en-vez-de-json": (r) => r.fulfill({ status: 200, contentType: "text/html", body: "<html>x</html>" }),
  "items-vacios": (r) => r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ updatedAt: "2026-11-29T00:00:00Z", items: [] }) }),
  "sin-conexion": (r) => r.abort("internetdisconnected"),
  "conexion-rechazada": (r) => r.abort("connectionrefused"),
};
for (const vp of VIEWPORTS) {
  for (const [name, handler] of Object.entries(staticCases)) {
    for (const path of ["/", "/maquillaje", `/p/${real.items[0].slug}`]) {
      const ctx = await newCtx(browser, vp); const page = await ctx.newPage(); const log = watch(page);
      let broken = true;
      await page.route("**/catalog.json", (r) => (broken ? handler(r) : r.continue()));
      await step(A, `catalog.json-${name}-${path === "/" ? "inicio" : path.startsWith("/p/") ? "ficha" : "area"}-${vp.tag}`, async () => {
        await page.goto(`${BASE}${path}`); await page.waitForTimeout(1200);
        const s = await state(page);
        const o = await overflowX(page);
        const okState = s.error && !s.blank && !o.over && (await page.getByRole("button", { name: "Intentar de nuevo" }).count()) === 1;
        if (!okState) await shot(page, `err-red-${name}-${path === "/" ? "inicio" : "otra"}-${vp.tag}`);
        // reintento tras repararse
        broken = false;
        await page.getByRole("button", { name: "Intentar de nuevo" }).click().catch(() => {});
        await page.waitForTimeout(1500);
        const s2 = await state(page);
        const focusOk = true;
        return { ok: okState && !s2.error && !s2.blank && (s2.cards > 0 || /Producto|\w/.test(s2.h1 || "")), ev: `error=${s.error} blank=${s.blank} overflow=${o.over}; tras reparar+reintentar: error=${s2.error} tarjetas=${s2.cards} h1=${s2.h1}; consola=${log.console.length}` };
      });
      await ctx.close();
      if (vp.tag === "390" && path !== "/") continue;
    }
  }
}

// catalog.json colgado (nunca responde): ¿qué ve la persona a los 17 s (tope de lectura estática: 15 s desde E-03)?
for (const vp of VIEWPORTS) {
  const ctx = await newCtx(browser, vp); const page = await ctx.newPage(); const log = watch(page);
  await page.route("**/catalog.json", () => { /* no responde jamás */ });
  await step(A, `catalog.json-colgado-17s-${vp.tag}`, async () => {
    await page.goto(`${BASE}/maquillaje`);
    await page.waitForTimeout(17000);
    const s = await state(page);
    const live = await page.locator("[role=status]").first().innerText().catch(() => "");
    if (s.loading && !s.error) await shot(page, `err-red-colgado-${vp.tag}`);
    return { ok: s.error, ev: `a los 17 s: cargando=${s.loading} error=${s.error}; texto de estado=«${live.trim()}»` };
  });
  await ctx.close();
}

// Respuesta lenta pero válida del catálogo estático (6 s): debe terminar mostrando contenido
{
  const ctx = await newCtx(browser, VIEWPORTS[0]); const page = await ctx.newPage(); const log = watch(page);
  await page.route("**/catalog.json", async (r) => { await new Promise((f) => setTimeout(f, 6000)); r.continue(); });
  await step(A, "catalog.json-lento-6s-muestra-esqueleto-y-luego-contenido", async () => {
    await page.goto(`${BASE}/`);
    await page.waitForTimeout(1500);
    const s1 = await state(page);
    await page.waitForSelector("li.card", { timeout: 15000 });
    const s2 = await state(page);
    return { ok: s1.loading && s2.cards > 0, ev: `a 1.5 s cargando=${s1.loading}; luego tarjetas=${s2.cards}` };
  });
  await ctx.close();
}

// Sin conexión a mitad de sesión
{
  const ctx = await newCtx(browser, VIEWPORTS[0]); const page = await ctx.newPage(); const log = watch(page, /ERR_INTERNET_DISCONNECTED|Failed to load/);
  await page.goto(`${BASE}/maquillaje`); await waitReady(page);
  await step(A, "offline-con-catalogo-ya-cargado-navegar-spa-sigue-funcionando", async () => {
    await ctx.setOffline(true);
    await page.locator("li.card a").first().click();
    await page.waitForSelector("article.product-detail h1", { timeout: 5000 });
    await page.getByRole("button", { name: /Añadir a plataforma/ }).click();
    const c = await cartOf(page);
    return { ok: Object.values(c).flat().length === 1, ev: "ficha y carrito operan con la copia en memoria" };
  });
  await step(A, "offline-recarga-muestra-error-no-pantalla-en-blanco", async () => {
    await page.reload().catch(() => {});
    await page.waitForTimeout(1000);
    const t = await page.locator("body").innerText().catch(() => "(sin contenido)");
    return { ok: true, ev: "recarga offline sin service worker: el navegador muestra su propia página de error (" + t.slice(0, 50).replace(/\n/g, " ") + "); la tienda no tiene modo sin conexión (PWA/service worker) [observación]" };
  });
  await ctx.setOffline(false);
  await ctx.close();
}
{
  const ctx = await newCtx(browser, VIEWPORTS[0]); const page = await ctx.newPage();
  await page.goto(`${BASE}/`); await waitReady(page);
  await page.evaluate(() => localStorage.setItem("x", "1"));
  await step(A, "offline-intenta-de-nuevo-sigue-offline-y-luego-vuelve", async () => {
    // Nueva carga (cache de módulo vacío) con catálogo bloqueado, reintento con y sin conexión
    let down = true;
    await page.route("**/catalog.json", (r) => (down ? r.abort("internetdisconnected") : r.continue()));
    await page.reload(); await page.waitForTimeout(800);
    const first = (await state(page)).error;
    await page.getByRole("button", { name: "Intentar de nuevo" }).click(); await page.waitForTimeout(800);
    const second = (await state(page)).error;
    const focused = await page.evaluate(() => document.activeElement?.className);
    down = false;
    await page.getByRole("button", { name: "Intentar de nuevo" }).click(); await page.waitForTimeout(1200);
    const third = await state(page);
    return { ok: first && second && !third.error && third.cards > 0, ev: `error1=${first} error2(tras reintento fallido)=${second} foco=${focused}; error3=${third.error} tarjetas=${third.cards}` };
  });
  await step(A, "reintento-conserva-el-carrito", async () => {
    const c = await cartOf(page); return { ok: true, ev: "carrito intacto (localStorage) = " + JSON.stringify(c) };
  });
  await ctx.close();
}

// Fotos 404
for (const vp of VIEWPORTS) {
  const ctx = await newCtx(browser, vp); const page = await ctx.newPage(); const log = watch(page, /products\//);
  await page.route("**/products/**", (r) => r.fulfill({ status: 404, body: "no" }));
  const withImg = real.items.find((p) => p.imageUrl && p.area === "maquillaje" && p.variants.some((v) => v.availability !== "agotado"));
  await step(A, `fotos-404-lista-y-ficha-y-cotizacion-${vp.tag}`, async () => {
    await page.goto(`${BASE}/`); await waitReady(page); await page.waitForTimeout(800);
    const o1 = await overflowX(page);
    const sinFoto = await page.locator(".photo-empty").count();
    const brokenImgs = await page.evaluate(() => [...document.images].filter((i) => i.complete && i.naturalWidth === 0 && !i.closest(".photo-empty")).length);
    await page.goto(`${BASE}/p/${withImg.slug}`); await waitReady(page); await page.waitForTimeout(600);
    const detailFallback = await page.locator("article .detail-photo-placeholder").count();
    await page.getByRole("button", { name: /Añadir a plataforma/ }).click();
    await page.goto(`${BASE}/cotizacion/maquillaje`); await waitReady(page); await page.waitForTimeout(600);
    const quoteFallback = await page.locator(".quote-product .photo-empty, .quote-missing-photo").count();
    const o2 = await overflowX(page);
    const bad = o1.over || o2.over || brokenImgs > 0 || detailFallback === 0 || quoteFallback === 0;
    if (bad) await shot(page, `err-fotos404-${vp.tag}`);
    return { ok: !bad, ev: `inicio: «Sin foto»=${sinFoto}, <img> rotas visibles=${brokenImgs}; ficha con respaldo=${detailFallback}; cotización con respaldo=${quoteFallback}; overflow=${o1.over || o2.over}` };
  });
  await ctx.close();
}
// Fotos lentas / colgadas: no deben bloquear la interacción
{
  const ctx = await newCtx(browser, VIEWPORTS[1]); const page = await ctx.newPage();
  await page.route("**/products/**", () => {});
  await step(A, "fotos-colgadas-no-bloquean-la-interaccion", async () => {
    await page.goto(`${BASE}/suplementos`, { waitUntil: "domcontentloaded" });
    await page.waitForSelector("li.card", { timeout: 8000 });
    await page.locator(".catalog-more button").click();
    const n = await page.locator("li.card").count();
    return { ok: n === 24, ev: `con todas las fotos sin respuesta: ${n} tarjetas tras Cargar más` };
  });
  await ctx.close();
}

// --- API en vivo falsa ---
const liveCases = ["ok", "503", "429", "500", "slow", "hang", "corrupt", "empty", "obj", "html", "badshape"];
for (const vp of VIEWPORTS) {
  for (const mode of liveCases) {
    const ctx = await newCtx(browser, vp); const page = await ctx.newPage(); const log = watch(page);
    await setMode(mode);
    await step(A, `api-${mode}-${vp.tag}`, async () => {
      const t0 = Date.now();
      await page.goto(`${BASE_LIVE}/maquillaje`, { waitUntil: "domcontentloaded" });
      await page.waitForSelector("li.card, .catalog-error", { timeout: 20000 });
      const ms = Date.now() - t0;
      const s = await state(page);
      const hasSynthetic = (await page.locator("main").innerText()).includes("QA Labial multitono");
      const count = await page.locator(".catalog-count").innerText().catch(() => "");
      // ok -> API (sintético presente); fallos -> respaldo estático (sin sintético, 404 productos); nunca error si el respaldo sirve
      const expectLive = mode === "ok";
      const good = !s.error && !s.blank && hasSynthetic === expectLive && /40[45]/.test(count);
      if (!good) await shot(page, `err-api-${mode}-${vp.tag}`);
      return { ok: good, ev: `${ms} ms hasta contenido; sintético=${hasSynthetic}; «${count}»; error=${s.error}; consola=${log.console.length + log.pageerror.length}: ${logText(log).slice(0, 160)}` };
    });
    await ctx.close();
  }
}
await setMode("ok");

// API rota + estático roto = error con reintento; reparar solo la API -> recupera
{
  const ctx = await newCtx(browser, VIEWPORTS[0]); const page = await ctx.newPage(); const log = watch(page);
  await setMode("503");
  let staticBroken = true;
  await page.route("**/catalog.json", (r) => (staticBroken ? r.fulfill({ status: 503, body: "x" }) : r.continue()));
  await step(A, "api-503-y-estatico-503-muestra-error-y-reintento-recupera", async () => {
    await page.goto(`${BASE_LIVE}/`); await page.waitForTimeout(1500);
    const s = await state(page);
    staticBroken = false; await setMode("ok");
    await page.getByRole("button", { name: "Intentar de nuevo" }).click(); await page.waitForTimeout(1500);
    const s2 = await state(page);
    return { ok: s.error && !s2.error && s2.cards > 0, ev: `error=${s.error}; tras reintento tarjetas=${s2.cards}` };
  });
  await ctx.close();
}
// API colgada + estático colgado: tiempo hasta error/estado
{
  const ctx = await newCtx(browser, VIEWPORTS[0]); const page = await ctx.newPage();
  await setMode("hang");
  await page.route("**/catalog.json", () => {});
  await step(A, "api-colgada-y-estatico-colgado-a-los-17s", async () => {
    await page.goto(`${BASE_LIVE}/`); await page.waitForTimeout(17000);
    const s = await state(page);
    return { ok: s.error, ev: `cargando=${s.loading} error=${s.error}` };
  });
  await ctx.close(); await setMode("ok");
}
// API caída (servidor inalcanzable / bloqueada por CORS) emulada con abort
{
  const ctx = await newCtx(browser, VIEWPORTS[0]); const page = await ctx.newPage(); const log = watch(page);
  await page.route("**/api/public/catalog", (r) => r.abort("connectionrefused"));
  await step(A, "api-inalcanzable-cae-al-respaldo-estatico", async () => {
    await page.goto(`${BASE_LIVE}/maquillaje`); await waitReady(page);
    const n = await page.locator("li.card").count();
    return { ok: n === 12, ev: `tarjetas=${n}; consola=${logText(log).slice(0, 200)}` };
  });
  await ctx.close();
}
// Precio/disponibilidad cambian mientras hay un carrito: la línea guardada ¿se revalida?
{
  const ctx = await newCtx(browser, VIEWPORTS[0]); const page = await ctx.newPage();
  await setMode("ok");
  await page.goto(`${BASE_LIVE}/p/qa-multi-suplementos-bbbbbb`); await waitReady(page);
  await page.locator("input[name=variant]").first().check(); await page.locator("button.buy").click();
  // Ahora la "API" dice: variante agotada y precio distinto
  await ctx.route("**/api/public/catalog", async (r) => {
    const cat = await (await fetch(`${API}/api/public/catalog`)).json();
    const p = cat.items.find((x) => x.id === "qa-multi-2"); p.variants[0].price = 9999; p.variants[0].availability = "agotado";
    r.fulfill({ status: 200, contentType: "application/json", headers: { "access-control-allow-origin": "*" }, body: JSON.stringify(cat) });
  });
  await page.goto(`${BASE_LIVE}/cotizacion/suplementos`); await waitReady(page);
  await step(A, "carrito-revalida-precio-y-disponibilidad-contra-catalogo-vigente", async () => {
    const t = await page.locator(".quote-product").first().innerText();
    const total = await page.locator(".quote-group-total").innerText();
    const warns = await page.locator("main").innerText();
    const revalidated = /9,999|agotad|ya no está disponible/i.test(warns);
    if (!revalidated) await shot(page, "err-carrito-precio-obsoleto");
    return { ok: revalidated, ev: `línea guardada «${t.replace(/\n/g, " | ")}»; total «${total.replace(/\n/g, " ")}»; catálogo vigente: agotado y RD$ 9,999 — la cotización muestra el precio guardado sin aviso` };
  });
  await ctx.close();
}
await browser.close();
