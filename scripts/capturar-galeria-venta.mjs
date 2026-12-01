// Evidencia local de la galería de producto. Requiere una vista estática de
// /venta/ disponible en localhost; no consulta API ni servicios externos.
import { mkdir } from "node:fs/promises";
import { chromium } from "@playwright/test";

const output = "docs/coordinacion/evidencia-venta-3d";
const url = "http://127.0.0.1:4174/venta/";
await mkdir(output, { recursive: true });

const browser = await chromium.launch({ headless: true });
for (const [name, viewport] of [
  ["galeria-1366.png", { width: 1366, height: 768 }],
  ["galeria-390.png", { width: 390, height: 844 }],
]) {
  const context = await browser.newContext({ viewport });
  const page = await context.newPage();
  await page.goto(url, { waitUntil: "networkidle" });
  await page.getByRole("button", { name: "Explorar pantallas" }).click();
  await page.screenshot({ path: `${output}/${name}` });
  await context.close();
}
await browser.close();
