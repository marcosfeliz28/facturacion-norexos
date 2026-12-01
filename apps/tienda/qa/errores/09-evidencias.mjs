// Capturas de evidencia enfocadas (no suman pruebas): precio obsoleto en la cotización y borrado de la línea al vaciar el campo de cantidad.
import { chromium, BASE, BASE_LIVE, API, VIEWPORTS, newCtx, waitReady, shot } from "./lib.mjs";

const browser = await chromium.launch();
await fetch(`${API}/__mode/ok`);
{
  const ctx = await newCtx(browser, VIEWPORTS[0]); const page = await ctx.newPage();
  await page.goto(`${BASE_LIVE}/p/qa-multi-suplementos-bbbbbb`); await waitReady(page);
  await page.locator("input[name=variant]").first().check(); await page.locator("button.buy").click();
  await ctx.route("**/api/public/catalog", async (r) => {
    const cat = await (await fetch(`${API}/api/public/catalog`)).json();
    const p = cat.items.find((x) => x.id === "qa-multi-2"); p.variants[0].price = 9999; p.variants[0].availability = "agotado";
    r.fulfill({ status: 200, contentType: "application/json", headers: { "access-control-allow-origin": "*" }, body: JSON.stringify(cat) });
  });
  await page.goto(`${BASE_LIVE}/cotizacion/suplementos`); await waitReady(page);
  await page.locator(".quote-group").scrollIntoViewIfNeeded();
  await page.locator(".quote-group").screenshot({ path: new URL("./capturas/err-carrito-precio-obsoleto.jpg", import.meta.url).pathname, type: "jpeg", quality: 50 });
  // el catálogo vigente (misma API) muestra la variante agotada y a RD$ 9,999
  await page.goto(`${BASE_LIVE}/p/qa-multi-suplementos-bbbbbb`); await waitReady(page);
  await page.locator("article.product-detail fieldset").screenshot({ path: new URL("./capturas/err-carrito-precio-obsoleto-ficha-vigente.jpg", import.meta.url).pathname, type: "jpeg", quality: 50 });
  await ctx.close();
}
{
  const ctx = await newCtx(browser, VIEWPORTS[0]); const page = await ctx.newPage();
  await page.goto(`${BASE}/maquillaje`); await waitReady(page);
  await page.locator("li.card button.card-select:not([disabled])").first().click();
  await page.goto(`${BASE}/carrito`); await waitReady(page);
  const sec = page.locator("section[data-area=maquillaje]");
  const input = sec.locator("input[type=number]").first();
  await input.click(); await page.keyboard.press("Control+a");
  await sec.screenshot({ path: new URL("./capturas/err-borrar-campo-cantidad-1-antes.jpg", import.meta.url).pathname, type: "jpeg", quality: 50 });
  await page.keyboard.press("Backspace"); await page.waitForTimeout(200);
  await sec.screenshot({ path: new URL("./capturas/err-borrar-campo-cantidad-2-despues.jpg", import.meta.url).pathname, type: "jpeg", quality: 50 });
  await ctx.close();
}
await browser.close();
