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

it("distingue la prueba de 7 días del piloto acompañado de 60 días", () => {
  expect(html).toMatch(/7 días/);
  expect(html).toMatch(/60 días/);
  expect(html).toContain('id="piloto"');
  expect(html).toContain('data-en="60-day guided pilot"');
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
