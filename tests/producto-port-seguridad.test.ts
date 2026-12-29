import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

// Arreglo de seguridad de la auditoría del 18-dic, portado al producto
// (contrato de código; el reúso del token se prueba con PostgreSQL en
// product-route-auth-void-postgres.test.ts).
const src = (path: string) => readFileSync(path, "utf8");

describe("seguridad portada (17e7743c)", () => {
  it("Nginx pone COOP same-origin y oculta el de la API para no duplicarlo", () => {
    expect(src("deploy/render/security-headers.conf")).toMatch(
      /add_header Cross-Origin-Opener-Policy "same-origin" always;/,
    );
    expect(
      src("deploy/render/nginx.conf.template").match(
        /proxy_hide_header Cross-Origin-Opener-Policy;/g,
      )?.length,
    ).toBeGreaterThanOrEqual(2);
  });
  it("la API responde no-store por defecto, antes de las rutas", () => {
    const main = src("apps/api/src/main.ts");
    const noStore = main.indexOf('res.setHeader("Cache-Control", "no-store")');
    expect(noStore).toBeGreaterThan(main.indexOf("app.use(helmet())"));
    expect(noStore).toBeLessThan(main.indexOf("app.use(cookieParser())"));
  });
  it("los nombres de usuario y de categoría de gasto tienen tope", () => {
    const admin = src("apps/api/src/admin.ts");
    expect(admin).toMatch(/name: z\.string\(\)\.trim\(\)\.min\(2\)\.max\(80\)/);
    // Ningún nombre queda sin tope.
    expect(admin).not.toMatch(/name: z\.string\(\)\.min\(2\)[,)\n]/);
  });
  it("el reúso del token borra las cookies con el nombre del producto", () => {
    const auth = src("apps/api/src/auth.ts");
    expect(auth).not.toMatch(/clearCookie\("fitstore_refresh"/);
  });
});
