import { readFileSync } from "node:fs";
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

it("marca Pro como Más popular y explica el pago en tres pasos", () => {
  const pro = html.slice(
    html.indexOf('<article class="plan-card featured">'),
    html.indexOf(
      "</article>",
      html.indexOf('<article class="plan-card featured">'),
    ),
  );
  expect(pro).toContain("Más popular");
  expect(pro).toContain('data-en="Most popular"');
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
