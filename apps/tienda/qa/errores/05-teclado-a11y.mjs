// Área 5: teclado y accesibilidad práctica (sin axe-core: no está instalado; se calculan nombres, roles, foco y contraste).
import { chromium, BASE, BASE_LIVE, API, VIEWPORTS, record, newCtx, watch, logCount, logText, overflowX, shot, waitReady, cartOf } from "./lib.mjs";

const browser = await chromium.launch();
const A = "a11y";
await fetch(`${API}/__mode/ok`);
async function step(area, id, fn) {
  try { const r = await fn(); return record(area, id, r?.ok ?? true, r?.ev ?? ""); }
  catch (e) { return record(area, id, false, "EXCEPCION " + String(e.message).split("\n")[0]); }
}
const real = await (await fetch(`${BASE}/catalog.json`)).json();
const prod = real.items.find((p) => p.area === "maquillaje" && p.imageUrl && p.variants.some((v) => v.availability === "disponible" || v.availability === "pocas"));
const seedCart = (page) => page.addInitScript((p) => {
  if (!localStorage.getItem("tienda.carts.v1")) localStorage.setItem("tienda.carts.v1", JSON.stringify({ maquillaje: [{ variantId: p.v, productId: p.id, slug: p.slug, name: p.name, label: "Único", price: p.price, qty: 2 }], suplementos: [], "fajas-tenis": [] }));
}, { v: prod.variants[0].id, id: prod.id, slug: prod.slug, name: prod.name, price: prod.variants[0].price });

const PAGES = [["inicio", "/"], ["maquillaje", "/maquillaje"], ["ficha", `/p/${prod.slug}`], ["carrito", "/carrito"], ["cotizacion", "/cotizacion/maquillaje"], ["mi-espacio", "/mi-espacio"], ["buscar", "/buscar?q=nike"], ["norexos", "/norexos"], ["no-encontrada", "/xyz"]];

// Nombre accesible aproximado + comprobaciones estáticas por página
const audit = () => {
  const vis = (e) => { const r = e.getBoundingClientRect(); const s = getComputedStyle(e); return r.width > 0 && r.height > 0 && s.visibility !== "hidden" && s.display !== "none"; };
  const nameOf = (e) => {
    const lb = e.getAttribute("aria-labelledby"); if (lb) return lb.split(/\s+/).map((i) => document.getElementById(i)?.textContent ?? "").join(" ").trim();
    const al = e.getAttribute("aria-label"); if (al?.trim()) return al.trim();
    if (e.labels?.length) return [...e.labels].map((l) => l.textContent).join(" ").trim();
    if (e.tagName === "IMG") return e.getAttribute("alt") ?? "";
    const t = [...e.childNodes].map(function walk(n) { return n.nodeType === 3 ? n.textContent : n.nodeType === 1 && n.getAttribute("aria-hidden") !== "true" ? [...n.childNodes].map(walk).join("") : ""; }).join("").trim();
    return t || e.getAttribute("title") || "";
  };
  const out = { sinNombre: [], imgSinAlt: [], h1: document.querySelectorAll("h1").length, saltosDeNivel: [], landmarksRepetidos: [], pequenos: [], idsDuplicados: [], rolesStatusVisibles: 0, inputsSinEtiqueta: [] };
  document.querySelectorAll("a[href],button,[role=button],input:not([type=hidden]),select,textarea,[role=link]").forEach((e) => {
    if (!vis(e) && !e.classList.contains("sr-only")) return;
    const n = nameOf(e);
    if (!n.trim()) out.sinNombre.push(`${e.tagName.toLowerCase()}${e.id ? "#" + e.id : ""}.${String(e.className).slice(0, 25)}`);
    const r = e.getBoundingClientRect();
    if (!e.closest(".sr-only") && !e.classList.contains("skip") && (r.width < 24 || r.height < 24) && !(e.tagName === "A" && e.closest("p,li") && e.parentElement && !e.className)) out.pequenos.push(`${e.tagName.toLowerCase()}.${String(e.className).slice(0, 20)} ${Math.round(r.width)}x${Math.round(r.height)} «${nameOf(e).slice(0, 20)}»`);
  });
  document.querySelectorAll("img").forEach((i) => { if (!i.hasAttribute("alt")) out.imgSinAlt.push(i.src.slice(-40)); });
  let prev = 0; document.querySelectorAll("h1,h2,h3,h4,h5,h6").forEach((h) => { const l = +h.tagName[1]; if (prev && l > prev + 1) out.saltosDeNivel.push(`h${prev}->h${l} «${h.textContent.slice(0, 25)}»`); prev = l; });
  const names = {}; document.querySelectorAll("nav,section[aria-label],aside[aria-label],[role=region]").forEach((e) => { if (!vis(e)) return; const k = e.tagName.toLowerCase() + "|" + (e.getAttribute("aria-label") ?? ""); names[k] = (names[k] || 0) + 1; });
  Object.entries(names).forEach(([k, c]) => c > 1 && out.landmarksRepetidos.push(`${k}×${c}`));
  const seen = {}; document.querySelectorAll("[id]").forEach((e) => { seen[e.id] = (seen[e.id] || 0) + 1; }); Object.entries(seen).forEach(([k, c]) => c > 1 && out.idsDuplicados.push(`${k}×${c}`));
  out.landmarks = { main: document.querySelectorAll("main").length, header: document.querySelectorAll("header").length, footer: document.querySelectorAll("footer").length, nav: document.querySelectorAll("nav").length };
  out.lang = document.documentElement.lang; out.title = document.title;
  return out;
};

for (const vp of VIEWPORTS) {
  for (const [name, path] of PAGES) {
    const ctx = await newCtx(browser, vp); const page = await ctx.newPage(); const log = watch(page, /\/xyz/);
    await seedCart(page);
    await page.goto(`${BASE}${path}`); await waitReady(page); await page.waitForTimeout(500);
    await step(A, `estructura-${name}-${vp.tag}`, async () => {
      const r = await page.evaluate(audit);
      const o = await overflowX(page);
      const bad = r.sinNombre.length || r.imgSinAlt.length || r.h1 !== 1 || r.idsDuplicados.length || r.landmarks.main !== 1 || o.over || !r.lang;
      if (bad) await shot(page, `err-a11y-${name}-${vp.tag}`, { clip: { x: 0, y: 0, width: vp.w, height: Math.min(vp.h, 700) } });
      return { ok: !bad, ev: `h1=${r.h1} sinNombre=${JSON.stringify(r.sinNombre.slice(0, 5))} imgSinAlt=${r.imgSinAlt.length} saltosNivel=${JSON.stringify(r.saltosDeNivel.slice(0, 3))} landmarksRepetidos=${JSON.stringify(r.landmarksRepetidos)} <24px=${JSON.stringify(r.pequenos.slice(0, 4))} idsDup=${JSON.stringify(r.idsDuplicados)} overflow=${o.over} lang=${r.lang} título=«${r.title}»` };
    });
    await ctx.close();
  }
}

// Recorrido solo con teclado: orden de tabulación, foco visible, foco oculto bajo cabecera fija
const focusInfo = () => {
  const e = document.activeElement; if (!e || e === document.body) return null;
  const s = getComputedStyle(e); const r = e.getBoundingClientRect();
  const hasOutline = s.outlineStyle !== "none" && parseFloat(s.outlineWidth) >= 2 && s.outlineColor !== "rgba(0, 0, 0, 0)";
  const hasShadow = s.boxShadow && s.boxShadow !== "none";
  const covers = e.classList.contains("skip") ? false : [...document.querySelectorAll(".top,.mobile-search,.mobile-bottom-nav")].filter((f) => getComputedStyle(f).display !== "none" && ["fixed", "sticky"].includes(getComputedStyle(f).position)).some((f) => { const b = f.getBoundingClientRect(); return r.top < b.bottom - 1 && r.bottom > b.top + 1 && r.left < b.right && r.right > b.left && !f.contains(e); });
  return { tag: e.tagName.toLowerCase(), id: e.id, cls: String(e.className).slice(0, 25), txt: (e.getAttribute("aria-label") || e.textContent || e.value || "").trim().slice(0, 28), visibleRing: hasOutline || !!hasShadow, offscreen: r.bottom < 0 || r.top > innerHeight, covered: covers && r.top >= 0 && r.bottom <= innerHeight, w: Math.round(r.width), h: Math.round(r.height) };
};
for (const vp of VIEWPORTS) {
  for (const [name, path] of PAGES.filter(([n]) => n !== "no-encontrada")) {
    const ctx = await newCtx(browser, vp); const page = await ctx.newPage(); const log = watch(page);
    await seedCart(page);
    await page.goto(`${BASE}${path}`); await waitReady(page); await page.waitForTimeout(500);
    await step(A, `teclado-recorrido-${name}-${vp.tag}`, async () => {
      const seq = []; const startUrl = page.url();
      for (let i = 0; i < 60; i++) {
        await page.keyboard.press("Tab");
        const f = await page.evaluate(focusInfo);
        if (!f) { seq.push(null); break; }
        seq.push(f);
        if (f.covered && !seq.shotDone) { seq.shotDone = true; await shot(page, `err-foco-tapado-${name}-${vp.tag}`, { clip: { x: 0, y: 0, width: vp.w, height: vp.h } }); }
        if (i > 3 && seq[0] && f.tag === seq[0].tag && f.txt === seq[0].txt && f.id === seq[0].id) break;
      }
      const real = seq.filter(Boolean);
      const sinAnillo = real.filter((f) => !f.visibleRing).map((f) => `${f.tag}.${f.cls} «${f.txt}»`);
      const cubiertos = real.filter((f) => f.covered).map((f) => `${f.tag}.${f.cls} «${f.txt}»`);
      const skip = real[0]?.cls === "skip";
      const pequenos = real.filter((f) => (f.w < 24 || f.h < 24) && f.tag !== "a").map((f) => `${f.tag} ${f.w}x${f.h} «${f.txt}»`);
      const bad = !skip || sinAnillo.length || cubiertos.length;
      if (bad) await shot(page, `err-teclado-${name}-${vp.tag}`);
      return { ok: !bad, ev: `${real.length} paradas; primero=${real[0]?.txt}; sin anillo visible=${JSON.stringify(sinAnillo.slice(0, 4))}; tapados por cabecera/barra fija=${JSON.stringify(cubiertos.slice(0, 4))}; ruta sin cambio=${page.url() === startUrl}; orden=${real.slice(0, 14).map((f) => f.txt || f.tag).join(" > ")}` };
    });
    await ctx.close();
  }
}

// Foco por ruta: tras navegar con teclado el foco va al h1; Escape cierra el menú móvil y devuelve el foco
{
  const ctx = await newCtx(browser, VIEWPORTS[1]); const page = await ctx.newPage(); const log = watch(page);
  await page.goto(`${BASE}/`); await waitReady(page);
  await step(A, "menu-movil-abre-con-teclado-escape-cierra-y-devuelve-foco", async () => {
    const t = page.locator(".menu-toggle"); await t.focus(); await page.keyboard.press("Enter");
    const open = await t.getAttribute("aria-expanded");
    const inside = await page.evaluate(() => getComputedStyle(document.getElementById("header-panel")).display);
    await page.keyboard.press("Tab");
    const f = await page.evaluate(() => document.activeElement?.textContent?.trim().slice(0, 20));
    await page.keyboard.press("Escape");
    const closed = await t.getAttribute("aria-expanded");
    const back = await page.evaluate(() => document.activeElement?.className);
    return { ok: open === "true" && closed === "false" && /menu-toggle/.test(back), ev: `abierto=${open}, panel=${inside}, siguiente Tab=«${f}», tras Escape aria-expanded=${closed}, foco=${back}` };
  });
  await step(A, "menu-movil-cerrado-no-deja-enlaces-tabulables-ocultos", async () => {
    await page.goto(`${BASE}/`); await waitReady(page);
    const hidden = await page.evaluate(() => [...document.querySelectorAll("#header-panel a, #header-panel button")].filter((e) => getComputedStyle(e).display !== "none" && e.offsetParent !== null).length);
    return { ok: hidden === 0, ev: `controles visibles del panel cerrado = ${hidden}` };
  });
  await step(A, "navegar-con-enter-mueve-foco-al-h1-y-anuncia-pagina", async () => {
    await page.goto(`${BASE}/`); await waitReady(page);
    await page.locator(".mobile-bottom-nav a", { hasText: "Suplementos" }).focus(); await page.keyboard.press("Enter");
    await page.waitForSelector("main h1"); await page.waitForTimeout(400);
    const f = await page.evaluate(() => ({ t: document.activeElement?.tagName, txt: document.activeElement?.textContent, title: document.title }));
    return { ok: f.t === "H1", ev: JSON.stringify(f) };
  });
  await ctx.close();
}
// Radios de variante: flechas y Espacio (build con variantes sintéticas)
{
  const ctx = await newCtx(browser, VIEWPORTS[0]); const page = await ctx.newPage(); const log = watch(page);
  await page.goto(`${BASE_LIVE}/p/qa-multi-maquillaje-aaaaaa`); await waitReady(page);
  await step(A, "variantes-con-teclado-flechas-y-boton-anadir", async () => {
    await page.locator("input[name=variant]").first().focus();
    await page.keyboard.press("ArrowDown");
    const chosen = await page.evaluate(() => document.querySelector("input[name=variant]:checked")?.parentElement?.textContent);
    await page.keyboard.press("ArrowUp");
    const chosen2 = await page.evaluate(() => document.querySelector("input[name=variant]:checked")?.parentElement?.textContent);
    await page.keyboard.press("Tab");
    const onBuy = await page.evaluate(() => document.activeElement?.className);
    await page.keyboard.press("Space");
    const msg = await page.locator("main p[role=status]").innerText();
    const grp = await page.evaluate(() => ({ legend: document.querySelector("fieldset legend")?.textContent, radios: document.querySelectorAll("input[type=radio]").length }));
    return { ok: /Nude|Rojo/.test(chosen2 ?? "") && /buy/.test(onBuy) && /Añadido|Agotado/.test(msg) === true || /Añadido/.test(msg), ev: `flecha abajo=«${chosen?.slice(0, 30)}», arriba=«${chosen2?.slice(0, 30)}», Tab→${onBuy}, Space→«${msg}», ${JSON.stringify(grp)}` };
  });
  await ctx.close();
}

// Movimiento reducido
for (const vp of VIEWPORTS) {
  for (const [name, path] of [["inicio", "/"], ["carrito", "/carrito"], ["cotizacion", "/cotizacion/maquillaje"], ["error-catalogo", "/__error"]]) {
    const ctx = await newCtx(browser, vp, { reducedMotion: "reduce" }); const page = await ctx.newPage();
    await seedCart(page);
    if (name === "error-catalogo") await page.route("**/catalog.json", (r) => r.fulfill({ status: 503, body: "x" }));
    await page.goto(`${BASE}${name === "error-catalogo" ? "/" : path}`); await page.waitForTimeout(1500);
    await step(A, `movimiento-reducido-${name}-${vp.tag}`, async () => {
      const anims = await page.evaluate(() => document.getAnimations().filter((a) => a.playState === "running").map((a) => `${a.animationName ?? a.transitionProperty ?? "anim"}|${(a.effect?.target?.className || a.effect?.target?.tagName || "").toString().slice(0, 25)}|iter=${a.effect?.getComputedTiming().iterations}`));
      const smooth = await page.evaluate(() => getComputedStyle(document.documentElement).scrollBehavior);
      const infinite = anims.filter((s) => /iter=Infinity/.test(s));
      return { ok: infinite.length === 0 && smooth !== "smooth", ev: `animaciones en curso=${anims.length} infinitas=${JSON.stringify(infinite.slice(0, 4))} scroll-behavior=${smooth}` };
    });
    await ctx.close();
  }
}
// Sin reducción: ¿qué animaciones infinitas existen? (referencia)
{
  const ctx = await newCtx(browser, VIEWPORTS[0]); const page = await ctx.newPage();
  await page.goto(`${BASE}/`); await page.waitForTimeout(1500);
  await step(A, "referencia-animaciones-infinitas-sin-reduccion", async () => {
    const a = await page.evaluate(() => document.getAnimations().filter((x) => x.effect?.getComputedTiming().iterations === Infinity).map((x) => x.animationName));
    return { ok: true, ev: `infinitas con movimiento normal: ${JSON.stringify(a)}` };
  });
  await ctx.close();
}

// Alto contraste forzado (Windows) y preferencia de más contraste
for (const vp of VIEWPORTS) {
  for (const [name, path] of [["inicio", "/"], ["maquillaje", "/maquillaje"], ["carrito", "/carrito"], ["cotizacion", "/cotizacion/maquillaje"], ["mi-espacio", "/mi-espacio"], ["norexos", "/norexos"]]) {
    const ctx = await newCtx(browser, vp, { forcedColors: "active", colorScheme: "dark" }); const page = await ctx.newPage();
    await seedCart(page);
    await page.goto(`${BASE}${path}`); await waitReady(page); await page.waitForTimeout(600);
    await step(A, `alto-contraste-forzado-${name}-${vp.tag}`, async () => {
      const r = await page.evaluate(() => {
        const out = { fc: matchMedia("(forced-colors: active)").matches, sinBorde: [], textoInvisible: [] };
        document.querySelectorAll("button,a.btn,input,select,textarea,.card-select,.buy").forEach((e) => {
          const s = getComputedStyle(e); const b = e.getBoundingClientRect(); if (b.width === 0 || e.disabled) return;
          if (parseFloat(s.borderTopWidth) === 0 && s.outlineStyle === "none" && s.boxShadow === "none" && e.tagName !== "A") out.sinBorde.push(`${e.tagName.toLowerCase()}.${String(e.className).slice(0, 18)}`);
        });
        document.querySelectorAll("h1,h2,p,li,span,a,button,label").forEach((e) => { const s = getComputedStyle(e); if (e.children.length === 0 && e.textContent.trim() && e.getBoundingClientRect().width > 0 && s.color === s.backgroundColor) out.textoInvisible.push(e.className); });
        return out;
      });
      await shot(page, `forced-${name}-${vp.tag}`, { clip: { x: 0, y: 0, width: vp.w, height: Math.min(vp.h, 600) } });
      return { ok: r.fc && r.textoInvisible.length === 0, ev: `forced-colors=${r.fc}; controles sin borde=${r.sinBorde.length} ${JSON.stringify([...new Set(r.sinBorde)].slice(0, 5))}; texto invisible=${r.textoInvisible.length}` };
    });
    await ctx.close();
  }
}

// Contraste calculado (texto con fondo opaco localizable). Temas de acento: 4.
const contrastJS = () => {
  const parse = (c) => { const m = c.match(/rgba?\(([^)]+)\)/); if (!m) return null; const p = m[1].split(/[ ,\/]+/).filter(Boolean).map(Number); return { r: p[0], g: p[1], b: p[2], a: p[3] ?? 1 }; };
  const lum = ({ r, g, b }) => { const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b); };
  const blend = (fg, bg) => ({ r: fg.r * fg.a + bg.r * (1 - fg.a), g: fg.g * fg.a + bg.g * (1 - fg.a), b: fg.b * fg.a + bg.b * (1 - fg.a), a: 1 });
  const bgOf = (e) => { const stack = []; for (let n = e; n; n = n.parentElement) { const s = getComputedStyle(n); if (s.backgroundImage !== "none") return { unknown: true }; const c = parse(s.backgroundColor); if (c && c.a > 0) { stack.push(c); if (c.a === 1) break; } } let base = { r: 255, g: 255, b: 255, a: 1 }; for (const c of stack.reverse()) base = blend(c, base); return base; };
  const bad = []; let n = 0, unknown = 0;
  document.querySelectorAll("body *").forEach((e) => {
    if (e.closest(".sr-only,[aria-hidden=true]") || e.disabled || e.closest("[disabled]")) return;
    const own = [...e.childNodes].some((c) => c.nodeType === 3 && c.textContent.trim());
    if (!own) return; const r = e.getBoundingClientRect(); if (r.width === 0 || r.height === 0) return;
    const s = getComputedStyle(e); if (s.visibility === "hidden" || +s.opacity === 0) return;
    const bg = bgOf(e); if (bg.unknown) { unknown++; return; }
    let fg = parse(s.color); if (!fg) return; fg = blend({ ...fg, a: fg.a * (+s.opacity || 1) }, bg);
    const L1 = lum(fg), L2 = lum(bg); const ratio = (Math.max(L1, L2) + 0.05) / (Math.min(L1, L2) + 0.05);
    const size = parseFloat(s.fontSize), bold = parseInt(s.fontWeight) >= 700; const large = size >= 24 || (size >= 18.66 && bold);
    n++; if (ratio < (large ? 3 : 4.5)) bad.push(`${e.tagName.toLowerCase()}.${String(e.className).slice(0, 22)} «${e.textContent.trim().slice(0, 24)}» ${ratio.toFixed(2)} (${Math.round(size)}px)`);
  });
  return { n, unknown, bad: [...new Set(bad)] };
};
for (const accent of ["violeta", "esmeralda", "cobalto", "ambar"]) {
  for (const vp of VIEWPORTS) {
    const ctx = await newCtx(browser, vp); const page = await ctx.newPage();
    await page.addInitScript((a) => localStorage.setItem("macgen-accent", a), accent);
    await seedCart(page);
    for (const [name, path] of [["inicio", "/"], ["maquillaje", "/maquillaje"], ["ficha", `/p/${prod.slug}`], ["carrito", "/carrito"], ["cotizacion", "/cotizacion/maquillaje"], ["mi-espacio", "/mi-espacio"], ["norexos", "/norexos"]]) {
      await step(A, `contraste-${accent}-${name}-${vp.tag}`, async () => {
        await page.goto(`${BASE}${path}`); await waitReady(page); await page.waitForTimeout(400);
        const r = await page.evaluate(contrastJS);
        if (r.bad.length) await shot(page, `err-contraste-${accent}-${name}-${vp.tag}`, { clip: { x: 0, y: 0, width: vp.w, height: Math.min(vp.h, 700) } });
        return { ok: r.bad.length === 0, ev: `medidos=${r.n} (fondo con imagen/degradado no medible=${r.unknown}); bajo umbral=${r.bad.length}: ${JSON.stringify(r.bad.slice(0, 6))}` };
      });
    }
    await ctx.close();
  }
}
// Reflow a 320 px y zoom de texto 200 % (WCAG 1.4.4 / 1.4.10)
for (const [name, path] of [["inicio", "/"], ["maquillaje", "/maquillaje"], ["ficha", `/p/${prod.slug}`], ["carrito", "/carrito"], ["cotizacion", "/cotizacion/maquillaje"], ["norexos", "/norexos"]]) {
  const ctx = await newCtx(browser, { w: 320, h: 640 }); const page = await ctx.newPage(); await seedCart(page);
  await page.goto(`${BASE}${path}`); await waitReady(page); await page.waitForTimeout(400);
  await step(A, `reflow-320px-${name}`, async () => {
    const o = await overflowX(page);
    if (o.over) await shot(page, `err-reflow320-${name}`, { clip: { x: 0, y: 0, width: 320, height: 640 } });
    return { ok: !o.over, ev: JSON.stringify(o) };
  });
  await page.addStyleTag({ content: "html{font-size:200% !important}" });
  await page.waitForTimeout(300);
  await step(A, `texto-200pct-${name}-390`, async () => {
    await page.setViewportSize({ width: 390, height: 844 });
    const o = await overflowX(page);
    if (o.over) await shot(page, `err-texto200-${name}`, { clip: { x: 0, y: 0, width: 390, height: 700 } });
    return { ok: !o.over, ev: JSON.stringify(o) };
  });
  await ctx.close();
}
await browser.close();
