// Búsqueda con acentos y mayúsculas sobre términos que sí existen en el catálogo («Génesis», 143 productos llevan tilde/ñ).
import { chromium, BASE, VIEWPORTS, record, newCtx, shot, waitReady } from "./lib.mjs";

const browser = await chromium.launch();
const real = await (await fetch(`${BASE}/catalog.json`)).json();
const expected = real.items.filter((p) => /g[eé]nesis/i.test(`${p.name} ${p.brand} ${p.category}`)).length;
for (const vp of VIEWPORTS) {
  const ctx = await newCtx(browser, vp); const page = await ctx.newPage();
  const r = {};
  for (const q of ["génesis", "genesis", "GÉNESIS", "Genesis", "gÉnesis"]) {
    await page.goto(`${BASE}/buscar?q=${encodeURIComponent(q)}`); await waitReady(page);
    r[q] = await page.locator("main li.card").count();
    if (q === "genesis") await shot(page, `err-busqueda-acentos-${vp.tag}`, { clip: { x: 0, y: 0, width: vp.w, height: 420 } });
  }
  const same = new Set(Object.values(r)).size === 1 && Object.values(r)[0] === expected;
  record("hostiles", `buscar-acentos-y-mayusculas-equivalentes-${vp.tag}`, same, `esperado ${expected} (nombre/marca/categoría con «génesis» sin distinguir tilde); /buscar da ${JSON.stringify(r)}`);
  await page.goto(`${BASE}/maquillaje`).catch(() => {});
  await page.goto(`${BASE}/fajas-tenis`); await waitReady(page);
  const f = {};
  for (const q of ["génesis", "genesis", "GÉNESIS"]) {
    await page.locator(".filters input[type=search]").fill(q);
    f[q] = (await page.locator(".catalog-count").innerText()).replace(/Mostrando .* de /, "").replace(/ productos?$/, "");
  }
  const sameF = new Set(Object.values(f)).size === 1 && Object.values(f)[0] !== "0 productos con este filtro";
  record("hostiles", `filtro-area-acentos-y-mayusculas-equivalentes-${vp.tag}`, sameF, `filtro del área Fajas y tenis: ${JSON.stringify(f)}`);
  await ctx.close();
}
await browser.close();
