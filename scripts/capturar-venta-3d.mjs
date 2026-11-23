// Evidencia local de la portada /venta/: un gesto de puntero basta para dejar
// visible el parallax sin depender de una grabadora del sistema operativo.
import { mkdir, rename } from "node:fs/promises";
import { join } from "node:path";
import { chromium } from "@playwright/test";

const output = "docs/coordinacion/evidencia-venta-3d";
await mkdir(output, { recursive: true });
const browser = await chromium.launch({ headless: true });
const context = await browser.newContext({
  viewport: { width: 1366, height: 900 },
  recordVideo: { dir: output, size: { width: 1366, height: 900 } },
});
const page = await context.newPage();
await page.goto("http://127.0.0.1:4173/venta/", { waitUntil: "networkidle" });
await page.mouse.move(1020, 360);
await page.waitForTimeout(350);
await page.mouse.move(770, 500);
await page.waitForTimeout(700);
const video = page.video();
await context.close();
const source = await video.path();
await rename(source, join(output, "venta-3d-movimiento.webm"));
await browser.close();
