import assert from "node:assert/strict";
import { chromium, expect } from "@playwright/test";

const base = process.env.QA_URL ?? "http://127.0.0.1:4192";
const browser = await chromium.launch({ channel: "chrome" });
let passed = 0;

try {
  for (const width of [320, 390, 768, 1440]) {
    for (const theme of ["violeta", "esmeralda", "cobalto", "ambar"]) {
      const context = await browser.newContext({ viewport: { width, height: 844 }, hasTouch: width < 768, reducedMotion: "reduce" });
      try {
        await context.addInitScript((accent) => globalThis.localStorage.setItem("macgen-accent", accent), theme);
        const page = await context.newPage();
        await page.goto(base + "/maquillaje");
        await expect(page.getByRole("heading", { name: "Maquillaje", exact: true })).toBeVisible();
        await page.keyboard.press("Tab");
        const skip = page.getByRole("link", { name: "Saltar al contenido" });
        await expect(skip).toBeFocused();
        assert.ok(await skip.evaluate((link) => {
          const { left, top, width, height } = link.getBoundingClientRect();
          return width >= 44 && height >= 44 && globalThis.document.elementFromPoint(left + width / 2, top + height / 2) === link;
        }), `Enlace de salto tapado o menor de 44 px (${width}, ${theme})`);
        await page.keyboard.press("Enter");
        await expect(page.locator("#main")).toBeFocused();

        if (width < 768) {
          const menu = page.getByRole("button", { name: "Menú" });
          for (const touch of [false, true]) {
            const activate = (item) => touch ? item.tap() : item.press("Enter");
            await activate(menu);
            await expect(menu).toHaveAttribute("aria-expanded", "true");
            await activate(page.getByRole("link", { name: "Mi espacio" }));
            await expect(menu).toHaveAttribute("aria-expanded", "false");
            await expect(page.locator("main h1")).toBeFocused();
            await activate(page.getByRole("button", { name: "Cerrar Mi espacio" }));
            await expect(page.getByRole("link", { name: "Mi espacio" })).toBeFocused();
          }
        }
        passed++;
      } finally {
        await context.close();
      }
    }
  }
} finally {
  await browser.close();
}
console.log(`${passed} escenarios de navegación accesible aprobados`);
