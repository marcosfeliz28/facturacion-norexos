// Área 1: flujos completos por área (catálogo real en BASE; variantes sintéticas en BASE_LIVE con API falsa en modo ok).
import { chromium, BASE, BASE_LIVE, API, VIEWPORTS, record, newCtx, watch, logCount, logText, overflowX, shot, cartOf, headerCount, waitReady } from "./lib.mjs";

const AREAS = [["maquillaje", "Maquillaje"], ["suplementos", "Suplementos"], ["fajas-tenis", "Fajas y tenis"]];
const browser = await chromium.launch();
await fetch(`${API}/__mode/ok`);

async function step(area, id, fn) {
  try { const r = await fn(); if (r === undefined) return record(area, id, true); return record(area, id, r.ok, r.ev); }
  catch (e) { return record(area, id, false, "EXCEPCION " + String(e.message).split("\n")[0]); }
}
const cards = (page) => page.locator("main ul.grid > li.card");

for (const vp of VIEWPORTS) {
  for (const [area, label] of AREAS) {
    const A = `flujo-${area}-${vp.tag}`;
    const ctx = await newCtx(browser, vp);
    const page = await ctx.newPage();
    const log = watch(page);
    await page.goto(`${BASE}/${area}`); await waitReady(page);
    const total = await page.evaluate(async (a) => { const c = await (await fetch("/catalog.json")).json(); return { n: c.items.filter((p) => p.area === a).length, cats: [...new Set(c.items.filter((p) => p.area === a).map((p) => p.category))] }; }, area);

    await step(A, "lista-inicial-12", async () => {
      const n = await cards(page).count();
      const txt = await page.locator(".catalog-count").innerText();
      return { ok: n === 12 && txt.includes(`de ${total.n}`), ev: `${n} tarjetas; «${txt}»` };
    });
    await step(A, "sin-desborde-horizontal-lista", async () => { const o = await overflowX(page); return { ok: !o.over, ev: JSON.stringify(o) }; });
    await step(A, "cargar-mas", async () => {
      await page.locator(".catalog-more button").click();
      const n = await cards(page).count();
      const url = page.url();
      return { ok: n === 24, ev: `${n} tarjetas tras Cargar más; url ${url}` };
    });
    await step(A, "cargar-mas-hasta-el-final", async () => {
      let guard = 0;
      while (await page.locator(".catalog-more button").count() && guard++ < 80) await page.locator(".catalog-more button").click();
      const n = await cards(page).count();
      const note = await page.locator(".catalog-more p").innerText();
      const focused = await page.evaluate(() => document.activeElement?.className + "|" + document.activeElement?.tagName);
      return { ok: n === total.n && /Llegaste al final/.test(note), ev: `${n}/${total.n}; foco en ${focused}; ${note}` };
    });
    await step(A, "ninguna-tarjeta-duplicada", async () => {
      const ids = await cards(page).evaluateAll((els) => els.map((e) => e.dataset.productId));
      return { ok: new Set(ids).size === ids.length, ev: `${ids.length} ids, ${new Set(ids).size} únicos` };
    });
    // Filtro por categoría y búsqueda
    for (const cat of total.cats) {
      await step(A, `filtro-categoria-${cat}`, async () => {
        await page.locator("select").selectOption(cat);
        const expected = await page.evaluate(async ([a, c]) => (await (await fetch("/catalog.json")).json()).items.filter((p) => p.area === a && p.category === c).length, [area, cat]);
        const txt = await page.locator(".catalog-count").innerText();
        const n = await cards(page).count();
        return { ok: txt.includes(String(expected)) && n === Math.min(12, expected) && page.url().includes("cat="), ev: `esperado ${expected}; «${txt}»; ${n} tarjetas; ${page.url()}` };
      });
    }
    await page.locator("select").selectOption("");
    await step(A, "busqueda-sin-resultados", async () => {
      await page.locator(".filters input[type=search]").fill("zzzz-no-existe");
      const t = await page.locator("main").innerText();
      return { ok: /0 productos con este filtro/.test(t) && /No hay productos con ese filtro/.test(t) && (await page.locator(".catalog-more button").count()) === 0, ev: t.slice(0, 160).replace(/\n/g, " | ") };
    });
    await page.locator(".filters input[type=search]").fill("");

    // Ficha → volver con foco y posición
    await step(A, "retorno-de-ficha-con-foco-y-posicion", async () => {
      await page.goto(`${BASE}/${area}`); await waitReady(page);
      await page.locator(".catalog-more button").click(); await page.locator(".catalog-more button").click();
      const target = cards(page).nth(20);
      await target.scrollIntoViewIfNeeded();
      const pid = await target.getAttribute("data-product-id");
      const y0 = await page.evaluate(() => Math.round(scrollY));
      await target.locator("a").first().click();
      await page.waitForURL(/\/p\//);
      await page.waitForSelector("article.product-detail h1");
      await page.goBack();
      await page.waitForSelector("main ul.grid");
      await page.waitForTimeout(500);
      const info = await page.evaluate(() => ({ y: Math.round(scrollY), pid: document.activeElement?.closest?.("li")?.dataset?.productId, n: document.querySelectorAll("main ul.grid > li").length }));
      const okY = Math.abs(info.y - y0) <= 40;
      if (!(info.pid === pid && okY && info.n === 36)) await shot(page, `err-retorno-${area}-${vp.tag}`);
      return { ok: info.pid === pid && okY && info.n === 36, ev: `antes y=${y0} pid=${pid}; después y=${info.y} foco pid=${info.pid} tarjetas=${info.n}` };
    });

    // Ficha real: añadir
    await page.goto(`${BASE}/${area}`); await waitReady(page);
    const avail = await page.evaluate(async (a) => (await (await fetch("/catalog.json")).json()).items.filter((p) => p.area === a && p.variants.some((v) => v.availability !== "agotado")).slice(0, 2).map((p) => ({ slug: p.slug, id: p.id, name: p.name })), area);
    await step(A, "ficha-y-anadir-al-carrito", async () => {
      await page.goto(`${BASE}/p/${avail[0].slug}`); await waitReady(page);
      const btn = page.getByRole("button", { name: /Añadir a plataforma/ });
      await btn.click();
      const msg = await page.locator("main p[role=status]").innerText();
      const c = await cartOf(page);
      const hc = await headerCount(page);
      return { ok: /Añadido/.test(msg) && c[area].length === 1 && hc.trim() === "1", ev: `msg=«${msg}» carrito=${JSON.stringify(c[area].map((l) => [l.name.slice(0, 20), l.qty]))} header=${hc}` };
    });
    await step(A, "anadir-mismo-producto-suma-cantidad", async () => {
      await page.getByRole("button", { name: /Añadir a plataforma/ }).click();
      const c = await cartOf(page);
      return { ok: c[area][0].qty === 2 && (await headerCount(page)).trim() === "1", ev: `qty=${c[area][0].qty} header=${await headerCount(page)}` };
    });
    await step(A, "anadir-desde-tarjeta-lista", async () => {
      await page.goto(`${BASE}/${area}`); await waitReady(page);
      const card = cards(page).filter({ has: page.locator("button.card-select:not([disabled])") }).first();
      await card.locator("button.card-select").click();
      const msg = await card.locator(".card-message").innerText();
      return { ok: /Añadido/.test(msg), ev: msg };
    });
    await step(A, "carrito-cambiar-cantidad-limites-y-quitar", async () => {
      await page.goto(`${BASE}/carrito`); await waitReady(page);
      const input = page.locator(`section[data-area=${area}] input[type=number]`).first();
      const res = {};
      for (const [k, val] of [["5", "5"], ["999", "999"], ["2.7", "2.7"], ["-3", "-3"]]) {
        await input.fill(val);
        const c = await cartOf(page);
        res[k] = c[area][0]?.qty ?? "linea eliminada";
        if (res[k] === "linea eliminada") { // reponer para seguir
          await page.goto(`${BASE}/p/${avail[0].slug}`); await waitReady(page);
          await page.getByRole("button", { name: /Añadir a plataforma/ }).click();
          await page.goto(`${BASE}/carrito`); await waitReady(page);
        }
      }
      // Tras E-01: un valor inválido (-3, 0, vacío) ya no elimina la línea; se conserva la última cantidad válida y «Quitar» la elimina.
      await page.getByRole("button", { name: /^Quitar/ }).first().click();
      res["quitar"] = (await cartOf(page))[area].length === 0 ? "linea eliminada" : "sigue";
      await page.goto(`${BASE}/p/${avail[0].slug}`); await waitReady(page); // reponer para los pasos siguientes
      await page.getByRole("button", { name: /Añadir a plataforma/ }).click();
      await page.goto(`${BASE}/carrito`); await waitReady(page);
      const ok = res["5"] === 5 && res["999"] === 99 && res["2.7"] === 2 && res["-3"] === 2 && res["quitar"] === "linea eliminada";
      return { ok, ev: JSON.stringify(res) };
    });
    await step(A, "carrito-persiste-al-recargar", async () => {
      const before = await cartOf(page);
      await page.reload(); await waitReady(page);
      const after = await cartOf(page);
      const shown = await page.locator(`section[data-area=${area}] h2`).innerText();
      return { ok: JSON.stringify(before) === JSON.stringify(after) && /\(\d+\)/.test(shown), ev: `${shown}` };
    });
    await step(A, "cotizacion-ir-y-volver-con-ancla", async () => {
      await page.goto(`${BASE}/carrito`); await waitReady(page);
      await page.locator(`section[data-area=${area}] a.btn`, { hasText: "Pedir cotización" }).click();
      await page.waitForSelector(".quote-review");
      const o = await overflowX(page);
      await shot(page, `cotizacion-${area}-${vp.tag}`, { fullPage: false });
      await page.getByRole("link", { name: /Volver al carrito/ }).first().click();
      await page.waitForSelector("section.cart-group");
      await page.waitForTimeout(400);
      const foc = await page.evaluate(() => document.activeElement?.id);
      return { ok: foc === `h-${area}` && !o.over, ev: `foco tras volver=${foc}; overflow=${JSON.stringify(o)}` };
    });
    await step(A, "cotizacion-validacion-sin-envio", async () => {
      await page.goto(`${BASE}/cotizacion/${area}`); await waitReady(page);
      await page.getByRole("button", { name: /WhatsApp/ }).click();
      const errs = await page.locator("[role=alert]").allInnerTexts();
      return { ok: errs.length >= 2, ev: errs.join(" | ") };
    });
    await step(A, "cotizacion-numero-de-prueba-config-pendiente", async () => {
      await page.getByLabel("Nombre").fill("Prueba QA");
      await page.getByLabel("Teléfono").fill("809 555 0100");
      await page.getByRole("button", { name: /WhatsApp/ }).click();
      const t = await page.locator("[role=alert]").allInnerTexts();
      return { ok: t.some((x) => /Configuración pendiente/.test(x)), ev: t.join(" | ") };
    });
    await step(A, "mi-espacio-abrir-y-cerrar-devuelve-foco", async () => {
      await page.goto(`${BASE}/${area}`); await waitReady(page);
      await page.locator("#account-link").click();
      await page.waitForSelector(".my-space");
      const o = await overflowX(page);
      await page.getByRole("button", { name: "Cerrar Mi espacio" }).click();
      await page.waitForTimeout(500);
      const foc = await page.evaluate(() => document.activeElement?.id);
      return { ok: foc === "account-link" && new URL(page.url()).pathname === `/${area}` && !o.over, ev: `foco=${foc} url=${page.url()} overflow=${o.over}` };
    });
    await step(A, "consola-limpia-en-el-flujo", async () => ({ ok: logCount(log) === 0, ev: logText(log).slice(0, 400) }));
    await ctx.close();
  }
}

// Variantes (catálogo sintético con API en vivo)
for (const vp of VIEWPORTS) {
  const A = `variantes-${vp.tag}`;
  const ctx = await newCtx(browser, vp); const page = await ctx.newPage(); const log = watch(page);
  await page.goto(`${BASE_LIVE}/maquillaje`); await waitReady(page);
  await step(A, "control-positivo-api-en-vivo-visible", async () => {
    const t = await page.locator("main").innerText();
    return { ok: /QA Labial multitono/.test(t), ev: "producto sintético presente en lista: " + /QA Labial multitono/.test(t) };
  });
  await step(A, "tarjeta-multivariante-pide-elegir", async () => {
    const card = page.locator("li.card", { hasText: "QA Labial multitono" });
    const t = await card.innerText();
    return { ok: /Elegir opción/.test(t), ev: t.replace(/\n/g, " | ") };
  });
  await page.goto(`${BASE_LIVE}/p/qa-multi-maquillaje-aaaaaa`); await waitReady(page);
  await step(A, "ficha-boton-deshabilitado-hasta-elegir", async () => {
    const b = page.locator("button.buy");
    return { ok: (await b.isDisabled()) && /Elige una opción/.test(await b.innerText()), ev: await b.innerText() };
  });
  await step(A, "variante-agotada-no-se-agrega", async () => {
    await page.getByLabel(/Negro/).check();
    const b = page.locator("button.buy");
    return { ok: (await b.isDisabled()) && /Agotado/.test(await b.innerText()), ev: await b.innerText() };
  });
  await step(A, "variante-ok-agrega-y-precio-centinela", async () => {
    await page.getByLabel(/Rojo/).check();
    const price = await page.locator("p.price").innerText();
    await page.locator("button.buy").click();
    const c = await cartOf(page);
    return { ok: /123,456\.78/.test(price) && c.maquillaje.length === 1 && c.maquillaje[0].label === "Rojo", ev: `${price} / ${JSON.stringify(c.maquillaje.map((l) => [l.label, l.price, l.qty]))}` };
  });
  await step(A, "dos-variantes-del-mismo-producto-son-lineas-distintas", async () => {
    await page.getByLabel(/Nude/).check();
    await page.locator("button.buy").click();
    const c = await cartOf(page);
    return { ok: c.maquillaje.length === 2 && (await headerCount(page)).trim() === "1", ev: `lineas=${c.maquillaje.length} header(productos distintos)=${await headerCount(page)}` };
  });
  await step(A, "otra-area-sintetica-suplementos-tenis-faja", async () => {
    for (const s of ["qa-multi-suplementos-bbbbbb", "qa-multi-tenis-cccccc", "qa-multi-faja-dddddd"]) {
      await page.goto(`${BASE_LIVE}/p/${s}`); await waitReady(page);
      await page.locator("input[name=variant]").first().check();
      await page.locator("button.buy").click();
    }
    const c = await cartOf(page);
    return { ok: c.suplementos.length === 1 && c["fajas-tenis"].length === 2, ev: `sup=${c.suplementos.length} fajas-tenis=${c["fajas-tenis"].length}` };
  });
  await step(A, "limite-20-productos-distintos-y-rechazo-del-21", async () => {
    const r = await page.evaluate(async () => {
      const lines = []; const mk = (i) => ({ variantId: `v${i}`, productId: `p${i}`, slug: `x-${i}`, name: `X${i}`, label: "u", price: 10, qty: 1 });
      const carts = { maquillaje: [], suplementos: [], "fajas-tenis": [] };
      for (let i = 0; i < 25; i++) carts.maquillaje.push(mk(i));
      localStorage.setItem("tienda.carts.v1", JSON.stringify(carts));
      return true;
    });
    await page.goto(`${BASE_LIVE}/carrito`); await waitReady(page);
    const h = await headerCount(page);
    // 20 productos están en el carrito; añadir uno nuevo (21) debe rechazarse
    await page.goto(`${BASE_LIVE}/p/qa-multi-suplementos-bbbbbb`); await waitReady(page);
    await page.locator("input[name=variant]").first().check();
    await page.locator("button.buy").click();
    const msg = await page.locator("main p[role=status]").innerText();
    return { ok: h.trim() === "20" && /hasta 20/.test(msg), ev: `header tras cargar 25 manipulados=${h}; mensaje 21º=«${msg}»` };
  });
  await step(A, "consola-limpia-variantes", async () => ({ ok: logCount(log) === 0, ev: logText(log).slice(0, 400) }));
  await ctx.close();
}
await browser.close();
