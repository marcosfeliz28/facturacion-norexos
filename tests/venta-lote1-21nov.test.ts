import { readFileSync } from "node:fs";
import { expect, it } from "vitest";

const html = readFileSync("apps/web/public/venta/index.html", "utf8");
const structuredData = readFileSync(
  "apps/web/public/venta/datos-estructurados.js",
  "utf8",
);
const nginx = readFileSync("deploy/render/nginx.conf.template", "utf8");

it("presenta el recorrido comercial del lote 1 en español e inglés", () => {
  expect(html).toContain('id="como-funciona"');
  expect(html.match(/class="step-card"/g)).toHaveLength(3);
  expect(html).toContain('id="preguntas"');
  const questions = html.slice(
    html.indexOf('id="preguntas"'),
    html.indexOf('id="contacto"'),
  );
  expect(questions.match(/<details/g)).toHaveLength(5);
  expect(html).toContain("Precios y planes");
  expect(html).toContain("Inteligencia artificial");
  expect(html).toContain("Formas de pago");
  expect(html).toContain("Soporte");
  expect(html).toContain("Migración");
  expect(html).toContain('data-en="How it works"');
  expect(html).toContain('data-en="Frequently asked questions"');
});

it("ofrece únicamente la prueba de 7 días decidida por Marcos", () => {
  expect(html).toMatch(/7 días/);
  expect(html).toContain('data-es="Probar 7 días gratis"');
  expect(html).toContain("La prueba gratis de 7 días se activa por invitación");
  expect(html).not.toMatch(/60 días|60-day|piloto/i);
});

it("publica la navegación, capacidades y precios exactos del lote 1b", () => {
  for (const id of [
    "planes",
    "paquetes-ia",
    "pagos",
    "preguntas",
    "contacto",
  ]) {
    expect(html).toContain(`href="#${id}"`);
    expect(html).toContain(`id="${id}"`);
  }
  for (const value of [
    "1 sucursal · 1 caja · 2 usuarios",
    "1 sucursal · 2 cajas · 3 usuarios",
    "2 sucursales · 6 cajas · 10 usuarios",
    "5 sucursales · 20 cajas · 30 usuarios",
    "RD$3.99 por pregunta",
    "RD$3.33 por pregunta",
    "Ahorra 17%",
  ])
    expect(html).toContain(value);
  expect(html).toContain("Precios en RD$, mensuales");
  expect(html).toContain("Solo son válidas durante el mes en que se acreditan");
});

it("usa WhatsApp de ventas con mensajes por plan y botón flotante", () => {
  const whatsapp = readFileSync("apps/web/public/venta/whatsapp.js", "utf8");
  expect(whatsapp).toContain('const WHATSAPP_NUMERO = "18296101655"');
  expect(html).toContain('class="whatsapp-float"');
  const links = [...html.matchAll(/href="(https:\/\/wa\.me\/[^"]+)"/g)];
  expect(links.length).toBeGreaterThanOrEqual(10);
  for (const [, href] of links) {
    const url = new URL(href);
    expect(url.pathname).toBe("/18296101655");
    expect(url.searchParams.get("text")).toBeTruthy();
  }
  for (const plan of ["Autoservicio", "Básico", "Pro", "Premium"]) {
    expect(html).toContain(`data-plan="${plan}"`);
  }
});

it("presenta tres formas de pago y tres ejemplos verificables de IA", () => {
  expect(html.match(/class="payment-card"/g)).toHaveLength(3);
  expect(html).toContain("Producto más vendido");
  expect(html).toContain("Resumen diario");
  expect(html).toContain("Alerta de margen bajo");
  expect(html).toContain("El resto del sistema sigue funcionando");
});

it("destaca Pro como recomendado y explica el pago en tres pasos", () => {
  const pro = html.slice(
    html.indexOf('<article class="plan-card featured">'),
    html.indexOf(
      "</article>",
      html.indexOf('<article class="plan-card featured">'),
    ),
  );
  expect(pro).toContain("Recomendado");
  expect(pro).toContain('data-en="Recommended"');
  expect(html).toContain('id="pago-pasos"');
  expect(html.match(/class="payment-step"/g)).toHaveLength(3);
});

it("publica metadata social, favicon y datos estructurados sin scripts en línea", () => {
  expect(html).toContain(
    '<link rel="icon" href="/icon.svg" type="image/svg+xml" />',
  );
  expect(html).toMatch(/property="og:title"/);
  expect(html).toMatch(/property="og:description"/);
  expect(html).toMatch(
    /<meta\s+property="og:image"\s+content="https:\/\/nexora-saas-web\.onrender\.com\/venta\/og\.png"\s+\/>/,
  );
  expect(html).toContain('<meta property="og:image:width" content="1200" />');
  expect(html).toContain('<meta property="og:image:height" content="630" />');
  expect(html).toContain(
    '<script src="/venta/datos-estructurados.js" defer></script>',
  );
  expect(structuredData).toContain('"@context": "https://schema.org"');
  expect(structuredData).toContain('"@type": "SoftwareApplication"');
  expect(structuredData).toContain('lowPrice: "1250"');
  expect(structuredData).toContain('highPrice: "7000"');
  expect(structuredData).not.toContain('lowPrice: "1,250"');
  expect(structuredData).not.toContain('highPrice: "7,000"');
});

it("retira la marca y los datos provisionales sin inventar contacto", () => {
  const htmlWithoutRequiredOgUrl = html.replace(
    "https://nexora-saas-web.onrender.com/venta/og.png",
    "",
  );
  expect(htmlWithoutRequiredOgUrl).not.toMatch(/Nexora|nexorapos/i);
  expect(html).not.toContain("[FALTA DATO]");
  expect(html).not.toMatch(/mailto:/i);
});

it("usa una demostración 3D nítida y recursos del mismo origen sin código en línea", () => {
  expect(html).toContain('href="/venta/venta.css"');
  expect(html).toContain('class="hero-object" data-hero-object');
  expect(html).toContain('class="media-orbit"');
  expect(html).toContain("data-media-open");
  expect(html).toContain('data-media-mode="screens"');
  expect(html).toContain("data-media-dialog");
  expect(html).toContain('data-media-panel="screens"');
  expect(html).toContain('aria-labelledby="media-tab-screens"');
  expect(html).toContain("/venta/multimedia-3d-norexos.png");
  expect(html).toContain('data-src="/venta/media/recorrido-3d.webm"');
  expect(html).toMatch(
    /<img\s+class="dashboard-image"\s+src="\/venta\/dashboard-demo-2880\.svg"/,
  );
  expect(html).toMatch(
    /srcset="\s*\/venta\/dashboard-demo-2880\.svg 2x,\s*\/venta\/dashboard-demo-2880\.svg 3x\s*"/,
  );
  expect(html).toContain('width="2880"');
  expect(html).toContain('height="1800"');
  expect(html).toContain(
    'alt="Captura del tablero de Norexos con datos de demostración"',
  );
  expect(html).not.toMatch(
    /<style\b|\sstyle\s*=|\son(?:click|load|error)\s*=/i,
  );
  const scripts = [...html.matchAll(/<script\b[^>]*>/gi)].map(([tag]) => tag);
  expect(scripts).toHaveLength(6);
  for (const tag of scripts)
    expect(tag).toMatch(/\ssrc="\/venta\/[a-z0-9-]+\.js"/);
  const dashboard = readFileSync(
    "apps/web/public/venta/dashboard-demo-2880.svg",
    "utf8",
  );
  expect(dashboard).toContain('width="2880"');
  expect(dashboard).toContain("RD$48,350");
  expect(dashboard).toContain(">37<");
  expect(dashboard).toContain(">3<");
  expect(dashboard).toContain(">4<");
  for (const file of [
    "media/caja-demo.png",
    "media/resumen-demo.png",
    "media/recorrido-3d.webm",
  ]) {
    expect(
      readFileSync(`apps/web/public/venta/${file}`).length,
    ).toBeGreaterThan(1000);
  }
  for (const file of ["og.png"]) {
    const image = readFileSync(`apps/web/public/venta/${file}`);
    expect(image.length).toBeGreaterThan(1000);
    if (file.endsWith(".png")) {
      expect(image.subarray(0, 8).toString("hex")).toBe("89504e470d0a1a0a");
      expect(image.readUInt32BE(16)).toBe(1200);
      expect(image.readUInt32BE(20)).toBe(630);
    }
  }
});

it("carga el parallax desde archivo externo y respeta reducir movimiento", () => {
  const motion = readFileSync("apps/web/public/venta/movimiento-3d.js", "utf8");
  const multimedia = readFileSync(
    "apps/web/public/venta/multimedia.js",
    "utf8",
  );
  const css = readFileSync("apps/web/public/venta/venta.css", "utf8");
  expect(html).toContain(
    '<script src="/venta/movimiento-3d.js" defer></script>',
  );
  expect(html).toContain('<script src="/venta/multimedia.js" defer></script>');
  expect(motion).toContain("prefers-reduced-motion: reduce");
  expect(motion).toContain("requestAnimationFrame");
  expect(motion).toContain("is-hero-visible");
  expect(motion).not.toMatch(/three\.js|import\s/m);
  expect(multimedia).toContain('event.key === "ArrowRight"');
  expect(multimedia).toContain('event.key === "ArrowLeft"');
  expect(css).toContain(".browser-frame--3d");
  expect(css).toContain(".whatsapp-float.is-hero-visible");
  expect(css).toContain(".media-dialog");
  expect(css).toContain("@media (prefers-reduced-motion: reduce)");
});

it("sirve la portada comercial fuera del fallback de la SPA", () => {
  expect(nginx).toContain("location = /venta {");
  expect(nginx).toContain("try_files /venta/index.html =404;");
  expect(nginx).toContain("location = /venta/ {");
  expect(nginx.match(/try_files \/venta\/index\.html =404;/g)).toHaveLength(2);
});
