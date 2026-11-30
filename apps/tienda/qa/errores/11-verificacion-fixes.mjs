// Verificación de los arreglos de QA_ERRORES_30NOV que los scripts 01 a 10 no cubren con el mismo criterio:
// E-03 con el tope nuevo (15 s: se mira a los 17 s, no a los 12 s), reintento que recupera, E-10 (foco y título),
// E-14 (mensaje sin JavaScript) y E-01/E-04 en pantalla. Misma convención: añade a resultados.jsonl.
import { BASE, BASE_LIVE, API, VIEWPORTS, chromium, newCtx, record, shot, watch, waitReady, cartOf } from "./lib.mjs";

const A = "fixes";
const browser = await chromium.launch();
const step = async (id, fn) => {
  try { const r = await fn(); record(A, id, r.ok, r.ev); } catch (e) { record(A, id, false, `excepción: ${String(e.message).split("\n")[0]}`); }
};

// E-03: catalog.json colgado. A los 17 s (tope 15 s) debe haber panel de error con «Intentar de nuevo»; al reintentar con red sana, recupera.
for (const vp of VIEWPORTS) {
  const ctx = await newCtx(browser, vp); const page = await ctx.newPage(); watch(page);
  let hang = true;
  await page.route("**/catalog.json", (r) => { if (hang) return; r.continue(); });
  await step(`E-03-colgado-17s-error-y-reintento-${vp.tag}`, async () => {
    await page.goto(`${BASE}/maquillaje`);
    await page.waitForTimeout(17000);
    const error = await page.locator(".catalog-error h1").count();
    const retry = await page.getByRole("button", { name: "Intentar de nuevo" }).count();
    const spinner = await page.locator(".catalog-loading, .home-loading").count();
    if (error) await shot(page, `fix-E03-error-${vp.tag}`);
    hang = false;
    await page.getByRole("button", { name: "Intentar de nuevo" }).click();
    await page.waitForSelector("main .grid li.card", { timeout: 15000 });
    const cards = await page.locator("main .grid li.card").count();
    return { ok: error === 1 && retry === 1 && spinner === 0 && cards > 0, ev: `a los 17 s: panel de error=${error} reintento=${retry} cargando=${spinner}; tras reintentar: ${cards} tarjetas` };
  });
  await ctx.close();
}

// E-10: página no encontrada con h1, título propio y foco al navegar.
for (const vp of VIEWPORTS) {
  const ctx = await newCtx(browser, vp); const page = await ctx.newPage(); watch(page);
  await step(`E-10-no-encontrada-h1-titulo-foco-${vp.tag}`, async () => {
    await page.goto(`${BASE}/`); await waitReady(page);
    await page.evaluate(() => { history.pushState({ tienda: true }, "", "/foo"); window.dispatchEvent(new PopStateEvent("popstate")); });
    await page.waitForTimeout(600);
    const h1 = await page.locator("main h1").allInnerTexts();
    const title = await page.title();
    const focused = await page.evaluate(() => document.activeElement?.tagName);
    // Carga directa por URL (sin navegación previa): h1 y título también.
    await page.goto(`${BASE}/foo`); await waitReady(page);
    const direct = { h1: await page.locator("h1").count(), title: await page.title() };
    return { ok: h1.length === 1 && /no encontrada/i.test(h1[0]) && /no encontrada/i.test(title) && focused === "H1" && direct.h1 === 1 && /no encontrada/i.test(direct.title), ev: `h1=${JSON.stringify(h1)} título=«${title}» foco=${focused}; directo: h1=${direct.h1} título=«${direct.title}»` };
  });
  await ctx.close();
}

// E-14: sin JavaScript se ve el mensaje.
{
  const ctx = await browser.newContext({ javaScriptEnabled: false, viewport: { width: 390, height: 844 } }); const page = await ctx.newPage();
  await step("E-14-sin-js-mensaje-visible", async () => {
    await page.goto(`${BASE}/`);
    const text = (await page.locator("body").innerText()).trim();
    if (text) await shot(page, "fix-E14-sin-js");
    return { ok: /JavaScript/.test(text), ev: `texto visible: «${text.slice(0, 120).replace(/\n/g, " ")}»` };
  });
  await ctx.close();
}

// E-01: vaciar el campo de cantidad no elimina la línea; se vuelve a una cantidad válida al salir; «Quitar» elimina.
{
  const ctx = await newCtx(browser, VIEWPORTS[0]); const page = await ctx.newPage(); watch(page);
  await step("E-01-campo-vacio-no-elimina-linea", async () => {
    await page.goto(`${BASE}/maquillaje`); await waitReady(page);
    await page.locator("li.card button.card-select").first().click();
    await page.goto(`${BASE}/carrito`); await waitReady(page);
    const input = page.locator("input[type=number]").first();
    await input.click(); await page.keyboard.press("Control+A"); await page.keyboard.press("Backspace");
    const during = { value: await input.inputValue(), lines: await page.locator(".cart-group li").count() };
    await page.keyboard.type("5");
    const typed = { value: await input.inputValue(), qty: (await cartOf(page)).maquillaje[0].qty };
    await page.keyboard.press("Control+A"); await page.keyboard.press("Backspace");
    await page.locator("h1").click(); // sale del campo vacío
    await page.waitForTimeout(200);
    const after = { value: await page.locator("input[type=number]").first().inputValue(), qty: (await cartOf(page)).maquillaje[0].qty };
    await shot(page, "fix-E01-campo-vacio");
    await page.getByRole("button", { name: /^Quitar/ }).first().click();
    const removed = (await cartOf(page)).maquillaje.length;
    return { ok: during.value === "" && during.lines === 1 && typed.qty === 5 && after.qty === 5 && after.value === "5" && removed === 0, ev: `vacío: ${JSON.stringify(during)}; escribe 5: ${JSON.stringify(typed)}; sale vacío: ${JSON.stringify(after)}; tras Quitar líneas=${removed}` };
  });
  await ctx.close();
}

// E-04: precio y disponibilidad vigentes (build con API falsa).
{
  const ctx = await newCtx(browser, VIEWPORTS[0]); const page = await ctx.newPage(); watch(page, /Failed to load resource/);
  await step("E-04-carrito-y-cotizacion-usan-precio-vigente", async () => {
    await fetch(`${API}/__mode/ok`);
    await page.goto(`${BASE_LIVE}/suplementos`); await waitReady(page);
    await page.evaluate(() => localStorage.clear());
    const seed = await (await fetch(`${API}/api/public/catalog`)).json();
    const prod = seed.items.find((p) => p.area === "suplementos" && p.variants.length && p.variants[0].availability !== "agotado");
    const v = prod.variants[0];
    // Carrito guardado con un precio viejo y una variante que luego se agota.
    await page.evaluate(([p, vv]) => localStorage.setItem("tienda.carts.v1", JSON.stringify({ maquillaje: [], "fajas-tenis": [], suplementos: [{ variantId: vv.id, productId: p.id, slug: p.slug, name: p.name, label: vv.label, price: vv.price + 100, qty: 1 }] })), [prod, v]);
    await page.goto(`${BASE_LIVE}/carrito`); await waitReady(page);
    const cartText = await page.locator("main").innerText();
    await page.goto(`${BASE_LIVE}/cotizacion/suplementos`); await waitReady(page);
    const quoteText = await page.locator("main").innerText();
    await shot(page, "fix-E04-cotizacion-precio-vigente");
    const changed = /El precio cambió/.test(cartText) && /El precio cambió/.test(quoteText);
    const vigente = new RegExp(String(v.price.toLocaleString("en-US", { minimumFractionDigits: 2 })).replace(".", "\\.")).test(quoteText);
    return { ok: changed && vigente, ev: `aviso en carrito/cotización=${changed}; precio vigente RD$ ${v.price} en cotización=${vigente}` };
  });
  await ctx.close();
}

await browser.close();
