// QA de tamaños (solo lectura: no modifica la app). Uso:
//   pnpm --filter @fitstore/tienda build
//   (cd apps/tienda && npx vite preview --port 4173)      # en otra terminal
//   node apps/tienda/qa/tamanos.mjs [--base http://localhost:4173] [--raw DIR] [--only 390,1440] [--pages home,carrito-3]
// Nota: se emula con viewport exacto (isMobile=false, hasTouch en moviles) para que el ancho no se expanda cuando hay desborde.
// Texto grande: x1.5 al font-size de cada elemento con texto propio.
// Playwright: se resuelve desde el proyecto o desde /opt/node-tools.
// Salida: <raw>/resultados.json y capturas PNG por pagina__ancho (y __fin con la barra movil al final).
import { createRequire } from "node:module";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
let pw;
try { pw = require("playwright"); } catch { pw = createRequire("/opt/node-tools/")("playwright"); }
const here = path.dirname(fileURLToPath(import.meta.url));
const arg = (k, d) => { const i = process.argv.indexOf("--" + k); return i > 0 ? process.argv[i + 1] : d; };
const BASE = arg("base", "http://localhost:4173");
const RAW = arg("raw", path.resolve(here, "../../../docs/coordinacion/tienda-online/qa-tamanos-30nov/_raw"));
fs.mkdirSync(RAW, { recursive: true });

const catalog = JSON.parse(fs.readFileSync(path.resolve(here, "../public/catalog.json"), "utf8")).items;
const okAvail = (p) => p.variants.some((v) => v.availability !== "agotado");
const pick = (f, sort) => [...catalog].filter(f).sort(sort)[0];
const largo = pick((p) => p.imageUrl && okAvail(p), (a, b) => b.name.length - a.name.length);
const agotada = pick((p) => p.imageUrl && p.variants.every((v) => v.availability === "agotado"), (a, b) => a.name.length - b.name.length);
const sinFoto = pick((p) => !p.imageUrl && okAvail(p), (a, b) => a.name.length - b.name.length);
const cartItems = ["maquillaje", "suplementos", "fajas-tenis"].map((area) => {
  const p = catalog.find((x) => x.area === area && x.imageUrl && okAvail(x) && x.name.length < 60);
  const v = p.variants.find((x) => x.availability !== "agotado");
  return { area, line: { variantId: v.id, productId: p.id, slug: p.slug, name: p.name, label: v.label, price: v.price, qty: 1 } };
});
const cartSeed = { maquillaje: [], suplementos: [], "fajas-tenis": [] };
for (const c of cartItems) cartSeed[c.area].push(c.line);

const PAGES = [
  { id: "home", url: "/" }, { id: "maquillaje", url: "/maquillaje" }, { id: "suplementos", url: "/suplementos" }, { id: "fajas-tenis", url: "/fajas-tenis" },
  { id: "ficha-nombre-largo", url: "/p/" + largo.slug }, { id: "ficha-agotada", url: "/p/" + agotada.slug }, { id: "ficha-sin-foto", url: "/p/" + sinFoto.slug },
  { id: "buscar-gloss", url: "/buscar?q=gloss" }, { id: "buscar-vacio", url: "/buscar?q=zzxqwy" },
  { id: "carrito-vacio", url: "/carrito" }, { id: "carrito-3", url: "/carrito", cart: true },
  { id: "cotizacion-maquillaje", url: "/cotizacion/maquillaje", cart: true }, { id: "mi-espacio", url: "/mi-espacio" }, { id: "norexos", url: "/norexos" },
];
const SIZES = [
  ...[320, 360, 390, 412, 768, 1024, 1440, 1920].map((w) => ({ id: String(w), w, h: w < 600 ? 800 : 900, mobile: w < 768 })),
  { id: "zoom200-1440", w: 720, h: 450, dsf: 2, mobile: false },
  { id: "zoom200-390", w: 195, h: 422, dsf: 2, mobile: true },
  { id: "textogrande-390", w: 390, h: 844, mobile: true, bigText: 1.5 },
];
const onlyW = arg("only", "").split(",").filter(Boolean);
const onlyP = arg("pages", "").split(",").filter(Boolean);

// Todo el análisis corre dentro de la página y solo LEE.
function analyze() {
  const W = window.innerWidth, H = window.innerHeight;
  const de = document.documentElement;
  const sel = (el) => {
    if (el.id) return "#" + el.id;
    let s = el.tagName.toLowerCase();
    const c = (typeof el.className === "string" ? el.className : "").trim().split(/\s+/).filter(Boolean).slice(0, 2).join(".");
    if (c) s += "." + c;
    const t = (el.textContent || "").trim().replace(/\s+/g, " ").slice(0, 30);
    return t ? `${s} "${t}"` : s;
  };
  const cs = (el) => getComputedStyle(el);
  const visible = (el) => { const r = el.getBoundingClientRect(); const s = cs(el); return r.width > 0 && r.height > 0 && s.visibility !== "hidden" && s.display !== "none" && s.opacity !== "0"; };
  const isSkip = (el) => !!el.closest("a.skip,.skip-link");
  const srOnly = (el) => { const r = el.getBoundingClientRect(); const s = cs(el); return (r.width <= 1 && r.height <= 1) || s.clip === "rect(0px, 0px, 0px, 0px)" || (s.position === "absolute" && s.overflow === "hidden" && r.width <= 2); };
  const inScroller = (el) => { for (let p = el.parentElement; p && p !== document.body; p = p.parentElement) { const o = cs(p); if (/(auto|scroll|hidden|clip)/.test(o.overflowX) && p.getBoundingClientRect().width <= W + 1) return p; } return null; };
  const SKIP = ["SCRIPT", "STYLE", "NOSCRIPT", "PATH", "SVG", "CIRCLE", "LINE", "RECT", "POLYLINE", "G", "USE", "DEFS"];
  const all = [...document.body.querySelectorAll("*")].filter((e) => !SKIP.includes(e.tagName.toUpperCase()));
  const vis = all.filter(visible);
  const out = {};
  out.W = W; out.H = H;
  out.scrollW = de.scrollWidth; out.bodyScrollW = document.body.scrollWidth; out.scrollH = de.scrollHeight;
  out.hOverflow = Math.max(de.scrollWidth, document.body.scrollWidth) > W;

  // fuera de pantalla / desbordando (se ignoran los dentro de un contenedor con scroll/clip propio)
  const off = vis.filter((e) => { if (srOnly(e) || isSkip(e)) return false; const r = e.getBoundingClientRect(); return (r.right > W + 1 || r.left < -1) && !inScroller(e); })
    .map((e) => { const r = e.getBoundingClientRect(); return { s: sel(e), l: Math.round(r.left), r: Math.round(r.right), w: Math.round(r.width) }; });
  out.offscreenCount = off.length;
  out.offscreen = off.filter((o, i, a) => a.findIndex((x) => x.s === o.s) === i).slice(0, 8);

  // texto cortado: overflow hidden/clip con contenido mayor que la caja
  out.clipped = vis.filter((e) => { const s = cs(e); const hid = /(hidden|clip)/.test(s.overflowX) || /(hidden|clip)/.test(s.overflowY); if (!hid) return false; if (!(e.textContent || "").trim() || srOnly(e)) return false; return e.scrollWidth > e.clientWidth + 1 || e.scrollHeight > e.clientHeight + 1; })
    .slice(0, 12).map((e) => { const s = cs(e); return { s: sel(e), sw: e.scrollWidth, cw: e.clientWidth, sh: e.scrollHeight, ch: e.clientHeight, ellipsis: s.textOverflow === "ellipsis", clamp: !!s.webkitLineClamp && s.webkitLineClamp !== "none" }; });

  // solape entre cajas de texto de hojas (no ancestro/descendiente)
  const inFixed = (e) => { for (let p = e; p && p !== document.body; p = p.parentElement) if (cs(p).position === "fixed") return true; return false; };
  const leaves = vis.filter((e) => !inFixed(e) && [...e.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim()) && !srOnly(e) && !(cs(e).webkitLineClamp && cs(e).webkitLineClamp !== "none")).slice(0, 700);
  const rects = leaves.map((e) => { const rg = document.createRange(); rg.selectNodeContents(e); const rs = [...rg.getClientRects()].filter((r) => r.width > 1 && r.height > 1); return { e, rs }; });
  // texto (rangos reales) que sale del ancho nominal, aunque la caja contenedora no lo muestre
  out.textBeyond = rects.filter(({ e, rs }) => !inScroller(e) && !isSkip(e) && rs.some((r) => r.right > W + 1 || r.left < -1)).slice(0, 6)
    .map(({ e, rs }) => ({ s: sel(e), right: Math.round(Math.max(...rs.map((r) => r.right))), left: Math.round(Math.min(...rs.map((r) => r.left))) }));
  const ov = [];
  for (let i = 0; i < rects.length && ov.length < 8; i++) for (let j = i + 1; j < rects.length && ov.length < 8; j++) {
    const a = rects[i], b = rects[j];
    if (a.e.contains(b.e) || b.e.contains(a.e)) continue;
    let hit = null;
    for (const ra of a.rs) { for (const rb of b.rs) { const x = Math.min(ra.right, rb.right) - Math.max(ra.left, rb.left); const y = Math.min(ra.bottom, rb.bottom) - Math.max(ra.top, rb.top); if (x > 3 && y > 3 && x * y > 0.25 * Math.min(ra.width * ra.height, rb.width * rb.height)) { hit = [Math.round(x), Math.round(y)]; break; } } if (hit) break; }
    if (hit) ov.push({ a: sel(a.e), b: sel(b.e), inter: hit });
  }
  out.overlap = ov;

  // objetivos táctiles < 44
  const targets = vis.filter((e) => e.matches('a[href],button,input:not([type=hidden]),select,textarea,summary,[role=button],[role=tab],[role=link]') && !srOnly(e) && !isSkip(e));
  const small = [];
  for (const e of targets) {
    const r = e.getBoundingClientRect();
    if (r.width >= 43.5 && r.height >= 43.5) continue;
    const inline = e.tagName === "A" && cs(e).display === "inline" && !!e.parentElement && [...e.parentElement.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim());
    small.push({ s: sel(e), w: +r.width.toFixed(1), h: +r.height.toFixed(1), inline });
  }
  out.smallTargets = small.length; out.smallNonInline = small.filter((x) => !x.inline).length;
  out.smallList = small.filter((x) => !x.inline).filter((x, i, a) => a.findIndex((y) => y.s === x.s) === i).slice(0, 10);

  // sin nombre accesible
  const nameOf = (e) => {
    const al = e.getAttribute("aria-label"); if (al && al.trim()) return al;
    const lb = e.getAttribute("aria-labelledby"); if (lb) { const t = lb.split(/\s+/).map((i) => document.getElementById(i)?.textContent || "").join(" ").trim(); if (t) return t; }
    if (e.labels && e.labels.length) { const t = [...e.labels].map((l) => l.textContent).join(" ").trim(); if (t) return t; }
    const t = (e.innerText || e.textContent || "").trim(); if (t) return t;
    const im = e.querySelector("img[alt]"); if (im && im.alt.trim()) return im.alt;
    return (e.getAttribute("title") || e.getAttribute("placeholder") || "").trim();
  };
  out.noName = all.filter((e) => e.matches("a[href],button,input:not([type=hidden]),select,textarea,[role=button]") && !nameOf(e)).slice(0, 8).map(sel);

  // barra inferior móvil y elementos fijos
  const fixed = all.filter((e) => cs(e).position === "fixed" && visible(e));
  const bar = fixed.map((e) => ({ e, r: e.getBoundingClientRect() })).filter((x) => x.r.bottom >= H - 2 && x.r.top > H * 0.5 && x.r.width > W * 0.5)[0];
  out.bottomBar = bar ? { s: sel(bar.e), h: Math.round(bar.r.height), top: Math.round(bar.r.top) } : null;
  out.fixedEls = fixed.map((e) => { const r = e.getBoundingClientRect(); return `${sel(e)} ${Math.round(r.width)}x${Math.round(r.height)}@${Math.round(r.top)}`; }).slice(0, 6);
  if (bar) {
    const flow = vis.filter((e) => !fixed.some((f) => f.contains(e)) && !["fixed", "sticky"].includes(cs(e).position));
    out.docEndGap = Math.round(de.scrollHeight - Math.max(...flow.map((e) => e.getBoundingClientRect().bottom + scrollY)));
    out.bottomPad = Math.round(parseFloat(cs(document.body).paddingBottom) || 0);
  }
  // imágenes
  const imgs = [...document.images].filter(visible);
  out.images = imgs.length;
  out.imgBroken = imgs.filter((i) => i.complete && i.naturalWidth === 0).map((i) => i.currentSrc.slice(-50)).slice(0, 5);
  const ratioOf = (i) => { const r = i.getBoundingClientRect(); return { nr: i.naturalWidth / i.naturalHeight, rr: r.width / r.height, r }; };
  out.imgDistorted = imgs.filter((i) => { if (!i.naturalWidth) return false; const fit = cs(i).objectFit; const { nr, rr } = ratioOf(i); return fit === "fill" && Math.abs(nr / rr - 1) > 0.03; })
    .slice(0, 6).map((i) => { const { r } = ratioOf(i); return { src: i.currentSrc.split("/").pop(), nat: `${i.naturalWidth}x${i.naturalHeight}`, box: `${Math.round(r.width)}x${Math.round(r.height)}` }; });
  out.imgCropped = imgs.filter((i) => { if (!i.naturalWidth || cs(i).objectFit !== "cover") return false; const { nr, rr } = ratioOf(i); return 1 - Math.min(nr / rr, rr / nr) > 0.25; })
    .slice(0, 6).map((i) => { const { nr, rr, r } = ratioOf(i); return { src: i.currentSrc.split("/").pop(), nat: `${i.naturalWidth}x${i.naturalHeight}`, box: `${Math.round(r.width)}x${Math.round(r.height)}`, lostPct: Math.round((1 - Math.min(nr / rr, rr / nr)) * 100) }; });
  out.imgNoAlt = imgs.filter((i) => !i.hasAttribute("alt")).length;

  // contraste (fondos con imagen/gradiente se marcan imgBg: valor orientativo)
  const parse = (c) => { const m = c.match(/rgba?\(([^)]+)\)/); if (!m) return null; const p = m[1].split(/[ ,/]+/).filter(Boolean).map(Number); return { r: p[0], g: p[1], b: p[2], a: p[3] === undefined ? 1 : p[3] }; };
  const lum = (c) => { const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }; return 0.2126 * f(c.r) + 0.7152 * f(c.g) + 0.0722 * f(c.b); };
  const blend = (top, bot) => ({ r: top.r * top.a + bot.r * (1 - top.a), g: top.g * top.a + bot.g * (1 - top.a), b: top.b * top.a + bot.b * (1 - top.a), a: 1 });
  const bgOf = (el) => { const stack = []; let unknown = false; for (let p = el; p; p = p.parentElement) { const s = cs(p); if (s.backgroundImage !== "none") unknown = true; const c = parse(s.backgroundColor); if (c && c.a > 0) { stack.push(c); if (c.a >= 1) break; } } let base = { r: 255, g: 255, b: 255, a: 1 }; for (const c of stack.reverse()) base = blend(c, base); return { c: base, unknown }; };
  const lowC = []; let lowImg = 0; const imgText = [];
  for (const { e, rs } of rects) {
    if (!rs.length) continue; const s = cs(e); const fg0 = parse(s.color); if (!fg0) continue;
    const { c: bg, unknown } = bgOf(e); const fg = fg0.a < 1 ? blend(fg0, bg) : fg0;
    const L1 = lum(fg), L2 = lum(bg); const ratio = (Math.max(L1, L2) + 0.05) / (Math.min(L1, L2) + 0.05);
    const size = parseFloat(s.fontSize), bold = parseInt(s.fontWeight) >= 700; const large = size >= 24 || (size >= 18.66 && bold);
    const need = large ? 3 : 4.5;
    if (ratio < need && unknown) { lowImg++; }
    if (unknown) { const r0 = rs[0]; imgText.push({ s: sel(e), x: Math.round(r0.left + scrollX), y: Math.round(r0.top + scrollY), w: Math.round(r0.width), h: Math.round(r0.height), fg: s.color, size }); continue; }
    if (ratio < need) lowC.push({ s: sel(e), ratio: +ratio.toFixed(2), need, fg: s.color, bg: `rgb(${Math.round(bg.r)},${Math.round(bg.g)},${Math.round(bg.b)})`, size, imgBg: unknown });
  }
  out.imgText = imgText.filter((t) => t.w > 8 && t.h > 6).slice(0, 14); out.lowContrastImgBg = lowImg; out.lowContrast = lowC.length; out.lowContrastList = lowC.filter((x, i, a) => a.findIndex((y) => y.s === x.s) === i).slice(0, 6);
  const fs = rects.map(({ e }) => parseFloat(cs(e).fontSize)).filter(Boolean);
  out.minFont = fs.length ? Math.min(...fs) : null;
  out.tinyText = fs.filter((v) => v < 12).length;
  return out;
}

const results = [];
const browser = await pw.chromium.launch();
for (const sz of SIZES) {
  if (onlyW.length && !onlyW.includes(sz.id)) continue;
  for (const pg of PAGES) {
    if (onlyP.length && !onlyP.includes(pg.id)) continue;
    const ctx = await browser.newContext({ viewport: { width: sz.w, height: sz.h }, deviceScaleFactor: sz.dsf ?? 1, isMobile: false, hasTouch: sz.mobile, locale: "es-DO" });
    if (pg.cart) await ctx.addInitScript((c) => localStorage.setItem("tienda.carts.v1", JSON.stringify(c)), cartSeed);
    const page = await ctx.newPage();
    const consoleErr = [];
    page.on("console", (m) => { if (["error", "warning"].includes(m.type())) consoleErr.push(`${m.type()}: ${m.text().slice(0, 140)}`); });
    page.on("pageerror", (e) => consoleErr.push("pageerror: " + String(e).slice(0, 140)));
    page.on("requestfailed", (r) => consoleErr.push(`requestfailed: ${r.url().slice(0, 100)} ${r.failure()?.errorText}`));
    page.on("response", (r) => { if (r.status() >= 400) consoleErr.push(`http ${r.status()}: ${r.url().slice(0, 100)}`); });
    const rec = { page: pg.id, size: sz.id, url: pg.url };
    try {
      await page.goto(BASE + pg.url, { waitUntil: "networkidle", timeout: 30000 });
      await page.waitForTimeout(700);
      const applyBig = async () => { if (sz.bigText) await page.evaluate((k) => { for (const e of document.querySelectorAll("body *")) { if (![...e.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim())) continue; const px = parseFloat(getComputedStyle(e).fontSize); if (px) e.style.setProperty("font-size", px * k + "px", "important"); } }, sz.bigText); };
      if (sz.bigText) await applyBig();
      Object.assign(rec, await page.evaluate(analyze));
      // contraste sobre fondos con imagen/gradiente: se oculta el texto, se captura el fondo y se mide el peor 5 % de píxeles
      rec.imgContrast = [];
      if (rec.imgText?.length) {
        await page.addStyleTag({ content: "*{color:transparent!important;text-shadow:none!important;-webkit-text-fill-color:transparent!important}" });
        for (const t of rec.imgText) {
          try {
            const buf = await page.screenshot({ fullPage: true, clip: { x: Math.max(0, t.x), y: t.y, width: Math.min(t.w, sz.w - Math.max(0, t.x)), height: t.h } });
            const m = await page.evaluate(async ({ b64, fg }) => {
              const img = new Image(); img.src = "data:image/png;base64," + b64; await img.decode();
              const c = document.createElement("canvas"); c.width = img.width; c.height = img.height; const g = c.getContext("2d"); g.drawImage(img, 0, 0);
              const d = g.getImageData(0, 0, c.width, c.height).data; const f = fg.match(/[\d.]+/g).map(Number);
              const L = (r, g2, b) => { const q = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }; return 0.2126 * q(r) + 0.7152 * q(g2) + 0.0722 * q(b); };
              const Lf = L(f[0], f[1], f[2]); const cr = []; for (let i = 0; i < d.length; i += 4) { const Lb = L(d[i], d[i + 1], d[i + 2]); cr.push((Math.max(Lf, Lb) + 0.05) / (Math.min(Lf, Lb) + 0.05)); }
              cr.sort((a, b) => a - b); return { worst5: +cr[Math.floor(cr.length * 0.05)].toFixed(2), median: +cr[Math.floor(cr.length / 2)].toFixed(2) };
            }, { b64: buf.toString("base64"), fg: t.fg });
            rec.imgContrast.push({ s: t.s, size: t.size, ...m });
          } catch {}
        }
        await page.reload({ waitUntil: "networkidle" }); await page.waitForTimeout(500); if (sz.bigText) await applyBig();
      }
      // foco visible: Tab hasta 12 elementos
      if (["390", "1440", "textogrande-390", "zoom200-1440"].includes(sz.id)) {
        const foc = [];
        for (let i = 0; i < 12; i++) {
          await page.keyboard.press("Tab");
          foc.push(await page.evaluate(() => { const e = document.activeElement; if (!e || e === document.body) return null; const s = getComputedStyle(e); const ring = (s.outlineStyle !== "none" && parseFloat(s.outlineWidth) > 0) || (s.boxShadow !== "none" && /\d/.test(s.boxShadow)); const r = e.getBoundingClientRect(); const lbl = (e.getAttribute("aria-label") || e.textContent || "").trim().slice(0, 20); return { s: e.tagName.toLowerCase() + (e.id ? "#" + e.id : "") + (lbl ? ` "${lbl}"` : ""), ring, inView: r.bottom > 0 && r.top < innerHeight }; }));
        }
        rec.focusNoRing = foc.filter((f) => f && !f.ring).map((f) => f.s); rec.focusOffView = foc.filter((f) => f && !f.inView).map((f) => f.s); rec.focusChecked = foc.filter(Boolean).length;
        await page.evaluate(() => { document.activeElement?.blur?.(); scrollTo(0, 0); });
      }
      const base = `${pg.id}__${sz.id}`;
      const fullH = rec.scrollH;
      await page.screenshot({ path: path.join(RAW, base + ".png"), fullPage: fullH <= 2600, clip: fullH > 2600 ? { x: 0, y: 0, width: sz.w, height: Math.min(sz.h, fullH) } : undefined });
      rec.shot = base + ".png";
      if (rec.bottomBar) {
        await page.evaluate(() => scrollTo(0, document.documentElement.scrollHeight)); await page.waitForTimeout(250);
        await page.screenshot({ path: path.join(RAW, base + "__fin.png") }); rec.shotEnd = base + "__fin.png";
        rec.endCovered = await page.evaluate(() => {
          const H = innerHeight; const out = [];
          const bar = [...document.querySelectorAll("body *")].find((e) => { const s = getComputedStyle(e); const r = e.getBoundingClientRect(); return s.position === "fixed" && r.bottom >= H - 2 && r.top > H * 0.5 && r.width > innerWidth * 0.5; });
          if (!bar) return out; const top = bar.getBoundingClientRect().top;
          for (const e of document.querySelectorAll("a[href],button,input,select,textarea,p,h1,h2,h3,li")) {
            if (bar.contains(e)) continue; const r = e.getBoundingClientRect(); if (r.width < 1 || getComputedStyle(e).position === "fixed") continue;
            if (r.top < top && r.bottom > top + 1 && r.bottom <= H + 1) out.push((e.textContent || e.tagName).trim().slice(0, 30) + ` [${Math.round(r.top)}-${Math.round(r.bottom)} vs barra ${Math.round(top)}]`);
            else if (r.top >= top && r.top < H) out.push("TAPADO: " + (e.textContent || e.tagName).trim().slice(0, 30) + ` [${Math.round(r.top)}-${Math.round(r.bottom)} vs barra ${Math.round(top)}]`);
          }
          return out.slice(0, 5);
        });
      }
    } catch (e) { rec.error = String(e).slice(0, 200); }
    rec.console = [...new Set(consoleErr)].slice(0, 6);
    results.push(rec);
    process.stdout.write(`${sz.id} ${pg.id} ${rec.error ? "ERR" : rec.hOverflow ? "OVERFLOW" : "ok"}\n`);
    await ctx.close();
  }
}
await browser.close();
fs.writeFileSync(path.join(RAW, "resultados.json"), JSON.stringify({ meta: { largo: largo.slug, agotada: agotada.slug, sinFoto: sinFoto.slug, cart: cartItems.map((c) => c.line.slug) }, results }, null, 1));
console.log("listo:", results.length, "->", path.join(RAW, "resultados.json"));
