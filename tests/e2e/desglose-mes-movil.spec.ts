// Desglose del mes desde el panel anual, a 390 px: tocar «Ver detalle del mes» debe abrir
// el desglose del mes y no mandar a Mercancía. La causa era que la comprobación de la
// página no quitaba el «?from=&to=» del hash, así que cualquier ruta con parámetros
// volvía a la primera pantalla del menú (Mercancía).
import { test, expect } from "./apoyo";

const OWNER = { email: "admin@fitstore.demo", password: "FitStore-Demo-2026!" };

test.use({ viewport: { width: 390, height: 844 } });

test("«Ver detalle del mes» abre el desglose del mes y no cambia a Mercancía", async ({
  page,
}) => {
  await page.goto("/");
  await page.getByLabel("Usuario").fill(OWNER.email);
  await page.getByLabel("Contraseña", { exact: true }).fill(OWNER.password);
  await page.getByRole("button", { name: "Entrar a mi tienda" }).click();
  const panel = page.locator(".year-pie");
  await expect(panel).toBeVisible();
  // Centrar el gráfico antes de elegir un punto pintado. El centro de la caja
  // SVG puede caer en el hueco del sector o detrás de la barra fija del móvil.
  const chart = panel.locator(".recharts-wrapper").first();
  await expect(chart).toBeVisible();
  await chart.evaluate((el) =>
    el.scrollIntoView({ block: "center", behavior: "instant" }),
  );
  const detalle = page.getByRole("button", { name: "Ver detalle del mes" });
  const sectors = chart.locator(".recharts-pie-sector path");
  const hit = () =>
    sectors.evaluateAll((paths) => {
      for (const path of paths) {
        if (!(path instanceof SVGGeometryElement)) continue;
        const matrix = path.getScreenCTM();
        if (!matrix) continue;
        const box = path.getBoundingClientRect();
        for (const row of [0.5, 0.25, 0.75]) {
          for (const col of [0.5, 0.25, 0.75]) {
            const x = box.left + col * box.width;
            const y = box.top + row * box.height;
            if (
              document.elementFromPoint(x, y) === path &&
              path.isPointInFill(
                new DOMPoint(x, y).matrixTransform(matrix.inverse()),
              )
            )
              return { x, y };
          }
        }
      }
      return null;
    });
  await expect(async () => {
    if (!(await detalle.isVisible())) {
      const point = await hit();
      expect(point).not.toBeNull();
      if (point) await page.mouse.click(point.x, point.y);
    }
    await expect(detalle).toBeVisible({ timeout: 1000 });
  }).toPass({ timeout: 15000 });
  await detalle.click();
  await expect
    .poll(() => page.evaluate(() => location.hash))
    .toMatch(/^#month-report\?from=/);
  await expect(page.locator(".year-pie")).toHaveCount(0);
  // «Mes anterior» cambia el período al mes completo anterior; «Mes siguiente» vuelve y se apaga en el mes en curso.
  const desde = page.getByLabel("Desde");
  const antes = await desde.inputValue();
  await page.getByRole("button", { name: /Mes anterior/ }).click();
  await expect(desde).not.toHaveValue(antes);
  await expect(desde).toHaveValue(/-01$/);
  await page.getByRole("button", { name: /Mes siguiente/ }).click();
  await expect(desde).toHaveValue(antes);
  // Avanzando se llega al mes en curso y ahí «Mes siguiente» se apaga.
  const siguiente = page.getByRole("button", { name: /Mes siguiente/ });
  for (let i = 0; i < 12 && (await siguiente.isEnabled()); i++)
    await siguiente.click();
  await expect(siguiente).toBeDisabled();
  // Top 10 por categoría a 390 px: ni la página ni la cabecera del panel desbordan.
  const top = page.locator(".month-top-panel");
  await expect(top).toBeVisible();
  const widths = await top.evaluate((el) => ({
    heading: [
      el.querySelector(".panel-heading")!.scrollWidth,
      el.querySelector(".panel-heading")!.clientWidth,
    ],
    page: [
      document.documentElement.scrollWidth,
      document.documentElement.clientWidth,
    ],
  }));
  expect(widths.heading[0]).toBeLessThanOrEqual(widths.heading[1]);
  expect(widths.page[0]).toBeLessThanOrEqual(widths.page[1]);
});
