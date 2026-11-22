// Orden de Marcos (22-nov): cada cifra del Inicio abre su desglose y se puede volver.
// Producto: la dueña entra con su código de empresa y ve el tablero ejecutivo.
import { randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";
import {
  ADMIN_PASSWORD,
  createCompany,
  ok,
  type Company,
} from "../product-live/fixture";

test.use({ viewport: { width: 390, height: 844 } });

let company: Company;
const run = Date.now().toString(36);

test.beforeAll(async () => {
  company = await createCompany(`ci-ini-${run}`);
  const admin = company.admin;
  await ok("POST", "/onboarding", { token: admin, body: { dismissed: true } });
  const category = await ok("POST", "/categories", {
    token: admin,
    body: { name: `Categoría portal ${run}` },
  });
  const tag = `P${run}`.toUpperCase();
  const product = await ok("POST", "/products", {
    token: admin,
    body: {
      name: `Artículo portal ${run}`,
      sku: `SKU-${tag}`,
      categoryId: category.id,
      taxRate: 0,
      variants: [
        { sku: `V-${tag}`, barcode: `B-${tag}`, price: 100, costAvg: 40 },
      ],
    },
  });
  const variantId = product.variants[0].id;
  await ok("POST", "/inventory/adjustments", {
    token: admin,
    body: { variantId, qty: 10, reason: "Existencia ficticia de CI web" },
  });
  const cash = await ok("POST", "/cash-sessions/open", {
    token: admin,
    body: { openingAmount: 0 },
  });
  const customer = await ok("POST", "/customers", {
    token: admin,
    body: { name: `Cliente portal ${run}` },
  });
  await ok("POST", "/sales", {
    token: admin,
    body: {
      offlineUuid: randomUUID(),
      customerId: customer.id,
      cashSessionId: cash.id,
      items: [{ variantId, qty: 1 }],
      payments: [{ method: "cash", amount: 100 }],
    },
  });
});

test("el gráfico, los destacados y las categorías abren su desglose y se vuelve al Inicio", async ({
  page,
}) => {
  await page.goto("/");
  await page.getByLabel("Código de empresa").fill(company.slug);
  await page.getByLabel("Usuario").fill(company.adminEmail);
  await page.getByLabel("Contraseña", { exact: true }).fill(ADMIN_PASSWORD);
  await page.getByRole("button", { name: "Entrar a mi empresa" }).click();
  const hash = () => page.evaluate(() => location.hash);
  const grafico = page.locator(".sales-chart");
  await expect(grafico).toBeVisible();
  const volver = async () => {
    await page.goBack();
    await expect(grafico).toBeVisible();
  };
  const desglose =
    /^#month-report\?from=\d{4}-\d{2}-\d{2}&to=\d{4}-\d{2}-\d{2}$/;

  // Tarjetas de cifras del tablero ejecutivo (dueña).
  await page.getByRole("button", { name: /^Ventas del período:/ }).click();
  await expect
    .poll(hash)
    .toMatch(/^#month-report\?from=\d{4}-\d{2}-\d{2}&to=\d{4}-\d{2}-\d{2}$/);
  await page.getByRole("button", { name: /Volver al inicio/ }).click();
  await expect(grafico).toBeVisible();

  const ganancia = page.getByRole("button", { name: /^Ganancia bruta:/ });
  await ganancia.focus();
  await page.keyboard.press("Enter");
  await expect.poll(hash).toMatch(desglose);
  await volver();

  await page.getByRole("button", { name: /^Ticket promedio:/ }).click();
  await expect.poll(hash).toMatch(desglose);
  await volver();

  await page.getByRole("button", { name: /^Ventas registradas:/ }).click();
  await expect.poll(hash).toBe("#sales");
  await volver();

  await page.getByRole("button", { name: /^Ventas de hoy:/ }).click();
  await expect
    .poll(hash)
    .toMatch(/^#month-report\?from=(\d{4}-\d{2}-\d{2})&to=\1$/);
  await volver();

  await page.getByRole("button", { name: /^Alertas: \d+ visibles/ }).click();
  await expect.poll(hash).toBe("#alerts");
  await volver();

  // «Pregúntale a Norexos» sigue siendo de la IA: no abre el desglose.
  await page
    .getByRole("button", { name: "Pregúntale a Norexos: Ventas del período" })
    .click();
  await expect.poll(hash).toBe("#dashboard");
  await page.keyboard.press("Escape");
  await page
    .getByRole("button", { name: "Pregúntale a Norexos: Ganancia bruta" })
    .focus();
  await page.keyboard.press("Enter");
  await expect.poll(hash).toBe("#dashboard");
  await page.keyboard.press("Escape");

  await grafico.getByRole("button", { name: /Ver detalle/ }).click();
  await expect.poll(hash).toMatch(desglose);
  await page.getByRole("button", { name: /Volver al inicio/ }).click();
  await expect(grafico).toBeVisible();

  const fila = page.locator("tr.kpi-portal").first();
  await fila.scrollIntoViewIfNeeded();
  await fila.click();
  await expect.poll(hash).toMatch(desglose);
  await volver();

  const categoria = page.locator(".category-row.kpi-portal").first();
  await categoria.scrollIntoViewIfNeeded();
  await categoria.focus();
  await page.keyboard.press("Enter");
  await expect.poll(hash).toMatch(desglose);
  await volver();

  const punto = page.locator(".fi-chart-point.kpi-portal").last();
  await punto.scrollIntoViewIfNeeded();
  await punto.click();
  await expect
    .poll(hash)
    .toMatch(/^#month-report\?from=(\d{4}-\d{2}-\d{2})&to=\1$/);
});
