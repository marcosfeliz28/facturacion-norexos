import { mkdir, rename } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { chromium } from "@playwright/test";

const baseUrl = process.env.VENTA_PREVIEW_URL || "http://127.0.0.1:4179";
const output = resolve("docs/coordinacion/evidencia-venta-premium-22nov");
await mkdir(output, { recursive: true });

const browser = await chromium.launch({ headless: true });
for (const viewport of [
  { name: "390", width: 390, height: 844 },
  { name: "1366", width: 1366, height: 940 },
]) {
  const page = await browser.newPage({
    viewport: { width: viewport.width, height: viewport.height },
    deviceScaleFactor: 1,
  });
  await page.goto(`${baseUrl}/venta/`, { waitUntil: "networkidle" });
  await page.waitForTimeout(850);
  await page.screenshot({
    path: `${output}/venta-premium-${viewport.name}.png`,
    fullPage: false,
  });
  for (const section of ["planes", "paquetes-ia", "pagos"]) {
    await page.locator(`#${section}`).scrollIntoViewIfNeeded();
    await page.waitForTimeout(350);
    await page.screenshot({
      path: `${output}/venta-premium-${viewport.name}-${section}.png`,
      fullPage: false,
    });
  }
  if (viewport.width < 768) {
    await page.locator("#planes").scrollIntoViewIfNeeded();
    await page
      .locator(".whatsapp-float.is-visible")
      .waitFor({ state: "visible" });
    await page.screenshot({
      path: `${output}/venta-premium-${viewport.name}-whatsapp.png`,
      fullPage: false,
    });
  }
  await page.close();
}

const videoContext = await browser.newContext({
  viewport: { width: 1366, height: 768 },
  recordVideo: { dir: output, size: { width: 1366, height: 768 } },
});
const videoPage = await videoContext.newPage();
await videoPage.goto(`${baseUrl}/venta/`, { waitUntil: "networkidle" });
await videoPage.mouse.move(1040, 320);
await videoPage.waitForTimeout(900);
await videoPage.mouse.move(860, 500, { steps: 18 });
await videoPage.waitForTimeout(700);
await videoPage.locator("#como-funciona").scrollIntoViewIfNeeded();
await videoPage.waitForTimeout(1100);
await videoPage.locator("#planes").scrollIntoViewIfNeeded();
await videoPage.waitForTimeout(1100);
const video = videoPage.video();
await videoContext.close();
if (!video) throw new Error("Playwright no produjo video");
const videoPath = await video.path();
const finalVideo = `${output}/venta-premium-motion.webm`;
await mkdir(dirname(finalVideo), { recursive: true });
await rename(videoPath, finalVideo);
await browser.close();

console.log(output);
