// Área 2: entradas hostiles (búsquedas, slugs, rutas, parámetros, cantidades, localStorage manipulado, formulario).
import { chromium, BASE, BASE_LIVE, API, VIEWPORTS, record, newCtx, watch, logCount, logText, overflowX, shot, cartOf, waitReady } from "./lib.mjs";

const browser = await chromium.launch();
await fetch(`${API}/__mode/ok`);
const A = "hostiles";
async function step(area, id, fn) {
  try { const r = await fn(); return record(area, id, r?.ok ?? true, r?.ev ?? ""); }
  catch (e) { return record(area, id, false, "EXCEPCION " + String(e.message).split("\n")[0]); }
}
const blank = (page) => page.evaluate(() => (document.getElementById("root")?.innerText || "").trim().length < 5);

const PAYLOADS = {
  emoji: "💄🔥😀",
  largo10000: "a".repeat(10000),
  largo10000conEspacios: "palabra ".repeat(1250),
  comillas: `"'\`'"`,
  script: "<script>window.__xss=1</script>",
  img: "<img src=x onerror=window.__xss=1>",
  drop: "'; DROP TABLE products;--",
  espacios: "     ",
  mayusc: "NIKE",
  acentos: "proteina",
  acentosConTilde: "Proteína",
  unicodeRaro: "‮\u0000￾",
  percentRoto: "%E0%A4%A",
};

for (const vp of VIEWPORTS) {
  // --- Buscador de la cabecera (GET nativo) y página /buscar ---
  for (const [name, q] of Object.entries(PAYLOADS)) {
    const id = `buscar-${name}-${vp.tag}`;
    const ctx = await newCtx(browser, vp); const page = await ctx.newPage(); const log = watch(page);
    await step(A, id, async () => {
      const url = `${BASE}/buscar?q=${encodeURIComponent(q)}`;
      const resp = await page.goto(url);
      await page.waitForTimeout(600);
      const xss = await page.evaluate(() => window.__xss);
      const o = await overflowX(page);
      const isBlank = await blank(page);
      const msg = (await page.locator("main .muted").first().innerText().catch(() => "")).slice(0, 80);
      const bad = xss || isBlank || o.over || logCount(log) > 0 || (resp && resp.status() >= 400);
      if (bad) await shot(page, `err-buscar-${name}-${vp.tag}`);
      return { ok: !bad, ev: `status=${resp?.status()} xss=${xss} blank=${isBlank} overflow=${o.over}(${o.scrollWidth}>${o.clientWidth}) log=${logCount(log)} «${msg}»` };
    });
    await ctx.close();
  }
  // Formulario de cabecera: enviar con el teclado, texto con espacios
  {
    const ctx = await newCtx(browser, vp); const page = await ctx.newPage(); const log = watch(page);
    await page.goto(`${BASE}/`); await waitReady(page);
    await step(A, `buscar-formulario-cabecera-${vp.tag}`, async () => {
      const input = page.locator("#site-search");
      const vis = await input.isVisible();
      if (!vis) return { ok: false, ev: "el buscador de cabecera no es visible a este ancho" };
      await input.fill("  NIKE  ");
      await input.press("Enter");
      await page.waitForURL(/buscar/);
      await waitReady(page);
      const n = await page.locator("main li.card").count();
      return { ok: n > 0 && logCount(log) === 0, ev: `url=${page.url()} tarjetas=${n}` };
    });
    await step(A, `buscar-enviar-vacio-${vp.tag}`, async () => {
      await page.goto(`${BASE}/`); await waitReady(page);
      await page.locator("#site-search").press("Enter");
      await page.waitForTimeout(300);
      return { ok: new URL(page.url()).pathname === "/", ev: `url=${page.url()} (required impide enviar)` };
    });
    await step(A, `buscar-sensible-a-acentos-${vp.tag}`, async () => {
      const r = {};
      for (const q of ["proteína", "proteina", "PROTEÍNA", "Proteina"]) {
        await page.goto(`${BASE}/buscar?q=${encodeURIComponent(q)}`); await waitReady(page);
        r[q] = await page.locator("main li.card").count();
      }
      const ok = r["proteína"] === r["proteina"] && r["proteína"] === r["PROTEÍNA"] && r.proteina === r.Proteina;
      if (!ok) await shot(page, `err-acentos-${vp.tag}`);
      return { ok, ev: JSON.stringify(r) };
    });
    await ctx.close();
  }

  // --- Filtro del área: escritura rápida y payloads ---
  for (const [name, q] of Object.entries(PAYLOADS)) {
    const ctx = await newCtx(browser, vp); const page = await ctx.newPage(); const log = watch(page);
    await page.goto(`${BASE}/maquillaje`); await waitReady(page);
    await step(A, `filtro-area-${name}-${vp.tag}`, async () => {
      const input = page.locator(".filters input[type=search]");
      await input.fill(q);
      await page.waitForTimeout(500);
      const xss = await page.evaluate(() => window.__xss);
      const o = await overflowX(page);
      const isBlank = await blank(page);
      const urlLen = page.url().length;
      const bad = xss || isBlank || o.over || logCount(log) > 0;
      if (bad) await shot(page, `err-filtro-${name}-${vp.tag}`);
      return { ok: !bad, ev: `xss=${xss} blank=${isBlank} overflow=${o.over}(${o.scrollWidth}>${o.clientWidth}) urlLen=${urlLen} log=${logText(log).slice(0, 200)}` };
    });
    await ctx.close();
  }
  {
    const ctx = await newCtx(browser, vp); const page = await ctx.newPage(); const log = watch(page);
    await page.goto(`${BASE}/suplementos`); await waitReady(page);
    await step(A, `filtro-escritura-rapida-300-teclas-${vp.tag}`, async () => {
      const input = page.locator(".filters input[type=search]");
      await input.click();
      const t0 = Date.now();
      await page.keyboard.type("proteina whey chocolate vainilla ".repeat(9), { delay: 0 });
      const ms = Date.now() - t0;
      const entries = await page.evaluate(() => history.length);
      return { ok: logCount(log) === 0 && entries <= 3, ev: `${ms} ms; history.length=${entries}; log=${logText(log).slice(0, 200)}` };
    });
    await ctx.close();
  }

  // --- Slugs y rutas ---
  const real = await (await fetch(`${BASE}/catalog.json`)).json();
  const slug = real.items.find((p) => p.variants.some((v) => v.availability !== "agotado")).slug;
  const slugCases = {
    inexistente: "no-existe-zzzzzz",
    mayusculas: slug.toUpperCase(),
    espacioFinal: slug + "%20",
    percentTilde: slug.replace(/^./, (c) => "%" + c.charCodeAt(0).toString(16)),
    traversal: "..%2F..%2Fetc%2Fpasswd",
    emoji: "%F0%9F%92%84",
    largo10000: "a".repeat(10000),
    scriptEnSlug: "%3Cscript%3Ewindow.__xss%3D1%3C%2Fscript%3E",
    conBarraFinal: slug + "/",
    segmentoExtra: slug + "/extra",
    vacio: "",
    percentRoto: "%E0%A4%A",
  };
  for (const [name, s] of Object.entries(slugCases)) {
    const ctx = await newCtx(browser, vp); const page = await ctx.newPage(); const log = watch(page, /\/p\/|favicon/);
    await step(A, `slug-${name}-${vp.tag}`, async () => {
      const resp = await page.goto(`${BASE}/p/${s}`);
      await page.waitForTimeout(800);
      const xss = await page.evaluate(() => window.__xss);
      const text = (await page.locator("main").innerText().catch(() => "")).slice(0, 90).replace(/\n/g, " ");
      const o = await overflowX(page);
      const isBlank = await blank(page);
      const title = await page.title();
      // Esperado: producto si el slug (normalizado) existe; en otro caso, mensaje claro y enlace al inicio. Nunca pantalla en blanco, XSS, excepción ni desborde.
      const bad = xss || isBlank || o.over || logCount(log) > 0;
      if (bad) await shot(page, `err-slug-${name}-${vp.tag}`);
      return { ok: !bad, ev: `status=${resp?.status()} title=«${title.slice(0, 50)}» texto=«${text}» overflow=${o.over} log=${logText(log).slice(0, 160)}` };
    });
    await ctx.close();
  }
  const routeCases = ["/foo", "/maquillaje/extra", "/MAQUILLAJE", "/Maquillaje/", "/cotizacion/xyz", "/cotizacion", "/cotizacion/maquillaje/x", "/carrito/x", "//", "/mi-espacio/x", "/norexos/x", "/buscar/x", "/p", "/index.html", "/catalog.json/x", "/%E0%A4%A", "/products/no-existe.webp"];
  for (const r of routeCases) {
    const ctx = await newCtx(browser, vp); const page = await ctx.newPage(); const log = watch(page, /404|favicon|products\//);
    await step(A, `ruta-${r}-${vp.tag}`, async () => {
      const resp = await page.goto(`${BASE}${r}`);
      await page.waitForTimeout(700);
      const text = (await page.locator("body").innerText()).slice(0, 70).replace(/\n/g, " ");
      const isBlank = await blank(page);
      const o = await overflowX(page);
      const bad = isBlank || o.over || log.pageerror.length > 0;
      if (bad) await shot(page, `err-ruta-${r.replace(/\W+/g, "_")}-${vp.tag}`);
      return { ok: !bad, ev: `status=${resp?.status()} texto=«${text}» pageerror=${log.pageerror.length}` };
    });
    await ctx.close();
  }
  const paramCases = ["/maquillaje?cat=NoExiste", "/maquillaje?cat=", "/maquillaje?cat[]=a&cat[]=b", "/maquillaje?q=%E0%A4%A", "/maquillaje?q=" + encodeURIComponent("x".repeat(10000)), "/suplementos?q=proteina&cat=Suplementos&visible=999999", "/fajas-tenis?cat=Tenis&cat=Fajas", "/?q=<script>", "/carrito?x=1", "/maquillaje#%E0%A4%A", "/maquillaje#<img src=x onerror=window.__xss=1>", "/maquillaje#h-noexiste", `/p/${slug}?variant=zzz`, "/cotizacion/maquillaje?x=1#quote-detail", "/maquillaje?q=%00%01"];
  for (const r of paramCases) {
    const ctx = await newCtx(browser, vp); const page = await ctx.newPage(); const log = watch(page);
    await step(A, `url-${r.slice(0, 60)}-${vp.tag}`, async () => {
      await page.goto(`${BASE}${r}`); await waitReady(page);
      await page.waitForTimeout(400);
      const xss = await page.evaluate(() => window.__xss);
      const n = await page.locator("main li.card").count();
      const o = await overflowX(page);
      const isBlank = await blank(page);
      const bad = xss || isBlank || o.over || logCount(log) > 0;
      if (bad) await shot(page, `err-url-${r.replace(/\W+/g, "_").slice(0, 40)}-${vp.tag}`);
      return { ok: !bad, ev: `tarjetas=${n} overflow=${o.over} log=${logText(log).slice(0, 160)}` };
    });
    await ctx.close();
  }
}

// --- Cantidades (solo 1440; el input es el mismo) ---
{
  const ctx = await newCtx(browser, VIEWPORTS[0]); const page = await ctx.newPage(); const log = watch(page);
  const real = await (await fetch(`${BASE}/catalog.json`)).json();
  const p = real.items.find((x) => x.area === "suplementos" && x.variants.some((v) => v.availability === "disponible"));
  await page.goto(`${BASE}/p/${p.slug}`); await waitReady(page);
  await page.getByRole("button", { name: /Añadir a plataforma/ }).click();
  await page.goto(`${BASE}/carrito`); await waitReady(page);
  const input = page.locator("section[data-area=suplementos] input[type=number]").first();
  const qtyNow = async () => (await cartOf(page))?.suplementos?.[0]?.qty ?? "sin línea";
  await step("cantidades", "teclado-borrar-campo-para-escribir-otra-cantidad-no-elimina-la-linea", async () => {
    await input.click(); await page.keyboard.press("Control+a"); await page.keyboard.press("Backspace");
    const q = await qtyNow();
    const gone = q === "sin línea";
    if (gone) await shot(page, "err-borrar-campo-cantidad");
    return { ok: !gone, ev: `tras vaciar el campo con Backspace, cantidad guardada = ${q}` };
  });
  // reponer
  await page.goto(`${BASE}/p/${p.slug}`); await waitReady(page); await page.getByRole("button", { name: /Añadir a plataforma/ }).click();
  await page.goto(`${BASE}/carrito`); await waitReady(page);
  for (const [name, val] of [["1e2", "1e2"], ["enorme", "99999999999999999999"], ["cero", "0"], ["decimal0.5", "0.5"], ["negativo", "-1"], ["texto", "abc"]]) {
    await step("cantidades", `input-${name}`, async () => {
      if ((await qtyNow()) === "sin línea") { await page.goto(`${BASE}/p/${p.slug}`); await waitReady(page); await page.getByRole("button", { name: /Añadir a plataforma/ }).click(); await page.goto(`${BASE}/carrito`); await waitReady(page); }
      await input.fill(val).catch(() => {});
      const q = await qtyNow();
      const total = await page.locator(".price", { hasText: "Total" }).first().innerText().catch(() => "(sin total: línea eliminada)");
      const valid = q === "sin línea" || (Number.isInteger(q) && q >= 1 && q <= 99);
      return { ok: valid, ev: `valor «${val}» -> guardado ${q}; ${total}` };
    });
  }
  await step("cantidades", "boton-menos-no-existe-solo-input-y-vaciar", async () => {
    const names = await page.getByRole("button").allInnerTexts();
    return { ok: true, ev: "botones en carrito: " + names.join(", ") };
  });
  await ctx.close();
}

// --- localStorage manipulado ---
const tamper = {
  jsonRoto: "{not json",
  vacioString: "",
  nulo: "null",
  arrayEnVezDeObjeto: "[]",
  qtyEnorme: JSON.stringify({ maquillaje: [{ variantId: "v", productId: "p", slug: "s-aaaaaa", name: "X", label: "u", price: 10, qty: 1e15 }], suplementos: [], "fajas-tenis": [] }),
  qtyDecimal: JSON.stringify({ maquillaje: [{ variantId: "v", productId: "p", slug: "s-aaaaaa", name: "X", label: "u", price: 10, qty: 2.5 }], suplementos: [], "fajas-tenis": [] }),
  qtyTexto: JSON.stringify({ maquillaje: [{ variantId: "v", productId: "p", slug: "s-aaaaaa", name: "X", label: "u", price: 10, qty: "5" }], suplementos: [], "fajas-tenis": [] }),
  sinCampos: JSON.stringify({ maquillaje: [{ price: 10, qty: 1 }], suplementos: [], "fajas-tenis": [] }),
  precioNegativo: JSON.stringify({ maquillaje: [{ variantId: "v", productId: "p", slug: "s-aaaaaa", name: "X", label: "u", price: -500, qty: 3 }], suplementos: [], "fajas-tenis": [] }),
  nombreHtml: JSON.stringify({ maquillaje: [{ variantId: "v", productId: "p", slug: "s-aaaaaa", name: "<img src=x onerror=window.__xss=1>", label: "<b>u</b>", price: 10, qty: 1 }], suplementos: [], "fajas-tenis": [] }),
  areaFaltante: JSON.stringify({ maquillaje: [{ variantId: "v", productId: "p", slug: "s", name: "X", label: "u", price: 10, qty: 1 }] }),
  lineaNula: JSON.stringify({ maquillaje: [null, 5, "x"], suplementos: [], "fajas-tenis": [] }),
};
for (const [name, val] of Object.entries(tamper)) {
  for (const vp of VIEWPORTS) {
    const ctx = await newCtx(browser, vp); const page = await ctx.newPage(); const log = watch(page);
    await page.addInitScript(([k, v]) => { try { localStorage.setItem(k, v); } catch {} }, ["tienda.carts.v1", val]);
    await step("localstorage", `${name}-${vp.tag}`, async () => {
      const res = [];
      for (const path of ["/carrito", "/cotizacion/maquillaje", "/mi-espacio", "/"]) {
        await page.goto(`${BASE}${path}`); await page.waitForTimeout(700);
        const isBlank = await blank(page);
        const o = await overflowX(page);
        res.push(`${path}:${isBlank ? "BLANCO" : "ok"}${o.over ? "+DESBORDE" : ""}`);
      }
      const xss = await page.evaluate(() => window.__xss);
      const total = await page.evaluate(() => document.querySelector(".header-cart")?.innerText);
      await page.goto(`${BASE}/carrito`); await page.waitForTimeout(500);
      const shown = (await page.locator(".price", { hasText: "Total" }).allInnerTexts()).join(" | ");
      const bad = res.some((x) => /BLANCO|DESBORDE/.test(x)) || xss || log.pageerror.length > 0 || /NaN|Infinity|-\s?RD|e\+/.test(shown);
      if (bad) await shot(page, `err-ls-${name}-${vp.tag}`);
      return { ok: !bad, ev: `${res.join(" ")} xss=${xss} totales=«${shown}» header=${total} pageerror=${log.pageerror.slice(0, 1)}` };
    });
    await ctx.close();
  }
}

// --- Formulario de cotización hostil y armado del enlace de WhatsApp (build instrumentado: números 555 de prueba) ---
{
  const ctx = await newCtx(browser, VIEWPORTS[0]);
  await ctx.route("**/wa.me/**", (r) => r.abort());
  const page = await ctx.newPage(); const log = watch(page, /wa\.me|ERR_FAILED/);
  await page.addInitScript(() => { window.__opened = []; window.open = (u, t, f) => { window.__opened.push(String(u)); return null; }; });
  await page.goto(`${BASE_LIVE}/p/qa-multi-maquillaje-aaaaaa`); await waitReady(page);
  await page.getByLabel(/Rojo/).check(); await page.locator("button.buy").click();
  await page.goto(`${BASE_LIVE}/cotizacion/maquillaje`); await waitReady(page);
  const name = page.getByLabel("Nombre"), phone = page.getByLabel("Teléfono"), note = page.getByLabel(/Nota/);
  const send = async () => { await page.evaluate(() => { window.__opened.length = 0; }); await page.getByRole("button", { name: /WhatsApp/ }).click(); await page.waitForTimeout(250); return page.evaluate(() => window.__opened.slice()); };
  await step("whatsapp", "enlace-normal-se-arma-con-numero-del-area-y-resumen", async () => {
    await name.fill("María Pérez & Hijos"); await phone.fill("+1 (809) 555-0100"); await note.fill("Línea 1\nLínea 2 ñ é 💄");
    const opened = await send();
    const u = opened[0] || "";
    const text = u ? decodeURIComponent(u.split("text=")[1] ?? "") : "";
    const okUrl = /^https:\/\/wa\.me\/18095550111\?text=/.test(u) && /María Pérez & Hijos/.test(text) && /RD\$ 123,456\.78/.test(text) && /Cotización \/ Proforma/.test(text);
    return { ok: okUrl, ev: `abre=${opened.length} url=${u.slice(0, 90)}… texto=${text.replace(/\n/g, " ⏎ ").slice(0, 260)}` };
  });
  await step("whatsapp", "nombre-de-10000-caracteres-no-produce-url-gigante", async () => {
    await page.goto(`${BASE_LIVE}/cotizacion/maquillaje`); await waitReady(page);
    await name.fill("N".repeat(10000)); await phone.fill("8095550100");
    const opened = await send();
    const len = (opened[0] || "").length;
    if (len > 2000) await shot(page, "err-whatsapp-url-larga");
    return { ok: len > 0 && len <= 2000, ev: `longitud de la URL de WhatsApp = ${len} (el código limita a 1800 solo la lista de productos)` };
  });
  await step("whatsapp", "telefono-con-letras-o-corto-se-rechaza", async () => {
    await page.goto(`${BASE_LIVE}/cotizacion/maquillaje`); await waitReady(page);
    const res = {};
    for (const [k, v] of [["letras", "abcdefgh"], ["corto", "12345"], ["largo16", "1234567890123456"], ["mixto", "809-555-0100 ext 5"], ["espaciosMuchos", "8 0 9 5 5 5 0 1 0 0"]]) {
      await name.fill("Ana"); await phone.fill(v);
      const opened = await send();
      res[k] = opened.length ? "abre" : "rechaza";
    }
    return { ok: res.letras === "rechaza" && res.corto === "rechaza" && res.largo16 === "rechaza" && res.mixto === "rechaza", ev: JSON.stringify(res) };
  });
  await step("whatsapp", "nota-hostil-script-y-limite-500", async () => {
    await page.goto(`${BASE_LIVE}/cotizacion/maquillaje`); await waitReady(page);
    await name.fill("<script>window.__xss=1</script>"); await phone.fill("8095550100"); await note.fill("x".repeat(900));
    const len = (await note.inputValue()).length;
    const opened = await send();
    const xss = await page.evaluate(() => window.__xss);
    return { ok: len === 500 && !xss && opened.length === 1, ev: `nota=${len} caracteres; xss=${xss}; aperturas=${opened.length}` };
  });
  await step("whatsapp", "doble-clic-rapido-no-abre-dos-ventanas", async () => {
    await page.goto(`${BASE_LIVE}/cotizacion/maquillaje`); await waitReady(page);
    await name.fill("Ana"); await phone.fill("8095550100");
    await page.evaluate(() => { window.__opened.length = 0; });
    await page.getByRole("button", { name: /WhatsApp/ }).dblclick(); await page.waitForTimeout(400);
    const n = await page.evaluate(() => window.__opened.length);
    return { ok: n <= 1, ev: `ventanas abiertas con doble clic = ${n}` };
  });
  await step("whatsapp", "enlace-por-area-usa-su-propio-numero", async () => {
    const exp = { suplementos: "18095550112", "fajas-tenis": "18095550113" };
    const got = {};
    for (const [area, slugx] of [["suplementos", "qa-multi-suplementos-bbbbbb"], ["fajas-tenis", "qa-multi-tenis-cccccc"]]) {
      await page.goto(`${BASE_LIVE}/p/${slugx}`); await waitReady(page);
      await page.locator("input[name=variant]").first().check(); await page.locator("button.buy").click();
      await page.goto(`${BASE_LIVE}/cotizacion/${area}`); await waitReady(page);
      await name.fill("Ana"); await phone.fill("8095550100");
      const o = await send(); got[area] = (o[0] || "").match(/wa\.me\/(\d+)/)?.[1];
    }
    return { ok: got.suplementos === exp.suplementos && got["fajas-tenis"] === exp["fajas-tenis"], ev: JSON.stringify(got) };
  });
  await step("whatsapp", "consola-limpia", async () => ({ ok: logCount(log) === 0, ev: logText(log).slice(0, 300) }));
  await ctx.close();
}
await browser.close();
