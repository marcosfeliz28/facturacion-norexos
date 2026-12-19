import assert from 'node:assert/strict';
import { chromium, expect } from '@playwright/test';

// Run against a local Vite server in mock-catalog mode only.
const base = new URL(process.argv[2] ?? 'http://127.0.0.1:4198');
assert.ok(['127.0.0.1', 'localhost'].includes(base.hostname), 'Solo se permite una tienda de prueba local.');
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_EXECUTABLE || undefined });
try {
  for (const width of [390, 1440]) {
    const context = await browser.newContext({ viewport: { width, height: 900 } });
    try {
      await context.route('**/*', route => new URL(route.request().url()).origin === base.origin ? route.continue() : route.abort());
      await context.addInitScript(() => {
        window.__qaOpened = [];
        window.open = (...args) => { window.__qaOpened.push(args); return null; };
      });
      const page = await context.newPage();
      await page.goto(new URL('/maquillaje', base).href);
      await expect(page.getByRole('heading', { name: 'Base líquida', exact: true })).toBeVisible();
      await page.locator('.card').filter({ has: page.getByRole('heading', { name: 'Base líquida', exact: true }) }).getByRole('button', { name: 'Añadir a plataforma: Base líquida' }).press('Enter');
      await page.goto(new URL('/cotizacion/maquillaje', base).href);
      const name = page.getByRole('textbox', { name: 'Nombre', exact: true });
      const phone = page.getByRole('textbox', { name: 'Teléfono', exact: true });
      const send = page.getByRole('button', { name: 'Enviar a Maquillaje por WhatsApp' });
      await expect(name).toBeVisible();
      await expect(name).not.toHaveAttribute('aria-describedby');
      await expect(phone).not.toHaveAttribute('aria-describedby');
      await send.press('Enter');
      await expect(name).toHaveAttribute('aria-invalid', 'true');
      await expect(name).toHaveAccessibleDescription('Escribe tu nombre.');
      await expect(phone).toHaveAttribute('aria-invalid', 'true');
      await expect(phone).toHaveAccessibleDescription('Teléfono no válido.');
      assert.deepEqual(await page.evaluate(() => window.__qaOpened), []);
      await name.fill('Persona de prueba');
      await phone.fill('2025550108');
      await send.press('Enter');
      await expect(page.getByText('Configuración pendiente: el WhatsApp de esta área aún no está activo. Intenta más tarde.')).toBeVisible();
      await expect(name).not.toHaveAttribute('aria-describedby');
      await expect(phone).not.toHaveAttribute('aria-describedby');
      await expect(send).toBeFocused();
      assert.deepEqual(await page.evaluate(() => window.__qaOpened), []);
      console.log(`PASA ${width}px: errores asociados; errores corregidos sin referencia residual; aviso general y foco intactos.`);
    } finally { await context.close(); }
  }
} finally { await browser.close(); }
