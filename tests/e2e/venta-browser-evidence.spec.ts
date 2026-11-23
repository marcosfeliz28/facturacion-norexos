import { expect, test } from "./apoyo";

test.use({ deviceScaleFactor: 1, serviceWorkers: "block" });

const vistas = [
  { nombre: "movil", width: 390, height: 844 },
  { nombre: "escritorio", width: 1366, height: 940 },
];

for (const { nombre, width, height } of vistas) {
  test(`Venta: evidencia real ${nombre} (${width}×${height})`, async ({
    page,
    baseURL,
  }, testInfo) => {
    // Solo la compilación del repo servida por Vite Preview; nunca producción.
    const destino = new URL("/venta/", baseURL);
    expect(["127.0.0.1", "localhost", "[::1]"]).toContain(destino.hostname);
    const externas: string[] = [];
    await page.route("**/*", async (route) => {
      const url = new URL(route.request().url());
      if (url.origin === destino.origin) {
        await route.continue();
        return;
      }
      externas.push(url.origin);
      await route.abort("blockedbyclient");
    });

    await page.setViewportSize({ width, height });
    await page.emulateMedia({ reducedMotion: "reduce" });
    const respuesta = await page.goto(destino.href, { waitUntil: "load" });
    expect(respuesta?.status()).toBe(200);
    await expect(page).toHaveURL(destino.href);
    await expect(page.locator("main .hero h1")).toBeVisible();

    const captura = page.locator("img.dashboard-image");
    await expect(captura).toBeVisible();
    await expect(captura).toHaveAttribute(
      "src",
      "/venta/dashboard-demo-1x.webp",
    );
    await expect(captura).toHaveAttribute(
      "srcset",
      /dashboard-demo-2x\.webp 1920w[\s\S]*dashboard-demo-3x\.webp 2880w/,
    );
    await expect(captura).toHaveAttribute("sizes", /100vw/);
    await expect(captura).toHaveAccessibleName(/captura.+demostración/i);
    await expect
      .poll(() =>
        captura.evaluate(
          (img: HTMLImageElement) =>
            img.complete &&
            img.naturalWidth > 0 &&
            img.naturalHeight > 0 &&
            new URL(img.currentSrc).pathname ===
              "/venta/dashboard-demo-1x.webp",
        ),
      )
      .toBe(true);
    const metricas = page.locator(".demo-metrics");
    const [tableroBox, metricasBox] = await Promise.all([
      captura.boundingBox(),
      metricas.boundingBox(),
    ]);
    expect(tableroBox).not.toBeNull();
    expect(metricasBox).not.toBeNull();
    expect(metricasBox!.y).toBeGreaterThanOrEqual(
      tableroBox!.y + tableroBox!.height - 1,
    );
    await expect(metricas.locator(":scope > span")).toHaveCount(3);
    await page.evaluate(() => document.fonts.ready);

    // El reporte y el artifact heredado incluyen esta misma captura local.
    const archivo = `venta-${nombre}-${width}x${height}.png`;
    const path = testInfo.outputPath(archivo);
    await page.screenshot({ path: testInfo.outputPath(archivo), scale: "css" });
    await testInfo.attach(archivo, { path, contentType: "image/png" });
    const completa = `venta-${nombre}-completa.png`;
    const rutaCompleta = testInfo.outputPath(completa);
    await page.screenshot({
      path: testInfo.outputPath(completa),
      fullPage: true,
      scale: "css",
    });
    await testInfo.attach(completa, {
      path: rutaCompleta,
      contentType: "image/png",
    });

    await expect
      .poll(() =>
        page.evaluate(() => {
          const raiz = document.documentElement;
          return (
            Math.max(raiz.scrollWidth, document.body.scrollWidth) <=
            raiz.clientWidth
          );
        }),
      )
      .toBe(true);

    const hero = page.locator("main .hero");
    const prueba = hero.getByRole("link", {
      name: "Probar 7 días gratis",
      exact: true,
    });
    await expect(prueba).toBeVisible();
    await expect(
      hero.getByRole("link", { name: "Comparar planes", exact: true }),
    ).toHaveAttribute("href", "#planes");
    await expect(page.locator("#planes")).toBeVisible();

    // Leer atributos, no navegar a WhatsApp ni iniciar contacto.
    const whatsapp = page.locator('a[href^="https://wa.me/"]');
    await expect(whatsapp).toHaveCount(10);
    const flotante = page.locator(".whatsapp-float");
    if (width < 768) {
      await expect(flotante).toBeHidden();
      await expect(flotante).toHaveCSS("position", "fixed");
      await page.locator("#planes").scrollIntoViewIfNeeded();
      await expect(flotante).toBeVisible();
    } else {
      await expect(flotante).toBeHidden();
    }
    const destinos = await whatsapp.evaluateAll((links) =>
      links.map((link) => {
        const href = new URL((link as HTMLAnchorElement).href);
        return {
          origin: href.origin,
          telefono: href.pathname,
          texto: href.searchParams.get("text")?.trim(),
          target: link.getAttribute("target"),
          rel: (link.getAttribute("rel") ?? "").split(/\s+/),
        };
      }),
    );
    for (const link of destinos) {
      expect(link.origin).toBe("https://wa.me");
      expect(link.telefono).toBe("/18296101655");
      expect(link.texto).toBeTruthy();
      expect(link.target).toBe("_blank");
      expect(link.rel).toContain("noopener");
      expect(link.rel).toContain("noreferrer");
    }

    const movimiento = await page.evaluate(() => ({
      reducido: matchMedia("(prefers-reduced-motion: reduce)").matches,
      desplazamiento: getComputedStyle(document.documentElement).scrollBehavior,
      animacion: getComputedStyle(document.querySelector(".hero-grid")!)
        .animationName,
      ocultas: Array.from(document.querySelectorAll("main > section")).filter(
        (seccion) => getComputedStyle(seccion).opacity === "0",
      ).length,
    }));
    expect(movimiento).toEqual({
      reducido: true,
      desplazamiento: "auto",
      animacion: "none",
      ocultas: 0,
    });
    await expect(prueba).toHaveCSS("transition-property", "none");
    expect(externas).toEqual([]);
  });
}
