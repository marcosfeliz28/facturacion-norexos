import assert from "node:assert/strict";
import { chromium, expect } from "@playwright/test";

const base = process.argv.find((value) => /^https?:\/\//.test(value)) ?? process.env.QA_URL ?? "http://127.0.0.1:4195";
const fast = process.argv.includes("--fast") || Boolean(process.env.QA_FAST);
const themes = fast ? ["violeta"] : ["violeta", "esmeralda", "cobalto", "ambar"];
const portrait = fast
  ? [{ width: 390, height: 844, label: "390" }, { width: 195, height: 422, label: "390 al 200%" }]
  : [
      ...[320, 360, 390, 430].map((width) => ({ width, height: 844, label: `${width}` })),
      ...[160, 180, 195, 215].map((width, index) => ({ width, height: 422, label: `${[320, 360, 390, 430][index]} al 200%` })),
    ];
const landscape = fast ? [] : [{ width: 568, height: 320 }, { width: 667, height: 375 }];
const counts = fast ? [0, 3] : [0, 3, 10, 20];
const browser = await chromium.launch({ channel: "chrome" });
let passed = 0;

function cartsFor(count) {
  const carts = { maquillaje: [], suplementos: [], "fajas-tenis": [] };
  for (let index = 0; index < count; index++) {
    const area = Object.keys(carts)[index % 3];
    carts[area].push({
      variantId: `qa-variante-${index}`,
      productId: `qa-producto-${index}`,
      slug: `qa-producto-${index}`,
      name: `Producto de prueba con nombre completo ${index + 1}`,
      label: "Variante QA",
      price: 100,
      qty: 1,
    });
  }
  return JSON.stringify(carts);
}

async function assertNoHorizontalOverflow(page, label) {
  const metrics = await page.evaluate(() => ({
    scrollWidth: globalThis.document.documentElement.scrollWidth,
    innerWidth: globalThis.innerWidth,
  }));
  assert.ok(metrics.scrollWidth <= metrics.innerWidth, `${label}: overflow ${metrics.scrollWidth} > ${metrics.innerWidth}`);
}

async function assertVisibleTargets(page, label) {
  const failures = await page.locator(".menu-toggle, .header-account, .header-cart, .selection-remove, .selection-checkout, .mobile-bottom-nav a, .selection-list summary, .selection-list li button, #theme-picker .theme-choice").evaluateAll((nodes) =>
    nodes.flatMap((node) => {
      const rect = node.getBoundingClientRect();
      const style = globalThis.getComputedStyle(node);
      if (style.display === "none" || style.visibility === "hidden" || rect.width === 0 || rect.height === 0) return [];
      return rect.width + 0.01 < 48 || rect.height + 0.01 < 48
        ? [`${node.className || node.tagName}: ${rect.width.toFixed(1)}x${rect.height.toFixed(1)}`]
        : [];
    }),
  );
  assert.deepEqual(failures, [], `${label}: objetivos menores de 48 px: ${failures.join(", ")}`);
  const covered = await page.locator(".selection-remove").evaluateAll((nodes) =>
    nodes.flatMap((node) => {
      const rect = node.getBoundingClientRect();
      const style = globalThis.getComputedStyle(node);
      if (style.display === "none" || style.visibility === "hidden" || rect.width === 0 || rect.height === 0) return [];
      node.scrollIntoView({ block: "center", inline: "center" });
      const after = node.getBoundingClientRect();
      const hit = globalThis.document.elementFromPoint(after.left + after.width / 2, after.top + after.height / 2);
      return hit === node || node.contains(hit) ? [] : [`${node.getAttribute("aria-label") || node.className}: tapado por ${hit ? (hit.tagName + "." + String(hit.getAttribute("class"))) : "null (fuera de pantalla " + Math.round(rect.top) + "/" + globalThis.innerHeight + ")"}`];
    }),
  );
  assert.deepEqual(covered, [], `${label}: botones Quitar tapados: ${covered.join(", ")}`);
}

async function assertProductsDoNotOverlap(page, label) {
  const overlaps = await page.locator(".selection-product").evaluateAll((items) =>
    items.flatMap((item, index) => {
      const photoNode = item.querySelector(".selection-product-photo");
      const photo = photoNode?.getBoundingClientRect();
      const name = item.querySelector(".selection-product-name")?.getBoundingClientRect();
      if (!photoNode || !photo || !name) return [];
      const after = globalThis.getComputedStyle(photoNode, "::after");
      const decorationExtension = after.content === "none" ? 0 : Math.max(0, -(Number.parseFloat(after.bottom) || 0));
      const visualBottom = photo.bottom + decorationExtension;
      if (visualBottom <= name.top + 0.01) return [];
      return [`${index}: foto y relieve ${visualBottom.toFixed(1)} > nombre ${name.top.toFixed(1)}`];
    }),
  );
  assert.deepEqual(overlaps, [], `${label}: foto y nombre se solapan: ${overlaps.join(", ")}`);
}

async function loadScenario(page, theme, count) {
  await page.addInitScript(([accent, carts]) => {
    globalThis.localStorage.setItem("macgen-accent", accent);
    globalThis.localStorage.setItem("tienda.carts.v1", carts);
  }, [theme, cartsFor(count)]);
  await page.goto(base + "/");
  await expect(page.locator(".selection-scene")).toHaveClass(new RegExp(`selection-scene--${count === 0 ? "empty" : count <= 3 ? "few" : count <= 10 ? "medium" : "many"}`));
  await expect(page.locator("html")).toHaveAttribute("data-accent", theme);
}

try {
  for (const viewport of portrait) for (const theme of themes) for (const count of counts) {
    const context = await browser.newContext({ viewport: { width: viewport.width, height: viewport.height }, reducedMotion: "reduce", hasTouch: viewport.width >= 320 });
    try {
      const forbidden = [];
      await context.route((url) => /^\/(api|orders)(\/|$)/.test(url.pathname) || /(^|\.)(wa\.me|whatsapp\.com)$/.test(url.hostname), (route) => {
        forbidden.push(route.request().url());
        return route.abort();
      });
      const page = await context.newPage();
      const errors = [];
      page.on("pageerror", (error) => errors.push(error.message));
      await loadScenario(page, theme, count);
      const label = `${viewport.label}px / ${theme} / ${count}`;
      await assertNoHorizontalOverflow(page, label);
      await assertVisibleTargets(page, label);
      await assertProductsDoNotOverlap(page, label);
      // Revisión de accesibilidad (19-dic): el atajo «Ir a Caja» va dentro de un landmark y su nombre respeta el singular.
      if (count > 0) {
        const shortcut = page.locator(".go-checkout");
        await expect(shortcut).toHaveAttribute("aria-label", /^Ir a Caja, \d+ productos? elegidos?$/);
        assert.equal(await shortcut.evaluate((node) => Boolean(node.closest("nav[aria-label]"))), true, `${label}: «Ir a Caja» fuera de un landmark`);
      }

      await page.keyboard.press("Tab");
      const skip = page.getByRole("link", { name: "Saltar al contenido" });
      await expect(skip).toBeFocused();
      await page.keyboard.press("Enter");
      const main = page.locator("#main");
      await expect(main).toBeFocused();
      assert.ok(await main.evaluate((node) => {
        const style = globalThis.getComputedStyle(node);
        return style.outlineStyle !== "none" && parseFloat(style.outlineWidth) >= 3;
      }), `${label}: main sin foco visible`);
      // Auditoría a8045b51: el selector de color abierto no debe desbordar ni tener opciones menores de 48 px.
      const toggle = page.locator(".theme-toggle");
      if (await toggle.isVisible()) {
        await toggle.click();
        await expect(toggle).toHaveAttribute("aria-expanded", "true");
        await assertNoHorizontalOverflow(page, `${label} / selector abierto`);
        await assertVisibleTargets(page, `${label} / selector abierto`);
        // Auditoría 37a1dd4a: el selector abierto no tapa el buscador y Escape desde una opción devuelve el foco al círculo.
        assert.ok(await page.evaluate(() => {
          const field = globalThis.document.querySelector(".mobile-search input");
          if (!field || field.getClientRects().length === 0) return true;
          // Auditoría b6a2c81f: también tras desplazar (a scrollY 28–32 la cabecera fija tapaba el campo).
          return [0, 16, 28, 32, 64, "campo"].every((y) => {
            if (y === "campo") field.scrollIntoView({ block: "center" });
            else globalThis.scrollTo(0, y);
            const rect = field.getBoundingClientRect();
            if (rect.bottom <= 0 || rect.top >= globalThis.innerHeight) return true;
            const hit = globalThis.document.elementFromPoint(rect.left + rect.width / 2, Math.min(Math.max(rect.top + rect.height / 2, 0), globalThis.innerHeight - 1));
            return hit === field || field.contains(hit);
          });
        }), `${label}: el selector abierto tapa el buscador`);
        await page.evaluate(() => globalThis.scrollTo(0, 0));
        await page.locator("#theme-picker .theme-choice").last().focus();
        await page.keyboard.press("Escape");
        await expect(toggle).toBeFocused();
        await expect(toggle).toHaveAttribute("aria-expanded", "false");
      }
      assert.deepEqual(forbidden, [], `${label}: solicitud comercial bloqueada`);
      assert.deepEqual(errors, [], `${label}: errores de página`);
      passed++;
    } finally {
      await context.close();
    }
  }

  // Auditoría a8045b51: al quitar de 11 a 10 la lista se cierra; el foco debe quedar en un botón Quitar visible.
  if (!fast) for (const viewport of [{ width: 320, height: 844 }, { width: 1280, height: 900 }]) {
    const context = await browser.newContext({ viewport, reducedMotion: "reduce" });
    try {
      const page = await context.newPage();
      await loadScenario(page, "violeta", 11);
      const label = `${viewport.width}px / quitar 11 a 10`;
      await page.locator(".selection-list li button").first().click();
      await expect(page.locator(".selection-scene")).toHaveClass(/selection-scene--medium/);
      assert.ok(await page.evaluate(() => {
        const active = globalThis.document.activeElement;
        return Boolean(active?.matches(".selection-remove, .selection-list li button, .mg-selection .mg-link") && active.getClientRects().length > 0);
      }), `${label}: el foco se perdió`);
      passed++;
    } finally {
      await context.close();
    }
  }

  for (const viewport of landscape) for (const theme of themes) {
    const context = await browser.newContext({ viewport, reducedMotion: "reduce", hasTouch: true });
    try {
      const page = await context.newPage();
      await loadScenario(page, theme, 3);
      const label = `${viewport.width}x${viewport.height} / ${theme}`;
      // Rediseño 14-dic: el selector de color vive en la barra superior (un círculo que abre los 4 colores).
      const toggle = page.locator(".theme-toggle");
      await toggle.tap();
      await expect(toggle).toHaveAttribute("aria-expanded", "true");
      const lastTheme = page.locator("#theme-picker .theme-choice").last();
      await lastTheme.scrollIntoViewIfNeeded();
      assert.ok(await lastTheme.evaluate((node) => {
        const rect = node.getBoundingClientRect();
        const bottomNav = globalThis.document.querySelector(".mobile-bottom-nav");
        const navTop = bottomNav?.getBoundingClientRect().top ?? globalThis.innerHeight;
        const centerX = rect.left + rect.width / 2;
        const centerY = rect.top + rect.height / 2;
        const hit = globalThis.document.elementFromPoint(centerX, centerY);
        return rect.top >= 0 && rect.bottom <= navTop && (hit === node || node.contains(hit));
      }), `${label}: el último tema no es alcanzable`);
      await assertNoHorizontalOverflow(page, label);
      await assertVisibleTargets(page, label);
      passed++;
    } finally {
      await context.close();
    }
  }
} finally {
  await browser.close();
}

console.log(`${passed} escenarios responsive aprobados`);
