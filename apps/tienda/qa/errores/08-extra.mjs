// Pruebas adicionales: varias pestañas, almacenamiento bloqueado, sin JavaScript, enlaces profundos, filtros al volver, anchos intermedios, apaisado, navegación en ráfaga.
import {
  chromium,
  BASE,
  BASE_LIVE,
  API,
  VIEWPORTS,
  record,
  newCtx,
  watch,
  logCount,
  logText,
  overflowX,
  shot,
  cartOf,
  headerCount,
  waitReady,
} from "./lib.mjs";

const browser = await chromium.launch();
const A = "extra";
await fetch(`${API}/__mode/ok`);
async function step(area, id, fn) {
  try {
    const r = await fn();
    return record(area, id, r?.ok ?? true, r?.ev ?? "");
  } catch (e) {
    return record(
      area,
      id,
      false,
      "EXCEPCION " + String(e.message).split("\n")[0],
    );
  }
}
const real = await (await fetch(`${BASE}/catalog.json`)).json();
const pick = (area, n = 0) =>
  real.items.filter(
    (p) =>
      p.area === area && p.variants.some((v) => v.availability !== "agotado"),
  )[n];

// Dos pestañas del mismo navegador: el carrito de una no se entera de la otra y puede pisarla
{
  const ctx = await newCtx(browser, VIEWPORTS[0]);
  const a = await ctx.newPage(),
    b = await ctx.newPage();
  const p1 = pick("maquillaje", 0),
    p2 = pick("suplementos", 0);
  await a.goto(`${BASE}/p/${p1.slug}`);
  await waitReady(a);
  await b.goto(`${BASE}/p/${p2.slug}`);
  await waitReady(b);
  await step(
    A,
    "dos-pestanas-no-se-pierden-productos-del-carrito",
    async () => {
      await a.getByRole("button", { name: /Añadir a plataforma/ }).click(); // pestaña A añade maquillaje
      await b.getByRole("button", { name: /Añadir a plataforma/ }).click(); // pestaña B (estado en memoria viejo) añade suplemento
      const stored = await cartOf(b);
      const n = Object.values(stored).flat().length;
      const hdrA = await headerCount(a);
      await a.reload();
      await waitReady(a);
      const hdrA2 = await headerCount(a);
      if (n < 2) await shot(b, "err-dos-pestanas");
      return {
        ok: n === 2,
        ev: `localStorage tras añadir en A y luego en B: ${n} línea(s) (esperado 2: se perdió el producto de la pestaña A si es 1); contador A sin recargar=${hdrA}, tras recargar=${hdrA2}`,
      };
    },
  );
  await step(
    A,
    "dos-pestanas-el-contador-se-actualiza-sin-recargar",
    async () => {
      const x = await ctx.newPage(),
        y = await ctx.newPage();
      await x.goto(`${BASE}/carrito`);
      await waitReady(x);
      await y.goto(`${BASE}/p/${pick("fajas-tenis", 0).slug}`);
      await waitReady(y);
      await y.getByRole("button", { name: /Añadir a plataforma/ }).click();
      await x.waitForTimeout(500);
      const t = await x
        .locator("h1 + *")
        .first()
        .innerText()
        .catch(() => "");
      const shown = await x
        .locator("section[data-area=fajas-tenis] h2")
        .innerText();
      return {
        ok: /\(1\)/.test(shown) || /\(2\)/.test(shown),
        ev: `pestaña X (carrito abierto) tras añadir en Y: «${shown}» (no hay evento storage: no se entera hasta recargar)`,
      };
    },
  );
  await ctx.close();
}
// Almacenamiento bloqueado (modo privado estricto / cookies bloqueadas)
{
  const ctx = await newCtx(browser, VIEWPORTS[0]);
  const page = await ctx.newPage();
  const log = watch(page);
  await page.addInitScript(() => {
    const boom = () => {
      throw new DOMException("blocked", "SecurityError");
    };
    Object.defineProperty(window, "localStorage", { get: boom });
  });
  await step(
    A,
    "localStorage-bloqueado-la-tienda-funciona-con-carrito-en-memoria",
    async () => {
      await page.goto(`${BASE}/p/${pick("maquillaje", 1).slug}`);
      await waitReady(page);
      await page.getByRole("button", { name: /Añadir a plataforma/ }).click();
      const hc = await headerCount(page);
      await page
        .locator(".header-cart, nav a", { hasText: /Revisar compra/ })
        .first()
        .click({ force: true });
      await page.waitForSelector("section.cart-group");
      const g = await page
        .locator("section[data-area=maquillaje] h2")
        .innerText();
      return {
        ok: logCount(log) === 0 && /\(1\)/.test(g),
        ev: `contador=${hc}; ${g}; consola=${logText(log).slice(0, 200)} (el carrito vive en memoria y se pierde al recargar: sin aviso al usuario)`,
      };
    },
  );
  await ctx.close();
}
// Sin JavaScript
{
  const ctx = await browser.newContext({
    javaScriptEnabled: false,
    viewport: { width: 390, height: 844 },
  });
  const page = await ctx.newPage();
  await step(A, "sin-javascript-aviso-al-usuario", async () => {
    await page.goto(`${BASE}/`);
    const t = (await page.locator("body").innerText()).trim();
    if (!t) await shot(page, "err-sin-js");
    return {
      ok: t.length > 0,
      ev: `texto visible sin JS: «${t.slice(0, 80)}» (no hay <noscript>)`,
    };
  });
  await ctx.close();
}
// Enlaces profundos de Mi espacio y retorno
{
  const ctx = await newCtx(browser, VIEWPORTS[0]);
  const page = await ctx.newPage();
  const log = watch(page);
  await step(
    A,
    "mi-espacio-entrada-directa-cerrar-lleva-al-inicio-con-foco",
    async () => {
      await page.goto(`${BASE}/mi-espacio`);
      await page.waitForSelector(".my-space");
      await page.getByRole("button", { name: "Cerrar Mi espacio" }).click();
      await page.waitForTimeout(500);
      const f = await page.evaluate(() => document.activeElement?.id);
      return {
        ok: new URL(page.url()).pathname === "/" && f === "account-link",
        ev: `url=${page.url()} foco=${f}`,
      };
    },
  );
  await step(
    A,
    "mi-espacio-desde-ficha-atras-del-navegador-devuelve-foco",
    async () => {
      await page.goto(`${BASE}/p/${pick("suplementos", 2).slug}`);
      await waitReady(page);
      await page.locator("#account-link").click();
      await page.waitForSelector(".my-space");
      await page.goBack();
      await page.waitForSelector("article.product-detail");
      await page.waitForTimeout(400);
      const f = await page.evaluate(() => document.activeElement?.id);
      return { ok: f === "account-link", ev: `foco tras Atrás=${f}` };
    },
  );
  await step(A, "atras-y-adelante-en-rafaga-sin-errores", async () => {
    await page.goto(`${BASE}/`);
    await waitReady(page);
    for (const path of [
      "/maquillaje",
      "/suplementos",
      "/carrito",
      "/fajas-tenis",
      "/mi-espacio",
    ]) {
      await page
        .evaluate(
          (p) => document.querySelector(`a[href="${p}"]`)?.click(),
          path,
        )
        .catch(() => {});
    }
    for (let i = 0; i < 12; i++) {
      await page.goBack().catch(() => {});
      await page.goForward().catch(() => {});
    }
    await page.waitForTimeout(500);
    const blank = await page.evaluate(
      () =>
        (document.getElementById("root")?.innerText || "").trim().length < 5,
    );
    return {
      ok: !blank && logCount(log) === 0,
      ev: `url=${page.url()} blanco=${blank} consola=${logText(log).slice(0, 200)}`,
    };
  });
  await ctx.close();
}
// Filtros y «Cargar más» al volver de una ficha
for (const vp of VIEWPORTS) {
  const ctx = await newCtx(browser, vp);
  const page = await ctx.newPage();
  const log = watch(page);
  await step(
    A,
    `volver-de-ficha-conserva-categoria-busqueda-y-cantidad-${vp.tag}`,
    async () => {
      await page.goto(`${BASE}/fajas-tenis`);
      await waitReady(page);
      await page.locator("select").selectOption("Tenis");
      await page.locator(".filters input[type=search]").fill("nike");
      await page.locator(".catalog-more button").click();
      const total = await page.locator(".catalog-count").innerText();
      const n0 = await page.locator("li.card").count();
      const url0 = page.url();
      const card = page.locator("li.card").nth(14);
      await card.scrollIntoViewIfNeeded();
      const pid = await card.getAttribute("data-product-id");
      await card.locator("a").first().click();
      await page.waitForSelector("article.product-detail");
      await page.goBack();
      await page.waitForSelector("li.card");
      await page.waitForTimeout(500);
      const r = await page.evaluate(() => ({
        q: document.querySelector(".filters input").value,
        c: document.querySelector("select").value,
        n: document.querySelectorAll("li.card").length,
        foc: document.activeElement?.closest("li")?.dataset?.productId,
        url: location.href,
      }));
      const ok =
        r.q === "nike" &&
        r.c === "Tenis" &&
        r.n === n0 &&
        r.foc === pid &&
        r.url === url0;
      if (!ok) await shot(page, `err-volver-filtros-${vp.tag}`);
      return {
        ok,
        ev: `antes: «${total}» ${n0} tarjetas ${url0}; después: ${JSON.stringify(r)}`,
      };
    },
  );
  await step(A, `recargar-con-filtros-y-cargar-mas-${vp.tag}`, async () => {
    await page.reload();
    await waitReady(page);
    const r = await page.evaluate(() => ({
      q: document.querySelector(".filters input").value,
      c: document.querySelector("select").value,
      n: document.querySelectorAll("li.card").length,
    }));
    return { ok: r.q === "nike" && r.c === "Tenis", ev: JSON.stringify(r) };
  });
  await ctx.close();
}
// Barrido de anchos (puntos de corte) en las rutas principales
const widths = [320, 360, 414, 600, 767, 768, 820, 1024, 1280, 1920];
const slug = pick("maquillaje", 3).slug;
for (const w of widths) {
  const ctx = await newCtx(browser, { w, h: 800 });
  const page = await ctx.newPage();
  const log = watch(page);
  await page.addInitScript(
    (p) =>
      localStorage.setItem(
        "tienda.carts.v1",
        JSON.stringify({
          maquillaje: [
            {
              variantId: p.v,
              productId: p.id,
              slug: p.slug,
              name: p.name,
              label: "Único",
              price: p.price,
              qty: 2,
            },
          ],
          suplementos: [],
          "fajas-tenis": [],
        }),
      ),
    {
      v: pick("maquillaje", 3).variants[0].id,
      id: pick("maquillaje", 3).id,
      slug,
      name: pick("maquillaje", 3).name,
      price: pick("maquillaje", 3).variants[0].price,
    },
  );
  const bad = [];
  for (const r of [
    "/",
    "/maquillaje",
    `/p/${slug}`,
    "/carrito",
    "/cotizacion/maquillaje",
    "/mi-espacio",
    "/norexos",
    "/buscar?q=nike",
  ]) {
    await page.goto(`${BASE}${r}`);
    await waitReady(page);
    await page.waitForTimeout(250);
    const o = await overflowX(page);
    const hh = await page.evaluate(() =>
      Math.round(document.querySelector(".top").getBoundingClientRect().height),
    );
    if (o.over) {
      bad.push(`${r} ${o.scrollWidth}>${o.clientWidth} ${o.wide.join(";")}`);
      await shot(page, `err-ancho-${w}-${r.replace(/\W+/g, "_")}`, {
        clip: { x: 0, y: 0, width: w, height: 600 },
      });
    }
    if (w === 768 && r === "/")
      await shot(page, "ancho-768-inicio", {
        clip: { x: 0, y: 0, width: 768, height: 800 },
      });
    if (hh > 200) bad.push(`${r}: cabecera de ${hh}px de alto a ${w}px`);
  }
  record(
    A,
    `anchos-${w}px-sin-desborde-en-8-rutas`,
    bad.length === 0,
    bad.length ? JSON.stringify(bad) : "sin desborde horizontal en 8 rutas",
  );
  await ctx.close();
}
// Teléfono apaisado: cabecera sticky + buscador + barra inferior dejan poco espacio útil
{
  const ctx = await browser.newContext({
    viewport: { width: 844, height: 390 },
    isMobile: true,
    hasTouch: true,
  });
  const page = await ctx.newPage();
  await page.goto(`${BASE}/maquillaje`);
  await waitReady(page);
  await step(A, "movil-apaisado-844x390-espacio-util-de-lectura", async () => {
    const r = await page.evaluate(() => ({
      w: innerWidth,
      top: Math.round(
        document.querySelector(".top").getBoundingClientRect().height,
      ),
      search: Math.round(
        document.querySelector(".mobile-search")?.getBoundingClientRect()
          .height || 0,
      ),
      bottom: Math.round(
        document.querySelector(".mobile-bottom-nav")?.getBoundingClientRect()
          .height || 0,
      ),
      disp: getComputedStyle(document.querySelector(".mobile-bottom-nav"))
        .display,
    }));
    const util = 390 - r.top - r.search - (r.disp === "none" ? 0 : r.bottom);
    await shot(page, "movil-apaisado-maquillaje");
    return {
      ok: util >= 200,
      ev: `${JSON.stringify(r)} -> alto útil de lectura ≈ ${util}px de 390px (cabecera ${r.top} + buscador ${r.search} + barra inferior ${r.bottom} fijas)`,
    };
  });
  await ctx.close();
}
// Navegación en ráfaga: doble clic en enlaces y en «Añadir»
{
  const ctx = await newCtx(browser, VIEWPORTS[0]);
  const page = await ctx.newPage();
  const log = watch(page);
  await page.goto(`${BASE}/maquillaje`);
  await waitReady(page);
  await step(A, "doble-clic-en-anadir-suma-2-no-mas", async () => {
    const card = page
      .locator("li.card")
      .filter({ has: page.locator("button.card-select:not([disabled])") })
      .first();
    await card.locator("button.card-select").dblclick();
    const c = await cartOf(page);
    const q = Object.values(c).flat()[0]?.qty;
    return { ok: q === 2, ev: `cantidad tras doble clic=${q}` };
  });
  await step(
    A,
    "doble-clic-en-enlace-de-ficha-no-duplica-historial",
    async () => {
      await page.goto(`${BASE}/maquillaje`);
      await waitReady(page);
      const h0 = await page.evaluate(() => history.length);
      await page.locator("li.card a").first().dblclick();
      await page.waitForTimeout(500);
      const h1 = await page.evaluate(() => history.length);
      return {
        ok: h1 - h0 <= 1 && logCount(log) === 0,
        ev: `entradas de historial añadidas=${h1 - h0}; ruta=${new URL(page.url()).pathname.slice(0, 40)}`,
      };
    },
  );
  await ctx.close();
}
// Temas de color: persistencia y valor inválido en localStorage
{
  const ctx = await newCtx(browser, VIEWPORTS[0]);
  const page = await ctx.newPage();
  const log = watch(page);
  await page.addInitScript(() => { if (!sessionStorage.getItem("sembrado")) { sessionStorage.setItem("sembrado", "1"); localStorage.setItem("macgen-accent", "<script>alert(1)</script>"); } });
  await step(A, "tema-guardado-invalido-vuelve-a-violeta", async () => {
    await page.goto(`${BASE}/`);
    await waitReady(page);
    const a = await page.evaluate(
      () => document.documentElement.dataset.accent,
    );
    await page.getByRole("button", { name: "Esmeralda" }).click();
    await page.reload();
    await waitReady(page);
    const b = await page.evaluate(() => [
      document.documentElement.dataset.accent,
      document.querySelector("[aria-pressed=true]")?.getAttribute("aria-label"),
    ]);
    return {
      ok: a === "violeta" && b[0] === "esmeralda" && b[1] === "Esmeralda",
      ev: `inválido->${a}; tras elegir y recargar=${JSON.stringify(b)}`,
    };
  });
  await ctx.close();
}
await browser.close();
