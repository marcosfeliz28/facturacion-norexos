import assert from "node:assert/strict";
import { chromium, expect } from "@playwright/test";

const base = process.env.QA_URL ?? "http://127.0.0.1:4191";
const browser = await chromium.launch({ channel: "chrome" });
const widths = process.env.QA_FAST ? [390] : [320, 390, 768, 1440];
const themes = process.env.QA_FAST ? ["violeta"] : ["violeta", "esmeralda", "cobalto", "ambar"];
const areas = ["maquillaje", "suplementos", "fajas-tenis"];
let passed = 0;

try {
  for (const width of widths) for (const theme of themes) for (const touch of [false, true]) {
    const context = await browser.newContext({
      viewport: { width, height: 844 },
      hasTouch: touch,
      reducedMotion: touch ? "reduce" : "no-preference",
    });
    try {
      const carts = JSON.stringify(Object.fromEntries(areas.map((area) => [area, [{
        variantId: area, productId: area, slug: area, name: "Muestra QA", label: "Única", price: 100, qty: 1,
      }]])));
      await context.addInitScript(([accent, stored]) => {
        globalThis.localStorage.setItem("macgen-accent", accent);
        globalThis.localStorage.setItem("tienda.carts.v1", stored);
      }, [theme, carts]);
      const forbidden = [];
      await context.route((url) => /^\/(api|orders)(\/|$)/.test(url.pathname) || /(^|\.)(wa\.me|whatsapp\.com)$/.test(url.hostname), (route) => {
        forbidden.push(route.request().url());
        return route.abort();
      });
      const page = await context.newPage();
      const errors = [];
      page.on("pageerror", (error) => errors.push(error.message));
      const activate = (item) => touch ? item.tap() : item.press("Enter");
      await page.goto(base + "/maquillaje");
      const cards = page.locator("main .grid > [data-product-id]");
      await expect(cards).toHaveCount(12);
      await page.getByRole("searchbox", { name: "Buscar", exact: true }).fill("a");
      await page.getByLabel("Categoría").selectOption("Maquillaje");
      await activate(page.getByRole("button", { name: /Cargar más/ }));
      await expect(cards).toHaveCount(24);
      const url = page.url();
      assert.equal(new URL(url).searchParams.get("q"), "a");
      assert.equal(new URL(url).searchParams.get("cat"), "Maquillaje");

      for (const i of [0, 11, 12, 23]) {
        const link = cards.nth(i).locator("a").first();
        await link.scrollIntoViewIfNeeded();
        const original = await link.getAttribute("href");
        await page.evaluate(() => {
          globalThis.__qaActivationScroll = null;
          globalThis.document.addEventListener("click", () => {
            globalThis.__qaActivationScroll = globalThis.scrollY;
          }, { once: true, capture: true });
        });
        await activate(link);
        await expect(page).toHaveURL(base + original);
        const scroll = await page.evaluate(() => globalThis.__qaActivationScroll);
        await page.goBack();
        await expect(page).toHaveURL(url);
        await expect(cards).toHaveCount(24);
        // Deja correr los efectos de ruta antes de comprobar el foco definitivo.
        await page.evaluate(() => new Promise((resolve) => globalThis.requestAnimationFrame(() => globalThis.requestAnimationFrame(resolve))));
        await expect(link).toBeFocused({ timeout: 1500 });
        assert.ok(Math.abs((await page.evaluate(() => globalThis.scrollY)) - scroll) <= 2);
        assert.equal(await page.evaluate(() => globalThis.history.state.tienda51b.originId), null);
      }

      const account = page.locator("#account-link");
      await activate(account);
      await expect(page.getByRole("heading", { name: "Mi espacio", exact: true })).toBeFocused();
      await activate(page.getByRole("button", { name: /cerrar|volver/i }));
      await expect(page).toHaveURL(url);
      await expect(cards).toHaveCount(24);
      await expect(account).toBeFocused();
      assert.equal(await page.evaluate(() => globalThis.localStorage.getItem("tienda.carts.v1")), carts);
      await expect(page.locator("html")).toHaveAttribute("data-accent", theme);

      if (width < 768) {
        const menu = page.getByRole("button", { name: "Menú" });
        for (const item of [page.getByRole("navigation", { name: "Áreas" }).getByRole("link").first(), page.locator("#header-panel .theme-picker button").first()]) {
          await activate(menu);
          await expect(menu).toHaveAttribute("aria-expanded", "true");
          await item.press("Escape");
          await expect(menu).toHaveAttribute("aria-expanded", "false");
          await expect(menu).toBeFocused();
        }
      }

      await activate(account);
      await activate(page.getByRole("link", { name: /cotización de Maquillaje/i }));
      await expect(page.locator("main h1")).toBeFocused();
      await activate(page.getByRole("link", { name: /Volver al carrito/ }));
      await expect(page.locator("#h-maquillaje")).toBeFocused();
      assert.equal(await page.evaluate(() => globalThis.document.documentElement.scrollWidth > globalThis.innerWidth), false);

      await page.goto(base + "/maquillaje?q=Airspun");
      await expect(cards).toHaveCount(1);
      const onlyLink = cards.first().locator("a").first();
      await activate(onlyLink);
      await page.goBack();
      await expect(onlyLink).toBeFocused();
      await page.getByRole("searchbox", { name: "Buscar", exact: true }).fill("sin coincidencia qa 9218");
      await expect(cards).toHaveCount(0);
      await expect(page.getByRole("status").filter({ hasText: "0 productos" })).toBeVisible();
      assert.deepEqual(forbidden, []);
      assert.deepEqual(errors, []);
      passed++;
      console.log(`OK ${width}px / ${theme} / ${touch ? "tacto" : "teclado"}`);
    } finally {
      await context.close();
    }
  }
} finally {
  await browser.close();
}
console.log(`${passed} escenarios completos`);
