// N1-023 (preflight, sintético): vitrina de macgen.store detrás de
// PUBLIC_STOREFRONT_ENABLED. Basado en la prueba HTTP de bf876a9e (N1-006).
import { createRequire } from "node:module";
import { afterEach, describe, expect, it, vi } from "vitest";
import { leerFeed } from "../apps/tienda/src/catalogo-vivo-politica";
import { corsOptionsFor } from "../apps/api/src/cors-origin";
import {
  PublicCatalogController,
  PublicRateLimitGuard,
} from "../apps/api/src/public-catalog";

vi.mock("../apps/api/src/monitoring", () => ({
  captureApiException: () => undefined,
  initializeApiMonitoring: () => false,
}));

const FORBIDDEN = [
  "quantity",
  "stock",
  "lots",
  "cost",
  "costAvg",
  "wholesalePrice",
  "supplierId",
  "minStock",
  "maxStock",
  "branchId",
  "barcode",
  "sku",
];
const keysDeep = (v: unknown, out = new Set<string>()): Set<string> => {
  if (Array.isArray(v)) v.forEach((x) => keysDeep(x, out));
  else if (v && typeof v === "object")
    for (const [k, x] of Object.entries(v)) {
      out.add(k);
      keysDeep(x, out);
    }
  return out;
};
const variant = (id: string, price: string, stock: number) => ({
  id,
  sku: "SKU-INTERNO-" + id,
  attributes: { sabor: "Vainilla" },
  price,
  stock,
  costAvg: "1",
  wholesalePrice: "2",
  barcode: "7",
  lots: [],
});
// Filas sintéticas con campos prohibidos «colados», como si cambiara el select.
const ROWS = [
  {
    id: "aaaaaaaa-0000-4000-8000-000000000001",
    name: "Proteína Sintética",
    sku: "P-INTERNO",
    brand: "Marca",
    description: "Texto",
    imageUrl: null,
    costAvg: "900",
    minStock: 5,
    category: { name: "Suplementos", requiresExpiry: false },
    variants: [
      variant("v-pocas", "2500.00", 2),
      variant("v-mucho", "2600.00", 40),
      variant("v-agotado", "2700.00", 0),
      variant("v-cero", "0.00", 10),
    ],
  },
  {
    id: "aaaaaaaa-0000-4000-8000-000000000002",
    name: "Alta A Cero",
    brand: "Marca",
    description: "",
    imageUrl: null,
    category: { name: "Suplementos", requiresExpiry: false },
    variants: [variant("v-solo-cero", "0.00", 10)],
  },
];

async function startApp() {
  const requireApi = createRequire(
    new URL("../apps/api/package.json", import.meta.url),
  );
  const { Module } = requireApi("@nestjs/common");
  const { NestFactory } = requireApi("@nestjs/core");
  const { Database, ApiExceptionFilter } =
    await import("../apps/api/src/common");
  class VitrinaModule {}
  Module({
    controllers: [PublicCatalogController],
    providers: [
      {
        provide: Database,
        useValue: { product: { findMany: async () => ROWS } },
      },
      PublicRateLimitGuard,
    ],
  })(VitrinaModule);
  const app = await NestFactory.create(VitrinaModule, { logger: false });
  app.setGlobalPrefix("api");
  app.useGlobalFilters(new ApiExceptionFilter());
  app.enableCors(
    (
      req: { originalUrl?: string; url?: string },
      done: (error: null, options: unknown) => void,
    ) =>
      done(
        null,
        corsOptionsFor(
          req.originalUrl ?? req.url,
          "https://pos.example",
          "production",
        ),
      ),
  );
  await app.listen(0, "127.0.0.1");
  const base = (await app.getUrl()) + "/api/public/catalog";
  return { app, base, url: base + "/storefront" };
}

afterEach(() => vi.unstubAllEnvs());

describe("N1-023 · vitrina apagada por defecto", () => {
  it("sin la variable responde 404 y no da CORS a macgen.store", async () => {
    vi.stubEnv("PUBLIC_STOREFRONT_ENABLED", "");
    vi.stubEnv("PUBLIC_CATALOG_ORIGINS", "");
    const { app, url } = await startApp();
    try {
      for (const flag of ["", "1", "true", "off"]) {
        vi.stubEnv("PUBLIC_STOREFRONT_ENABLED", flag);
        const r = await fetch(url, {
          headers: { origin: "https://macgen.store" },
        });
        expect(r.status, flag).toBe(404);
        expect(r.headers.get("access-control-allow-origin")).toBeNull();
        await r.text();
      }
      // El CORS del POS para esa ruta queda exactamente como hoy.
      expect(
        corsOptionsFor(
          "/api/public/catalog/storefront",
          "https://pos.example",
          "production",
        ),
      ).toMatchObject({ origin: "https://pos.example", credentials: true });
    } finally {
      await app.close();
    }
  });
});

describe("N1-023 · vitrina encendida (solo pruebas)", () => {
  it("lista blanca, sin cantidades, sin precio 0 y CORS de dos orígenes", async () => {
    vi.stubEnv("PUBLIC_STOREFRONT_ENABLED", "on");
    vi.stubEnv("PUBLIC_CATALOG_ORIGINS", "https://legacy.example");
    vi.stubEnv("PUBLIC_CATALOG_TEXT_FILTER", "");
    const { app, base, url } = await startApp();
    try {
      for (const origin of [
        "https://macgen.store",
        "https://www.macgen.store",
      ]) {
        const r = await fetch(url, { headers: { origin } });
        expect(r.status).toBe(200);
        expect(r.headers.get("access-control-allow-origin")).toBe(origin);
        expect(r.headers.get("access-control-allow-credentials")).toBeNull();
        expect(r.headers.get("vary")).toContain("Origin");
        expect(r.headers.get("etag")).toBeTruthy();
        expect(r.headers.get("cache-control")).toContain("public");
        const body = await r.json();
        for (const bad of FORBIDDEN)
          expect(keysDeep(body).has(bad), bad).toBe(false);
        expect(JSON.stringify(body)).not.toContain("INTERNO");
        // Lo que sirve la API es lo que acepta la política de la tienda.
        expect(leerFeed(body)).not.toBeNull();
        // La ficha solo con precio 0 no sale; la variante a 0 tampoco.
        expect(body.items).toHaveLength(1);
        const vs = body.items[0].variants;
        expect(vs.map((v: { id: string }) => v.id)).toEqual([
          "v-pocas",
          "v-mucho",
          "v-agotado",
        ]);
        // «pocas» no se distingue de «disponible».
        expect(vs.map((v: { availability: string }) => v.availability)).toEqual(
          ["disponible", "disponible", "agotado"],
        );
        expect(Object.keys(vs[0]).sort()).toEqual(
          ["attributes", "availability", "id", "label", "price"].sort(),
        );
      }
      const tag = (
        await fetch(url, { headers: { origin: "https://macgen.store" } })
      ).headers.get("etag")!;
      const nm = await fetch(url, {
        headers: { origin: "https://macgen.store", "if-none-match": tag },
      });
      expect(nm.status).toBe(304);
      expect(nm.headers.get("access-control-allow-origin")).toBe(
        "https://macgen.store",
      );
      for (const origin of [
        "https://pos.example",
        "https://legacy.example",
        "null",
        "http://macgen.store",
        "https://macgen.store:444",
        "https://macgen.store.example",
        "https://macgen.store/",
        "https://evil.example",
      ]) {
        const denied = await fetch(url, { headers: { origin } });
        expect(
          denied.headers.get("access-control-allow-origin"),
          origin,
        ).toBeNull();
        expect(
          denied.headers.get("access-control-allow-credentials"),
          origin,
        ).toBeNull();
        await denied.text();
      }
      const preflight = await fetch(url, {
        method: "OPTIONS",
        headers: {
          origin: "https://macgen.store",
          "access-control-request-method": "POST",
        },
      });
      expect(preflight.headers.get("access-control-allow-origin")).toBeNull();
      // La ruta vieja no cambia (sigue con su propia lista y su quantity).
      const legacy = await fetch(base, {
        headers: { origin: "https://legacy.example" },
      });
      expect(legacy.headers.get("access-control-allow-origin")).toBe(
        "https://legacy.example",
      );
      expect((await legacy.json()).items[0].variants[0].quantity).toBe(2);
      // Sin filtro de textos internos, no se sirve a la tienda.
      vi.stubEnv("PUBLIC_CATALOG_TEXT_FILTER", "off");
      const closed = await fetch(url, {
        headers: { origin: "https://macgen.store" },
      });
      expect(closed.status).toBe(503);
    } finally {
      await app.close();
    }
  });
});
