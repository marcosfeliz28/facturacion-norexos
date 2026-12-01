// Un punto de la gráfica «Así van tus ventas» abre el desglose de ese día aunque
// el puntero ya esté encima. Al pasar el ratón, la gráfica pinta encima el punto
// activo y se llevaba el clic: no pasaba nada. Con un solo día de datos (día 1
// del mes) la prueba del Inicio lo hacía fallar siempre (CI del 1-dic-2026).
import { test, expect } from "./apoyo";

const OWNER = { email: "admin@fitstore.demo", password: "FitStore-Demo-2026!" };

test.use({ viewport: { width: 390, height: 844 } });

test("el clic en un punto de la gráfica abre el desglose del día con el puntero encima", async ({
  page,
}) => {
  await page.goto("/");
  await page.getByLabel("Usuario").fill(OWNER.email);
  await page.getByLabel("Contraseña", { exact: true }).fill(OWNER.password);
  await page.getByRole("button", { name: "Entrar a mi tienda" }).click();
  await expect(page.locator(".tablero-kpis")).toBeVisible();

  const punto = page.locator(".fi-chart-point").last();
  // La gráfica se vuelve a pintar mientras llegan los datos: se reintenta.
  await expect(async () => {
    await punto.scrollIntoViewIfNeeded({ timeout: 1000 });
    await punto.hover({ force: true, timeout: 1000 });
    // El punto activo se pinta encima del punto del día.
    await expect(page.locator(".recharts-active-dot")).toHaveCount(1, {
      timeout: 1000,
    });
  }).toPass();
  await punto.click({ force: true });
  await expect
    .poll(() => page.evaluate(() => location.hash))
    .toMatch(/^#month-report\?from=(\d{4}-\d{2}-\d{2})&to=\1$/);
});
