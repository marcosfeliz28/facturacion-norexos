// Orden de Marcos (22-nov): cada cifra del Inicio abre su desglose y se puede volver.
import { test, expect } from "./apoyo";

const OWNER = { email: "admin@fitstore.demo", password: "FitStore-Demo-2026!" };

test.use({ viewport: { width: 390, height: 844 } });

test("las tarjetas del Inicio abren su desglose y se vuelve al Inicio", async ({
  page,
}) => {
  await page.goto("/");
  await page.getByLabel("Usuario").fill(OWNER.email);
  await page.getByLabel("Contraseña", { exact: true }).fill(OWNER.password);
  await page.getByRole("button", { name: "Entrar a mi tienda" }).click();
  const hash = () => page.evaluate(() => location.hash);
  const volver = async () => {
    await page.goBack();
    await expect(page.locator(".tablero-kpis")).toBeVisible();
  };

  const tira = page.locator(".kpi-strip-card.kpi-portal");
  await tira.filter({ hasText: "Ventas de hoy" }).click();
  await expect
    .poll(hash)
    .toMatch(/^#month-report\?from=(\d{4}-\d{2}-\d{2})&to=\1$/);
  await volver();
  await tira.filter({ hasText: "Cajas activas" }).click();
  await expect.poll(hash).toBe("#cash");
  await volver();
  await tira.filter({ hasText: "Alertas de inventario" }).click();
  await expect.poll(hash).toBe("#alerts");
  await volver();

  await page.getByRole("button", { name: /^Ventas del período:/ }).click();
  await expect.poll(hash).toMatch(/^#month-report\?from=\d{4}-\d{2}-01&to=/);
  await page.getByRole("button", { name: /Volver al inicio/ }).click();
  await expect(page.locator(".tablero-kpis")).toBeVisible();

  await page.getByRole("button", { name: /^Ganancia bruta/ }).click();
  await expect.poll(hash).toMatch(/^#month-report\?/);
  await volver();

  await page.getByRole("button", { name: /^Ticket promedio:/ }).click();
  await expect.poll(hash).toMatch(/^#month-report\?/);
  await volver();

  await page.getByRole("button", { name: /^Ventas registradas:/ }).click();
  await expect.poll(hash).toBe("#sales");
  await volver();

  const categoria = page.locator(".category-row.kpi-portal").first();
  await categoria.scrollIntoViewIfNeeded();
  await categoria.click();
  await expect.poll(hash).toMatch(/^#month-report\?/);
  await volver();

  const punto = page.locator(".fi-chart-point").last();
  await punto.scrollIntoViewIfNeeded();
  await punto.click({ force: true });
  await expect
    .poll(hash)
    .toMatch(/^#month-report\?from=(\d{4}-\d{2}-\d{2})&to=\1$/);
});
