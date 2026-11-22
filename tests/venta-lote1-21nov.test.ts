import { existsSync, readFileSync, statSync } from "node:fs";
import { expect, it } from "vitest";

const html = readFileSync("apps/web/public/venta/index.html", "utf8");
const structuredData = readFileSync(
  "apps/web/public/venta/datos-estructurados.js",
  "utf8",
);

it("presenta el recorrido comercial del lote 1 en español e inglés", () => {
  expect(html).toContain('id="como-funciona"');
  expect(html.match(/class="step-card"/g)).toHaveLength(3);
  expect(html).toContain('id="preguntas"');
  expect(html.match(/<details/g)).toHaveLength(5);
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

it("usa una captura real de demostración y recursos del mismo origen sin código en línea", () => {
  expect(html).toContain('href="/venta/venta.css"');
  expect(html).toMatch(
    /<img\s+class="dashboard-image"\s+src="\/venta\/dashboard-demo-1x\.webp"/,
  );
  expect(html).toContain(
    'alt="Captura del tablero de Norexos con datos ficticios de demostración"',
  );
  expect(html).not.toMatch(
    /<style\b|\sstyle\s*=|\son(?:click|load|error)\s*=/i,
  );
  const scripts = [...html.matchAll(/<script\b[^>]*>/gi)].map(([tag]) => tag);
  expect(scripts.length).toBeGreaterThanOrEqual(5);
  for (const tag of scripts)
    expect(tag).toMatch(/\ssrc="\/venta\/[a-z0-9-]+\.js"/);
  for (const file of ["dashboard-demo-3x.webp", "og.png"]) {
    const image = readFileSync(`apps/web/public/venta/${file}`);
    expect(image.length).toBeGreaterThan(1000);
    if (file.endsWith(".png")) {
      expect(image.subarray(0, 8).toString("hex")).toBe("89504e470d0a1a0a");
      expect(image.readUInt32BE(16)).toBe(1200);
      expect(image.readUInt32BE(20)).toBe(630);
    } else {
      expect(image.subarray(0, 4).toString("ascii")).toBe("RIFF");
      expect(image.subarray(8, 12).toString("ascii")).toBe("WEBP");
    }
  }
});

it("sirve el tablero HD con srcset 1x, 2x y 3x", () => {
  expect(html).toContain('src="/venta/dashboard-demo-1x.webp"');
  expect(html).toMatch(/\/venta\/dashboard-demo-2x\.webp\s+(?:2x|1920w)/);
  expect(html).toMatch(/\/venta\/dashboard-demo-3x\.webp\s+(?:3x|2880w)/);
  expect(html).toContain('sizes="');
  expect(html).toContain('width="960"');
  expect(html).toContain('height="600"');
  for (const scale of ["1x", "2x", "3x"]) {
    const path = `apps/web/public/venta/dashboard-demo-${scale}.webp`;
    expect(existsSync(path)).toBe(true);
    expect(statSync(path).size).toBeGreaterThan(1_000);
  }
});

it("presenta la maqueta 3D con reflejo, sombra y parallax externo", () => {
  const css = readFileSync("apps/web/public/venta/venta.css", "utf8");
  const motion = readFileSync("apps/web/public/venta/movimiento-3d.js", "utf8");
  expect(html).toContain('class="hero-device"');
  expect(html).toContain('class="device-reflection"');
  expect(css).toMatch(/\.hero-device\s*\{[^}]*transform-style:\s*preserve-3d/s);
  expect(css).toMatch(/\.device-reflection\s*\{[^}]*transform:/s);
  expect(motion).toContain("pointermove");
  expect(motion).toContain("--device-rotate-x");
  expect(motion).toContain("prefers-reduced-motion: reduce");
  expect(motion).toContain(
    "/* global document, window, IntersectionObserver */",
  );
  expect(html).not.toMatch(/<script\b(?![^>]*\bsrc=)/i);
});

it("muestra los datos ficticios pedidos sin afirmar cifras de clientes", () => {
  for (const value of [
    "RD$48,350",
    "37 facturas",
    "3 cajas abiertas",
    "4 alertas de inventario",
  ])
    expect(html).toContain(value);
  expect(html).toContain("Datos ficticios para demostración");
});

it("aplica profundidad ligera a los cuatro mini visuales y difiere lo no crítico", () => {
  const css = readFileSync("apps/web/public/venta/venta.css", "utf8");
  expect(html.match(/class="visual-3d/g)).toHaveLength(4);
  expect(css).toMatch(/\.visual-3d\s*\{[^}]*transform-style:\s*preserve-3d/s);
  expect(css).toContain("translateZ(");
  expect(html).toContain('loading="lazy"');
  expect(html).toContain('decoding="async"');
});

it("mantiene livianos los recursos iniciales de presentación", () => {
  const critical = [
    "apps/web/public/venta/index.html",
    "apps/web/public/venta/venta.css",
    "apps/web/public/venta/revelado.js",
    "apps/web/public/venta/movimiento-3d.js",
    "apps/web/public/venta/idioma.js",
    "apps/web/public/venta/whatsapp.js",
    "apps/web/public/venta/datos-estructurados.js",
    "apps/web/public/venta/dashboard-demo-1x.webp",
  ];
  const bytes = critical.reduce(
    (total, path) => total + statSync(path).size,
    0,
  );
  expect(bytes).toBeLessThanOrEqual(600 * 1024);
});
