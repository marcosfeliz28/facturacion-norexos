// Revisión de la portada a 375 y 768 px: sin scroll horizontal y con gutter de 1 rem.
// Las etiquetas aria de los botones de plan cambian con el idioma.
import { readFileSync } from "node:fs";
import { expect, it } from "vitest";

const css = readFileSync("apps/web/public/venta/venta.css", "utf8");
const html = readFileSync("apps/web/public/venta/index.html", "utf8");

it("la portada conserva el gutter y el ancho mínimo para 375 px", () => {
  expect(css).toMatch(/width:\s*min\(70rem,\s*calc\(100% - 2rem\)\)/);
  expect(css).toMatch(/body\s*\{\s*min-width:\s*20rem/);
  // El override del rediseño conserva al menos 1 rem a cada lado en móvil.
  expect(css).toMatch(/@media \(max-width: 620px\)\s*\{\s*\.container\s*\{\s*width:\s*calc\(100% - 36px\)/);
  expect(html).toContain('href="/venta/venta.css"');
  expect(html).toMatch(/<meta name="viewport" content="width=device-width/);
});

it("las etiquetas aria de los botones de plan tienen su versión en inglés", () => {
  const planes = html.match(/aria-label="Probar gratis el plan [^"]+"/g) ?? [];
  expect(planes).toHaveLength(4);
  for (const plan of planes) {
    const nombre = plan.match(/plan ([^"]+)"/)?.[1];
    expect(html).toContain(`data-aria-es="Probar gratis el plan ${nombre}"`);
    expect(html).toMatch(
      new RegExp(`data-aria-en="Try the ${nombre} plan for free"`),
    );
  }
});
