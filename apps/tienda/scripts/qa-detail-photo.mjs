import { chromium } from "@playwright/test";

const origin = process.env.QA_TIENDA_URL || "http://127.0.0.1:5196";
const widths = [320, 390, 768, 1440];
const themes = ["violeta", "esmeralda", "cobalto", "ambar"];
const states = ["missing", "ready", "error"];
const onePixelPng = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=",
  "base64",
);
const results = [];
const browser = await chromium.launch({ headless: true });

try {
  for (const theme of themes) for (const width of widths) for (const state of states) {
    const page = await browser.newPage({ viewport: { width, height: 900 }, deviceScaleFactor: 1 });
    await page.addInitScript((value) => globalThis.localStorage.setItem("macgen-accent", value), theme);
    const imageUrl = state === "missing" ? null : `${origin}/qa-image.png`;
    await page.route("**/qa-catalog.json", (route) => route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        updatedAt: "2026-01-01T00:00:00Z",
        items: [{
          id: "qa-item", slug: "qa-item", name: "Artículo de prueba interno", brand: "Prueba",
          description: "Verificación local del estado visual.", area: "maquillaje", category: "Prueba",
          imageUrl,
          variants: [{ id: "qa-variant", label: "Único", attributes: {}, price: 1, availability: "disponible" }],
        }],
      }),
    }));
    await page.route("**/qa-image.png", async (route) => {
      await new Promise((resolve) => setTimeout(resolve, 450));
      if (state === "ready") await route.fulfill({ status: 200, contentType: "image/png", body: onePixelPng });
      else await route.fulfill({ status: 404, body: "" });
    });
    const errors = [];
    page.on("pageerror", (error) => errors.push(error.message));
    await page.goto(`${origin}/p/qa-item`, { waitUntil: "domcontentloaded" });
    const stage = page.locator(".detail-photo-stage");
    await stage.waitFor();
    const initial = await stage.locator('[role="status"]').textContent();
    const wantedInitial = state === "missing" ? "Imagen del producto no disponible" : "Cargando imagen del producto";
    if (initial !== wantedInitial) throw new Error(`${theme}/${width}/${state}: initial=${initial}`);
    if (state !== "missing") {
      if (!(await stage.getByText("Cargando imagen", { exact: true }).count())) throw new Error("Missing loading label");
      const pendingImage = stage.locator("img");
      if (await pendingImage.getAttribute("aria-hidden") !== "true" || await pendingImage.getAttribute("alt") !== "")
        throw new Error("Image exposed to assistive tech before onLoad");
      await page.waitForFunction((wanted) => globalThis.document.querySelector(".detail-photo-stage [role=status]")?.textContent === wanted,
        state === "ready" ? "Imagen del producto cargada" : "Imagen del producto no disponible");
    }
    const final = await stage.locator('[role="status"]').textContent();
    const top = await stage.locator(".detail-photo-top span").last().textContent();
    const bottom = await stage.locator(".detail-photo-bottom").textContent();
    const imageCount = await stage.locator("img").count();
    const imageLoaded = imageCount ? await stage.locator("img").evaluate((img) => img.complete && img.naturalWidth > 0) : false;
    const geometry = await page.evaluate(() => ({ viewport: globalThis.innerWidth, scrollWidth: globalThis.document.documentElement.scrollWidth, theme: globalThis.document.documentElement.dataset.accent }));
    if (state === "ready") {
      if (final !== "Imagen del producto cargada" || top !== "01 / 01" || bottom !== "Foto del producto" || !imageLoaded)
        throw new Error(`${theme}/${width}: ready mismatch ${JSON.stringify({ final, top, bottom, imageLoaded })}`);
      if (await stage.locator("img").getAttribute("aria-hidden") !== "false" || await stage.locator("img").getAttribute("alt") !== "Artículo de prueba interno")
        throw new Error("Loaded image lacks accessible product name");
    } else if (final !== "Imagen del producto no disponible" || top !== "Sin imagen" || bottom !== "Vista previa sin imagen" || imageCount) {
      throw new Error(`${theme}/${width}/${state}: missing mismatch ${JSON.stringify({ final, top, bottom, imageCount })}`);
    }
    if (geometry.scrollWidth > width || geometry.theme !== theme || errors.length) throw new Error(`${theme}/${width}/${state}: ${JSON.stringify({ geometry, errors })}`);
    results.push({ theme, width, state, initial, final, top, bottom, imageCount, imageLoaded, ...geometry, errors });
    await page.close();
  }
  // The router keeps the app mounted: a different product must not inherit the prior photo state.
  const page = await browser.newPage({ viewport: { width: 390, height: 900 } });
  const first = { id: "qa-a", slug: "qa-a", name: "Artículo A", brand: "Prueba", description: "", area: "maquillaje", category: "Prueba", imageUrl: `${origin}/qa-image.png`, variants: [{ id: "v-a", label: "Único", attributes: {}, price: 1, availability: "disponible" }] };
  const second = { ...first, id: "qa-b", slug: "qa-b", name: "Artículo B", imageUrl: null };
  await page.route("**/qa-catalog.json", (route) => route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ updatedAt: "2026-01-01T00:00:00Z", items: [first, second] }) }));
  await page.route("**/qa-image.png", async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 450));
    await route.fulfill({ status: 200, contentType: "image/png", body: onePixelPng });
  });
  await page.goto(`${origin}/p/qa-a`, { waitUntil: "domcontentloaded" });
  await page.waitForFunction(() => globalThis.document.querySelector(".detail-photo-stage [role=status]")?.textContent === "Imagen del producto cargada");
  await page.evaluate(() => { globalThis.history.pushState({}, "", "/p/qa-b"); globalThis.dispatchEvent(new globalThis.Event("tienda-nav")); });
  await page.waitForFunction(() => globalThis.document.querySelector(".detail-photo-stage [role=status]")?.textContent === "Imagen del producto no disponible");
  if (await page.locator(".detail-photo-stage img").count()) throw new Error("Product B inherited A image");
  await page.evaluate(() => { globalThis.history.pushState({}, "", "/p/qa-a"); globalThis.dispatchEvent(new globalThis.Event("tienda-nav")); });
  await page.waitForFunction(() => globalThis.document.querySelector(".detail-photo-stage [role=status]")?.textContent === "Imagen del producto cargada");
  if (await page.locator(".detail-photo-stage img").getAttribute("alt") !== "Artículo A") throw new Error("Product A did not restore its own image");
  results.push({ state: "navigation", path: "A ready → B missing → A ready", ok: true });
  await page.close();
  process.stdout.write(`${JSON.stringify(results, null, 2)}\n`);
} finally {
  await browser.close();
}
