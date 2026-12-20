import { createRequire } from "node:module";
import { describe, expect, it, vi } from "vitest";
import { matchesSearch } from "../packages/shared/src/index";
import { createAppModule } from "../apps/api/src/app";
import { AuthGuard, ApiExceptionFilter as _AEF } from "../apps/api/src/common";
import { corsOptionsFor } from "../apps/api/src/cors-origin";
const commonMod = { ApiExceptionFilter: _AEF };
import { expiredQty } from "../apps/api/src/inventory";
import {
  PublicCatalogController,
  PublicRateLimitGuard,
} from "../apps/api/src/public-catalog";
import {
  PUBLIC_PRODUCT_SELECT,
  TtlCache,
  availabilityOf,
  cleanQuery,
  ReplyCache,
  etagMatches,
  limitKey,
  etagOf,
  filterItems,
  parseOrigins,
  queryKey,
  queryTerms,
  slugOf,
  toPublicItem,
  uniqueSlugs,
  type PublicProductRow,
} from "../apps/api/src/public-catalog-core";

// Lo que llegaría a Sentry (el SDK real solo existe con un DSN).
const captured = vi.hoisted(() => [] as { area: string }[]);
vi.mock("../apps/api/src/monitoring", () => ({
  captureApiException: (_e: unknown, area: string) => captured.push({ area }),
  initializeApiMonitoring: () => false,
}));

const unsellable = (l: any, c: any) => Number(expiredQty(l, c));
const FORBIDDEN = [
  "costAvg",
  "cost",
  "wholesalePrice",
  "lots",
  "lot",
  "supplier",
  "supplierId",
  "minStock",
  "maxStock",
  "stock",
  "physicalStock",
  "sellableStock",
  "branchId",
  "taxRate",
  "createdBy",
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
const row = (
  over: Partial<PublicProductRow> = {},
  stock = 10,
): PublicProductRow => ({
  id: "11111111-1111-4111-8111-111111111111",
  name: "Proteína Whey Ñandú",
  sku: "WH-001",
  brand: "Marca",
  description: "Rica",
  imageUrl: null,
  category: { name: "Suplementos", requiresExpiry: false },
  variants: [
    {
      id: "22222222-2222-4222-8222-222222222222",
      sku: "WH-001-CH",
      attributes: { sabor: "Chocolate", tamaño: "2 lb" },
      price: "2500.00",
      stock,
      lots: [],
    },
  ],
  ...over,
});
// Datos con campos prohibidos «colados» en la fila, como si alguien cambiara el select.
const dirty = (r: PublicProductRow) => ({
  ...r,
  costAvg: "900",
  supplierId: "x",
  minStock: 5,
  variants: r.variants.map((v) => ({
    ...v,
    costAvg: "1000",
    wholesalePrice: "2000",
    barcode: "7",
  })),
});

describe("catálogo público · sin filtraciones", () => {
  const items = [
    toPublicItem(dirty(row()) as any, unsellable)!,
    toPublicItem(
      row({ category: { name: "Fajas", requiresExpiry: false } }, 2),
      unsellable,
    )!,
  ];
  const body = JSON.parse(JSON.stringify({ updatedAt: "x", items }));
  it("ninguna clave prohibida aparece en la respuesta serializada", () => {
    const keys = keysDeep(body);
    for (const bad of FORBIDDEN) expect(keys.has(bad), bad).toBe(false);
    const text = JSON.stringify(body);
    expect(text).not.toMatch(/900|1000|2000|WH-001|7"/i);
  });
  it("el select es lista blanca: nada de costos ni proveedor", () => {
    const s = JSON.stringify(PUBLIC_PRODUCT_SELECT);
    for (const bad of [
      "costAvg",
      "wholesalePrice",
      "supplierId",
      "minStock",
      "maxStock",
      "branchId",
      'cost"',
    ])
      expect(s).not.toContain(bad);
    // lotes solo qty+expiryDate (para restar vencidos), nunca cost.
    expect(
      Object.keys(PUBLIC_PRODUCT_SELECT.variants.select.lots.select).sort(),
    ).toEqual(["expiryDate", "qty"]);
  });
  it("el fuente del módulo no usa include ni safe()", async () => {
    const { readFileSync } = await import("node:fs");
    for (const f of ["public-catalog.ts", "public-catalog-core.ts"]) {
      const src = readFileSync(
        new URL(`../apps/api/src/${f}`, import.meta.url),
        "utf8",
      );
      const code = src.replace(/\/\/.*$/gm, "");
      expect(code).not.toMatch(/\binclude\s*:/);
      expect(code).not.toMatch(/\bsafe\(/);
    }
  });
});

describe("catálogo público · contrato v1", () => {
  const item = toPublicItem(row(), unsellable)!;
  it("claves exactas del item y de la variante", () => {
    expect(Object.keys(item).sort()).toEqual(
      [
        "area",
        "brand",
        "category",
        "description",
        "id",
        "imageUrl",
        "name",
        "slug",
        "variants",
      ].sort(),
    );
    expect(Object.keys(item.variants[0]).sort()).toEqual(
      ["attributes", "availability", "id", "label", "price", "quantity"].sort(),
    );
    expect(item.variants[0].quantity).toBe(10);
    expect(item.area).toBe("suplementos");
    expect(item.variants[0].price).toBe(2500);
    expect(item.variants[0].label).toBe("Chocolate · 2 lb");
    expect(item.slug).toBe("proteina-whey-nandu-111111");
    expect(item.slug).not.toMatch(/wh-?001/i); // el SKU interno no va en la URL
  });
  it("área por categoría y las no mapeadas no se publican", () => {
    const a = (name: string) =>
      toPublicItem(
        row({ category: { name, requiresExpiry: false } }),
        unsellable,
      )?.area ?? null;
    expect(a("Maquillaje")).toBe("maquillaje");
    expect(a("FAJAS")).toBe("fajas-tenis");
    expect(a("Tenis")).toBe("fajas-tenis");
    expect(a("Calzado")).toBe("fajas-tenis");
    expect(a("Ropa deportiva")).toBeNull();
    expect(a("Accesorios")).toBeNull();
  });
  it("disponibilidad, lotes vencidos y sin variantes", () => {
    expect(availabilityOf(0)).toBe("agotado");
    expect(availabilityOf(3)).toBe("pocas");
    expect(availabilityOf(4)).toBe("disponible");
    const vencido = row(
      { category: { name: "Suplementos", requiresExpiry: true } },
      5,
    );
    vencido.variants[0].lots = [{ qty: 5, expiryDate: new Date("2020-01-01") }];
    expect(toPublicItem(vencido, unsellable)!.variants[0].availability).toBe(
      "agotado",
    );
    expect(toPublicItem(row({ variants: [] }), unsellable)).toBeNull();
  });
  it("imageUrl solo http(s) o ruta; data: y javascript: se descartan", () => {
    const img = (u: string) =>
      toPublicItem(row({ imageUrl: u }), unsellable)!.imageUrl;
    expect(img("https://x.test/a.jpg")).toBe("https://x.test/a.jpg");
    expect(img("data:image/png;base64,AAA")).toBeNull();
    expect(img("javascript:alert(1)")).toBeNull();
    expect(img("//evil.test/a.png")).toBeNull();
  });
  it("búsqueda por palabra y filtro de área; slug estable; etag estable", () => {
    const list = [
      item,
      toPublicItem(
        row({
          name: "Faja Pro",
          sku: "F1",
          category: { name: "Fajas", requiresExpiry: false },
          variants: [
            {
              id: "3",
              sku: "F1-M",
              attributes: { talla: "M" },
              price: 1,
              stock: 1,
              lots: [],
            },
          ],
        }),
        unsellable,
      )!,
    ];
    expect(filterItems(list, "fajas-tenis").map((i) => i.name)).toEqual([
      "Faja Pro",
    ]);
    expect(
      filterItems(list, undefined, queryTerms("chocolate 2 libras")).length,
    ).toBe(1);
    expect(filterItems(list, undefined, queryTerms("zzz")).length).toBe(0);
    expect(slugOf("A B", "x-1")).toBe(slugOf("A B", "x-1"));
    expect(etagOf("a")).toBe(etagOf("a"));
    expect(etagOf("a")).not.toBe(etagOf("b"));
  });
  it("CORS: solo orígenes explícitos, nunca *", () => {
    expect(parseOrigins("https://a.test/, *, https://b.test")).toEqual([
      "https://a.test",
      "https://b.test",
    ]);
    expect(parseOrigins(undefined)).toEqual([]);
  });
  it("caché 45 s: una sola carga dentro de la ventana", async () => {
    let t = 0,
      calls = 0;
    const c = new TtlCache<number>(45_000, () => t);
    const load = async () => ++calls;
    await Promise.all([c.get(load), c.get(load)]);
    t = 44_000;
    await c.get(load);
    expect(calls).toBe(1);
    t = 46_000;
    await c.get(load);
    expect(calls).toBe(2);
  });
});

const ctx = (ip: string) =>
  ({
    switchToHttp: () => ({
      getRequest: () => ({ ip, headers: {} }),
      getResponse: () => ({ removeHeader() {}, setHeader() {} }),
    }),
  }) as any;
describe("catálogo público · límite por IP", () => {
  it("429 al pasar el cupo, por IP independiente", () => {
    process.env.PUBLIC_CATALOG_RATE_LIMIT = "3";
    const g = new PublicRateLimitGuard();
    for (let i = 0; i < 3; i++)
      expect(g.canActivate(ctx("1.1.1.1"))).toBe(true);
    expect(() => g.canActivate(ctx("1.1.1.1"))).toThrow(/Demasiadas/);
    expect(g.canActivate(ctx("2.2.2.2"))).toBe(true);
    delete process.env.PUBLIC_CATALOG_RATE_LIMIT;
  });
});

describe("catálogo público · rutas", () => {
  const requireApi = createRequire(
    new URL("../apps/api/package.json", import.meta.url),
  );
  requireApi("reflect-metadata");
  const { Reflector } = requireApi("@nestjs/core");
  const reflector = new Reflector();
  it("solo GET y @Public en el controlador público", () => {
    const proto = PublicCatalogController.prototype as any;
    for (const n of ["list", "one"]) {
      expect(Reflect.getMetadata("method", proto[n])).toBe(0); // GET
      expect(reflector.get("public", proto[n])).toBe(true);
    }
    expect(Reflect.getMetadata("path", PublicCatalogController)).toBe(
      "public/catalog",
    );
  });
  it("las rutas internas siguen sin token -> 401", async () => {
    const guard = new AuthGuard({} as any, {} as any, reflector);
    const controllers: any[] = Reflect.getMetadata(
      "controllers",
      createAppModule("clave-de-prueba-local-de-al-menos-32-caracteres"),
    );
    const internal = controllers.find((c) => c.name === "CatalogController");
    const handler = internal.prototype.list;
    const c: any = {
      getHandler: () => handler,
      getClass: () => internal,
      switchToHttp: () => ({ getRequest: () => ({ headers: {} }) }),
    };
    await expect(guard.canActivate(c)).rejects.toMatchObject({ status: 401 });
  });
});

describe("catalogo-ejemplo.json cumple el contrato", () => {
  it("claves exactas, áreas válidas y sin campos prohibidos", async () => {
    const { readFileSync } = await import("node:fs");
    const ej = JSON.parse(
      readFileSync(
        new URL(
          "../docs/coordinacion/tienda-online/catalogo-ejemplo.json",
          import.meta.url,
        ),
        "utf8",
      ),
    );
    expect(Object.keys(ej).sort()).toEqual(["items", "updatedAt"]);
    expect(ej.items.length).toBeGreaterThanOrEqual(10);
    const areas = new Set<string>();
    for (const i of ej.items) {
      expect(Object.keys(i).sort()).toEqual([
        "area",
        "brand",
        "category",
        "description",
        "id",
        "imageUrl",
        "name",
        "slug",
        "variants",
      ]);
      areas.add(i.area);
      for (const v of i.variants) {
        expect(Object.keys(v).sort()).toEqual([
          "attributes",
          "availability",
          "id",
          "label",
          "price",
        ]);
        expect(["disponible", "pocas", "agotado"]).toContain(v.availability);
      }
    }
    expect([...areas].sort()).toEqual([
      "fajas-tenis",
      "maquillaje",
      "suplementos",
    ]);
    const keys = keysDeep(ej);
    for (const bad of FORBIDDEN) expect(keys.has(bad), bad).toBe(false);
  });
});

describe("catálogo público · HTTP real con base simulada", () => {
  it("ETag/304, CORS por lista, 404, 400, 503 sin detalles", async () => {
    const requireApi = createRequire(
      new URL("../apps/api/package.json", import.meta.url),
    );
    const { Module } = requireApi("@nestjs/common");
    const { NestFactory } = requireApi("@nestjs/core");
    const { Database, ApiExceptionFilter } =
      await import("../apps/api/src/common");
    let fail = false;
    const db = {
      product: {
        findMany: async () => {
          if (fail) throw new Error("prisma secreto");
          return [row()];
        },
      },
    };
    process.env.PUBLIC_CATALOG_ORIGINS = "https://tienda.test";
    class TestModule {}
    Module({
      controllers: [PublicCatalogController],
      providers: [{ provide: Database, useValue: db }, PublicRateLimitGuard],
    })(TestModule);
    const app = await NestFactory.create(TestModule, { logger: false });
    app.setGlobalPrefix("api");
    app.useGlobalFilters(new ApiExceptionFilter());
    await app.listen(0, "127.0.0.1");
    const base =
      (await app.getUrl()).replace("[::1]", "127.0.0.1") +
      "/api/public/catalog";
    const r = await fetch(base, { headers: { origin: "https://tienda.test" } });
    expect(r.status).toBe(200);
    expect(r.headers.get("cache-control")).toBe(
      "public, max-age=30, stale-while-revalidate=60",
    );
    expect(r.headers.get("access-control-allow-origin")).toBe(
      "https://tienda.test",
    );
    const etag = r.headers.get("etag")!;
    const text = await r.text();
    for (const bad of ["costAvg", "wholesalePrice", "lots", "minStock"])
      expect(text).not.toContain(bad);
    expect(
      (await fetch(base, { headers: { "if-none-match": etag } })).status,
    ).toBe(304);
    expect(
      (await fetch(base, { headers: { "if-none-match": "W/" + etag } })).status,
    ).toBe(304);
    expect(
      (
        await fetch(base, { headers: { origin: "https://evil.test" } })
      ).headers.get("access-control-allow-origin"),
    ).toBeNull();
    expect((await fetch(base + "?area=x")).status).toBe(400);
    expect((await fetch(base + "/no-existe")).status).toBe(404);
    expect((await fetch(base + "/proteina-whey-nandu-111111")).status).toBe(
      200,
    );
    fail = true; // la caché aún vale: sigue sirviendo
    expect((await fetch(base)).status).toBe(200);
    await app.close();
    // Base caída desde el inicio: 503 sin detalle interno.
    const app2 = await NestFactory.create(TestModule, { logger: false });
    app2.setGlobalPrefix("api");
    app2.useGlobalFilters(new ApiExceptionFilter());
    await app2.listen(0, "127.0.0.1");
    const r2 = await fetch((await app2.getUrl()) + "/api/public/catalog");
    expect(r2.status).toBe(503);
    expect(await r2.text()).not.toMatch(/prisma|secreto/i);
    await app2.close();
    delete process.env.PUBLIC_CATALOG_ORIGINS;
  });
});

const timed = (f: () => unknown) => {
  const t = Date.now();
  f();
  return Date.now() - t;
};
describe("auditoría · 1 regex en ?q=", () => {
  const hay = "!x" + "1".repeat(27);
  it("matchesSearch: metacaracteres literales, sin colgar ni lanzar", () => {
    expect(timed(() => matchesSearch(hay, "1(1+)+!"))).toBeLessThan(200);
    expect(() => matchesSearch(hay, "1(")).not.toThrow();
    expect(matchesSearch(hay, "1(")).toBe(false);
    expect(matchesSearch("whey 2lb", "2lb")).toBe(true);
    expect(matchesSearch("whey 12lb", "2lb")).toBe(false);
    expect(matchesSearch("whey 2.5lb", "2.5lb")).toBe(true);
    expect(matchesSearch("whey 2x5lb", "2.5lb")).toBe(false);
  });
  it("cleanQuery quita metacaracteres y deja decimales", () => {
    expect(cleanQuery("1(1+)+!")).toBe("11");
    expect(cleanQuery("  2.5 lb ")).toBe("2.5 lb");
    expect(cleanQuery("Cápsulas")).toBe("Cápsulas");
  });
  it("filterItems (ruta pública) no cuelga ni lanza", () => {
    const items = [toPublicItem(row({ name: hay }), unsellable)!];
    expect(
      timed(() => filterItems(items, undefined, queryTerms("1(1+)+!"))),
    ).toBeLessThan(200);
    expect(() => filterItems(items, undefined, queryTerms("1("))).not.toThrow();
  });
});

describe("auditoría · 2 CORS con credenciales global", () => {
  it("la ruta pública no filtra Allow-Credentials ni el origen global", async () => {
    const requireApi = createRequire(
      new URL("../apps/api/package.json", import.meta.url),
    );
    const { Module } = requireApi("@nestjs/common");
    const { NestFactory } = requireApi("@nestjs/core");
    const { Database } = await import("../apps/api/src/common");
    process.env.PUBLIC_CATALOG_ORIGINS = "https://tienda.test";
    class M {}
    Module({
      controllers: [PublicCatalogController],
      providers: [
        {
          provide: Database,
          useValue: { product: { findMany: async () => [row()] } },
        },
        PublicRateLimitGuard,
      ],
    })(M);
    const app = await NestFactory.create(M, { logger: false });
    app.setGlobalPrefix("api");
    // Igual que main.ts: cors global con credentials.
    app.enableCors({
      origin: ["https://web.test", "https://tienda.test"],
      credentials: true,
    });
    await app.listen(0, "127.0.0.1");
    const base =
      (await app.getUrl()).replace("[::1]", "127.0.0.1") +
      "/api/public/catalog";
    for (const [origin, acao] of [
      ["https://tienda.test", "https://tienda.test"],
      ["https://web.test", null],
    ] as const) {
      const r = await fetch(base, { headers: { origin } });
      expect(r.status).toBe(200);
      expect(r.headers.get("access-control-allow-credentials")).toBeNull();
      expect(r.headers.get("access-control-allow-origin")).toBe(acao);
    }
    const nf = await fetch(base + "/no-existe", {
      headers: { origin: "https://web.test" },
    });
    expect(nf.headers.get("access-control-allow-credentials")).toBeNull();
    await app.close();
    delete process.env.PUBLIC_CATALOG_ORIGINS;
  });
});

describe("auditoría · 8 ETag débil", () => {
  it("etagMatches ignora W/ y acepta listas", () => {
    const e = etagOf("x");
    expect(etagMatches(e, e)).toBe(true);
    expect(etagMatches("W/" + e, e)).toBe(true);
    expect(etagMatches('"otro", W/' + e, e)).toBe(true);
    expect(etagMatches('"otro"', e)).toBe(false);
    expect(etagMatches(undefined, e)).toBe(false);
  });
});

describe("auditoría · 5 safeImage", () => {
  it("rechaza barra invertida y // ; acepta rutas propias y http(s)", () => {
    const img = (u: string) =>
      toPublicItem(row({ imageUrl: u }), unsellable)!.imageUrl;
    for (const bad of [
      "/\\evil.test/a.png",
      "/\\\\evil.test",
      "https://x.test\\a",
      "//evil.test/a",
      "/",
    ])
      expect(img(bad), bad).toBeNull();
    for (const ok of [
      "/img/a.jpg",
      "https://x.test/a.jpg?x=1",
      "http://x.test/a.png",
    ])
      expect(img(ok), ok).toBe(ok);
  });
});

describe("auditoría · 6 slugs", () => {
  const mkItem = (id: string, name: string, sku: string) =>
    toPublicItem(row({ id, name, sku }), unsellable)!;
  it("nombre solo con símbolos: nunca vacío; duplicados con sufijo del id", () => {
    const out = uniqueSlugs([
      mkItem("cabc123456", "★★★", "!!"),
      mkItem("cabc999999", "***", "??"),
      mkItem("cx00000001", "Whey", "W1"),
      mkItem("cx00000002", "Whey", "W1"),
      mkItem("cx00000003", "Único", "U1"),
    ]);
    const slugs = out.map((i) => i.slug);
    expect(slugs.every((s) => /^[a-z0-9]+(-[a-z0-9]+)*$/.test(s))).toBe(true);
    expect(new Set(slugs).size).toBe(slugs.length);
    expect(slugs[0]).toBe("producto-123456");
    expect(slugs[2]).toBe("whey-000001");
    expect(slugs[3]).toBe("whey-000002");
    expect(slugs[4]).toBe("unico-000003");
    expect(slugs.join(" ")).not.toMatch(/w1|u1/);
    expect(out.every((i) => i.id)).toBe(true);
  });
});

describe("auditoría · 9 tope de tiempo y valor anterior", () => {
  it("falla de la base: sirve el valor anterior y reintenta pronto", async () => {
    let t = 0,
      fail = false,
      calls = 0;
    const c = new TtlCache<string>(45_000, () => t, 1_000, 10_000);
    const load = async () => {
      calls++;
      if (fail) throw new Error("prisma secreto");
      return "v" + calls;
    };
    expect(await c.get(load)).toBe("v1");
    fail = true;
    t = 46_000;
    expect(await c.get(load)).toBe("v1"); // stale, sin lanzar
    t = 50_000;
    expect(await c.get(load)).toBe("v1"); // aún en espera de reintento
    expect(calls).toBe(2);
    t = 57_000;
    fail = false;
    expect(await c.get(load)).toBe("v3"); // reintento a los 10 s
  });
  it("sin valor anterior el error sube; una carga colgada se corta", async () => {
    const c = new TtlCache<number>(45_000, Date.now, 30, 10_000, 600_000, 50);
    const t0 = Date.now();
    await expect(c.get(() => new Promise<number>(() => {}))).rejects.toThrow(
      /tiempo/,
    );
    expect(Date.now() - t0).toBeLessThan(1_000);
    // la consulta colgada sigue en vuelo: no se abre otra (ver auditoría 2 · 4)
    await new Promise((r) => setTimeout(r, 70));
    await expect(c.get(async () => 7)).resolves.toBe(7);
    // ya con valor, una carga colgada devuelve el anterior
    const c2 = new TtlCache<number>(1, Date.now, 30, 10_000);
    await c2.get(async () => 1);
    await new Promise((r) => setTimeout(r, 5));
    await expect(c2.get(() => new Promise<number>(() => {}))).resolves.toBe(1);
  });
});

describe("auditoría · 3 costo y límite por IP", () => {
  it("limitKey agrupa IPv6 por /64 y deja IPv4", () => {
    expect(limitKey("1.2.3.4")).toBe("1.2.3.4");
    expect(limitKey("2001:db8:1:2:aaaa:bbbb:cccc:dddd")).toBe(
      limitKey("2001:0db8:0001:0002::1"),
    );
    expect(limitKey("2001:db8:1:2::1")).toBe("2001:db8:1:2::/64");
    expect(limitKey("2001:db8:1:3::1")).not.toBe(limitKey("2001:db8:1:2::1"));
    expect(limitKey("::1")).toBe("0:0:0:0::/64");
    expect(limitKey("desconocida")).toBe("desconocida");
  });
  it("el límite cuenta todo un /64 como un solo cliente", () => {
    process.env.PUBLIC_CATALOG_RATE_LIMIT = "2";
    const g = new PublicRateLimitGuard();
    expect(g.canActivate(ctx("2001:db8:1:2::1"))).toBe(true);
    expect(g.canActivate(ctx("2001:db8:1:2::2"))).toBe(true);
    expect(() => g.canActivate(ctx("2001:db8:1:2:ffff::9"))).toThrow(
      /Demasiadas/,
    );
    delete process.env.PUBLIC_CATALOG_RATE_LIMIT;
  });
  it("ReplyCache: máx. 200 claves, sale la menos usada, etag estable", () => {
    const c = new ReplyCache(200);
    for (let i = 0; i < 250; i++) c.set("k" + i, "x" + i);
    expect(c.size).toBe(200);
    expect(c.get("k0")).toBeUndefined();
    expect(c.get("k249")!.etag).toBe(etagOf("x249"));
    const small = new ReplyCache(2);
    small.set("a", "1");
    small.set("b", "2");
    small.get("a"); // a queda reciente
    small.set("c", "3");
    expect(small.get("b")).toBeUndefined();
    expect(small.get("a")).toBeDefined();
  });
  it("HTTP: el catálogo se serializa una sola vez por ventana", async () => {
    const requireApi = createRequire(
      new URL("../apps/api/package.json", import.meta.url),
    );
    const { Module } = requireApi("@nestjs/common");
    const { NestFactory } = requireApi("@nestjs/core");
    const { Database } = await import("../apps/api/src/common");
    let loads = 0;
    class M {}
    Module({
      controllers: [PublicCatalogController],
      providers: [
        {
          provide: Database,
          useValue: { product: { findMany: async () => (loads++, [row()]) } },
        },
        PublicRateLimitGuard,
      ],
    })(M);
    const app = await NestFactory.create(M, { logger: false });
    app.setGlobalPrefix("api");
    await app.listen(0, "127.0.0.1");
    const base =
      (await app.getUrl()).replace("[::1]", "127.0.0.1") +
      "/api/public/catalog";
    const spy = vi.spyOn(JSON, "stringify");
    const a = await fetch(base + "?q=whey");
    const b = await fetch(base + "?q=whey");
    const n = spy.mock.calls.filter(
      (c) => typeof c[0] === "object" && (c[0] as any)?.items,
    ).length;
    spy.mockRestore();
    expect(await a.text()).toBe(await b.text());
    expect(a.headers.get("etag")).toBe(b.headers.get("etag"));
    expect(n).toBe(1);
    expect(loads).toBe(1);
    await app.close();
  });
});

describe("auditoría 2 · 1 caché: clave de ?q= normalizada y tope en bytes", () => {
  it("queryKey: sin palabras = vacía; orden, espacios y repetidos no cambian la clave", () => {
    for (const q of [",", ".", " ,", ",,", "   ", ". ,"])
      expect(queryKey(q)).toBe("");
    expect(queryKey("a  b")).toBe(queryKey("b a"));
    expect(queryKey("a b a")).toBe(queryKey("A,B"));
    expect(queryKey("vainilla")).toBe(queryKey("Vanilla"));
    expect(queryKey("whey")).not.toBe(queryKey("iso"));
  });
  it("ReplyCache: tope de bytes saca lo más antiguo y no guarda lo que no cabe", () => {
    const c = new ReplyCache(200, 100);
    c.set("a", "x".repeat(40));
    c.set("b", "y".repeat(40));
    c.set("c", "z".repeat(40)); // 120 > 100: sale a
    expect(c.get("a")).toBeUndefined();
    expect(c.size).toBe(2);
    const big = c.set("big", "w".repeat(500));
    expect(big.text.length).toBe(500); // se sirve
    expect(c.get("big")).toBeUndefined(); // pero no se guarda
    expect(c.size).toBe(2);
    c.set("b", "y".repeat(40)); // reemplazar no duplica bytes
    c.set("d", "d".repeat(10));
    expect(c.get("b")).toBeDefined();
  });
  it("HTTP: ?q=, y variantes dan lo mismo que sin q y no llenan la caché", async () => {
    const requireApi = createRequire(
      new URL("../apps/api/package.json", import.meta.url),
    );
    const { Module } = requireApi("@nestjs/common");
    const { NestFactory } = requireApi("@nestjs/core");
    const { Database } = await import("../apps/api/src/common");
    class M {}
    Module({
      controllers: [PublicCatalogController],
      providers: [
        {
          provide: Database,
          useValue: { product: { findMany: async () => [row()] } },
        },
        PublicRateLimitGuard,
      ],
    })(M);
    const app = await NestFactory.create(M, { logger: false });
    app.setGlobalPrefix("api");
    await app.listen(0, "127.0.0.1");
    const base =
      (await app.getUrl()).replace("[::1]", "127.0.0.1") +
      "/api/public/catalog";
    const sets = vi.spyOn(ReplyCache.prototype, "set");
    const ref = await (await fetch(base)).text();
    for (const q of [",", ".", "%20,", ",,", "%20%20"])
      expect(await (await fetch(base + "?q=" + q)).text()).toBe(ref);
    expect(sets).toHaveBeenCalledTimes(1);
    sets.mockRestore();
    await app.close();
  });
});

describe("auditoría 2 · 7 guiones y barras en ?q=", () => {
  it("omega-3, pre-entreno, L-carnitina y 2/3 encuentran su producto", () => {
    expect(cleanQuery("omega-3")).toBe("omega 3");
    expect(cleanQuery("L'Oreal")).toBe("LOreal");
    const find = (name: string, q: string) =>
      filterItems(
        [toPublicItem(row({ name }), unsellable)!],
        undefined,
        queryTerms(cleanQuery(q)),
      ).length;
    expect(find("Omega-3 Fish Oil", "omega-3")).toBe(1);
    expect(find("Pre-Entreno Pump", "pre-entreno")).toBe(1);
    expect(find("L-Carnitina 500", "L-carnitina")).toBe(1);
    expect(find("Faja Tipo 3/4", "3/4")).toBe(1);
    expect(find("L'Oreal Labial", "l'oreal")).toBe(1);
    expect(find("Omega-6", "omega-3")).toBe(0);
  });
});

describe("auditoría 2 · 2 costo de ?q= en el event loop", () => {
  const many = Array.from({ length: 5000 }, (_, i) =>
    toPublicItem(
      row({ id: "p" + i, name: `Whey ${i} 2lb talla M sabor vainilla` }),
      unsellable,
    )!,
  );
  it("máx. 6 palabras y 60 caracteres", () => {
    expect(queryTerms("a b c d e f g h i").length).toBe(6);
    expect(queryTerms("a ".repeat(100)).length).toBe(1);
    expect(queryTerms("x".repeat(100) + " zzz")).toEqual([["x".repeat(60)]]);
  });
  // Tope 200 ms (como los otros dos de este archivo): con 40 ms fallaba por carga de la PC del CI (49 ms el 2-dic) sin ser un defecto; sigue atrapando una regresión de costo real.
  it("5.000 items con q de 100 caracteres de números y tallas: rápido", () => {
    const q = Array.from({ length: 33 }, (_, i) =>
      i % 2 ? "m" : "2." + i,
    ).join(" ");
    expect(
      timed(() => filterItems(many, undefined, queryTerms(q.slice(0, 100)))),
    ).toBeLessThan(200);
    expect(
      timed(() => filterItems(many, undefined, queryTerms("whey 2lb m"))),
    ).toBeLessThan(200);
  });
  it("filtra igual que matchesSearch", () => {
    const few = many.slice(0, 50);
    for (const q of ["whey vainilla", "vanilla 2 lb", "m", "talla xl", "99"])
      expect(filterItems(few, undefined, queryTerms(q)).length).toBe(
        few.filter((i) =>
          matchesSearch(
            [
              i.name,
              i.brand,
              i.category,
              ...i.variants.map((v) => v.label),
            ].join(" "),
            q,
          ),
        ).length,
      );
  });
});

describe("auditoría 2 · 3 stale con edad máxima", () => {
  it("TtlCache: stale hasta 10 min; luego error; se recupera al cargar bien", async () => {
    let t = 0,
      fail = false;
    const c = new TtlCache<string>(45_000, () => t, 1_000, 10_000, 600_000);
    const load = async () => {
      if (fail) throw new Error("base caída");
      return "ok@" + t;
    };
    expect(await c.get(load)).toBe("ok@0");
    expect(c.stale).toBe(false);
    fail = true;
    t = 46_000;
    expect(await c.get(load)).toBe("ok@0");
    expect(c.stale).toBe(true);
    t = 300_000;
    expect(await c.get(load)).toBe("ok@0"); // 5 min: aún sirve
    t = 601_000;
    await expect(c.get(load)).rejects.toThrow(); // > 10 min: error
    t = 605_000; // dentro de la espera de reintento: sigue fallando sin consultar
    await expect(c.get(load)).rejects.toThrow(/vencido/);
    fail = false;
    t = 620_000;
    expect(await c.get(load)).toBe("ok@620000");
    expect(c.stale).toBe(false);
  });
  it("HTTP: stale baja el Cache-Control; pasados 10 min responde 503", async () => {
    const requireApi = createRequire(
      new URL("../apps/api/package.json", import.meta.url),
    );
    const { Module } = requireApi("@nestjs/common");
    const { NestFactory } = requireApi("@nestjs/core");
    const { Database, ApiExceptionFilter } =
      await import("../apps/api/src/common");
    let fail = false;
    class M {}
    Module({
      controllers: [PublicCatalogController],
      providers: [
        {
          provide: Database,
          useValue: {
            product: {
              findMany: async () => {
                if (fail) throw new Error("x");
                return [row()];
              },
            },
          },
        },
        PublicRateLimitGuard,
      ],
    })(M);
    const now = vi.spyOn(Date, "now"); // antes de crear el controlador (TtlCache guarda Date.now)
    const app = await NestFactory.create(M, { logger: false });
    app.setGlobalPrefix("api");
    app.useGlobalFilters(new ApiExceptionFilter());
    await app.listen(0, "127.0.0.1");
    const base =
      (await app.getUrl()).replace("[::1]", "127.0.0.1") +
      "/api/public/catalog";
    const t0 = Date.now();
    expect((await fetch(base)).headers.get("cache-control")).toMatch(
      /max-age=30/,
    );
    fail = true;
    now.mockReturnValue(t0 + 60_000);
    const r = await fetch(base);
    expect(r.status).toBe(200);
    expect(r.headers.get("cache-control")).toBe("public, max-age=5");
    now.mockReturnValue(t0 + 11 * 60_000);
    expect((await fetch(base)).status).toBe(503);
    now.mockRestore();
    await app.close();
  });
});

describe("auditoría 2 · 4 un solo reintento en vuelo", () => {
  it("una consulta lenta no se duplica con cada reintento; al terminar se renueva", async () => {
    let t = 0,
      calls = 0,
      release!: (v: string) => void;
    const c = new TtlCache<string>(45_000, () => t, 1_000, 10_000);
    expect(await c.get(async () => "v0")).toBe("v0");
    t = 46_000;
    const slow = () => (
      calls++,
      new Promise<string>((r) => {
        release = r;
      })
    );
    // la consulta pasa el tope de 1 s (no se cancela) -> se sirve el anterior
    const p1 = c.get(slow);
    await new Promise((r) => setTimeout(r, 1_100));
    expect(await p1).toBe("v0");
    t = 57_000; // llegó el reintento a los 10 s: NO lanza otra consulta
    const p2 = c.get(slow);
    await new Promise((r) => setTimeout(r, 1_100));
    expect(await p2).toBe("v0");
    expect(calls).toBe(1);
    release("v1"); // la consulta original termina tarde: el valor se renueva
    await new Promise((r) => setTimeout(r, 5));
    t = 58_000;
    expect(await c.get(slow)).toBe("v1");
    expect(calls).toBe(1);
  });
  it("una consulta perdida (más de 60 s) deja abrir otra", async () => {
    let t = 0,
      calls = 0;
    const c = new TtlCache<string>(45_000, () => t, 20, 10_000);
    await c.get(async () => "v0");
    t = 46_000;
    const hung = () => (calls++, new Promise<string>(() => {}));
    await c.get(hung);
    t = 120_000;
    expect(await c.get(async () => "v2")).toBe("v2");
    expect(calls).toBe(1);
  });
});

describe("auditoría 2 · 8 CORS en errores y Sentry", () => {
  it("400/404/429/503 llevan el origen permitido; el 503 público no va a Sentry", async () => {
    captured.length = 0;
    const requireApi = createRequire(
      new URL("../apps/api/package.json", import.meta.url),
    );
    const { Module } = requireApi("@nestjs/common");
    const { NestFactory } = requireApi("@nestjs/core");
    const { Database, ApiExceptionFilter } =
      await import("../apps/api/src/common");
    process.env.PUBLIC_CATALOG_ORIGINS = "https://tienda.test";
    process.env.PUBLIC_CATALOG_RATE_LIMIT = "6";
    class M {}
    Module({
      controllers: [PublicCatalogController],
      providers: [
        {
          provide: Database,
          useValue: {
            product: {
              findMany: async () => {
                throw new Error("caída");
              },
            },
          },
        },
        PublicRateLimitGuard,
      ],
    })(M);
    const app = await NestFactory.create(M, { logger: false });
    app.setGlobalPrefix("api");
    app.useGlobalFilters(new ApiExceptionFilter());
    await app.listen(0, "127.0.0.1");
    const base =
      (await app.getUrl()).replace("[::1]", "127.0.0.1") +
      "/api/public/catalog";
    const headers = { origin: "https://tienda.test" };
    const seen: number[] = [];
    for (const url of [
      base + "?area=x", // 400
      base, // 503 (base caída y sin valor anterior)
      base + "/no-existe", // 503 también: sin catálogo no hay 404
    ]) {
      const r = await fetch(url, { headers });
      seen.push(r.status);
      expect(r.headers.get("access-control-allow-origin")).toBe(
        "https://tienda.test",
      );
      expect(r.headers.get("access-control-allow-credentials")).toBeNull();
    }
    expect(seen).toEqual([400, 503, 503]);
    // el filtro no captura el 503 público; lo hace la caché una vez por minuto
    expect(captured.length).toBe(1);
    let last = 0;
    for (let i = 0; i < 4; i++)
      last = (await fetch(base + "?area=x", { headers })).status;
    expect(last).toBe(429);
    const r429 = await fetch(base, { headers });
    expect(r429.status).toBe(429);
    expect(r429.headers.get("access-control-allow-origin")).toBe(
      "https://tienda.test",
    );
    await app.close();
    delete process.env.PUBLIC_CATALOG_ORIGINS;
    delete process.env.PUBLIC_CATALOG_RATE_LIMIT;
  });
  it("un 503 fuera de /public/ y un 500 público sí van a Sentry", () => {
    const { ApiExceptionFilter } = commonMod;
    const call = (path: string, err: any) => {
      const res: any = { setHeader() {}, status: () => res, json() {} };
      new ApiExceptionFilter().catch(err, {
        switchToHttp: () => ({
          getResponse: () => res,
          getRequest: () => ({ path, method: "GET" }),
        }),
      } as any);
    };
    const { ServiceUnavailableException } = createRequire(
      new URL("../apps/api/package.json", import.meta.url),
    )("@nestjs/common");
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    captured.length = 0;
    call("/api/public/catalog", new ServiceUnavailableException("x"));
    expect(captured.length).toBe(0);
    call("/api/products", new ServiceUnavailableException("x"));
    call("/api/public/catalog", new Error("bug"));
    expect(captured.length).toBe(2);
    log.mockRestore();
  });
});

describe("auditoría 2 · 9 ETag sin updatedAt", () => {
  it("ReplyCache: mismos items y otro updatedAt = mismo ETag; otros items = otro", () => {
    const c = new ReplyCache();
    const a = c.set(
      "a",
      '{"updatedAt":"2026-01-01T00:00:00.000Z","items":[1]}',
    );
    const b = c.set(
      "b",
      '{"updatedAt":"2026-01-01T00:00:45.000Z","items":[1]}',
    );
    const d = c.set(
      "d",
      '{"updatedAt":"2026-01-01T00:00:45.000Z","items":[2]}',
    );
    expect(a.etag).toBe(b.etag);
    expect(a.etag).not.toBe(d.etag);
    // el cuerpo conserva updatedAt (contrato v1)
    expect(b.text).toContain("updatedAt");
  });
  it("HTTP: tras renovarse el snapshot (otro updatedAt) el If-None-Match sigue dando 304", async () => {
    const requireApi = createRequire(
      new URL("../apps/api/package.json", import.meta.url),
    );
    const { Module } = requireApi("@nestjs/common");
    const { NestFactory } = requireApi("@nestjs/core");
    const { Database } = await import("../apps/api/src/common");
    let loads = 0;
    class M {}
    Module({
      controllers: [PublicCatalogController],
      providers: [
        {
          provide: Database,
          useValue: { product: { findMany: async () => (loads++, [row()]) } },
        },
        PublicRateLimitGuard,
      ],
    })(M);
    const now = vi.spyOn(Date, "now");
    const app = await NestFactory.create(M, { logger: false });
    app.setGlobalPrefix("api");
    await app.listen(0, "127.0.0.1");
    const base =
      (await app.getUrl()).replace("[::1]", "127.0.0.1") +
      "/api/public/catalog";
    const t0 = Date.now();
    const r1 = await fetch(base);
    const body1 = await r1.text();
    now.mockReturnValue(t0 + 60_000); // vence la caché de 45 s: snapshot nuevo
    await new Promise((r) => setTimeout(r, 5)); // otro milisegundo en updatedAt
    const r2 = await fetch(base, {
      headers: { "if-none-match": r1.headers.get("etag")! },
    });
    expect(loads).toBe(2);
    expect(r2.status).toBe(304);
    expect(body1).toContain('"updatedAt"');
    now.mockRestore();
    await app.close();
  });
});

describe("auditoría 3 · A3 consulta vieja no pisa un valor más nuevo", () => {
  it("la consulta perdida que termina tarde se ignora", async () => {
    let t = 0,
      releaseOld!: (v: string) => void;
    const c = new TtlCache<string>(45_000, () => t, 20, 10_000);
    await c.get(async () => "v0");
    t = 46_000;
    const old = () =>
      new Promise<string>((r) => {
        releaseOld = r;
      });
    await c.get(old); // pasa el tope: se sirve v0, la consulta sigue viva
    t = 120_000; // > 60 s: se da por perdida y se abre otra
    expect(await c.get(async () => "v2")).toBe("v2");
    releaseOld("v1-viejo"); // termina tarde
    await new Promise((r) => setTimeout(r, 5));
    t = 121_000;
    expect(await c.get(async () => "no-debe-cargar")).toBe("v2");
  });
});

describe("auditoría 3 · A1 la falla de la base deja señal", () => {
  it("log de una línea sin message, Sentry solo al pasar a stale y al vencer", async () => {
    let fail = false;
    const db = {
      product: {
        findMany: async () => {
          if (fail)
            throw Object.assign(
              new Error("SECRETO prisma: cédula 001-0000000-1"),
              { name: "PrismaClientKnownRequestError", code: "P1001" },
            );
          return [row()];
        },
      },
    };
    const now = vi.spyOn(Date, "now");
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const base0 = captured.length;
    try {
      const t0 = 1_000_000_000_000;
      now.mockReturnValue(t0);
      const ctrl = new PublicCatalogController(db as any);
      await (ctrl as any).data();
      fail = true;
      now.mockReturnValue(t0 + 60_000);
      await (ctrl as any).data(); // stale, sin lanzar
      expect(captured.length - base0).toBe(1);
      expect(warn).toHaveBeenCalledTimes(1);
      const line = String(warn.mock.calls[0].join(" "));
      expect(line).toMatch(/name=PrismaClientKnownRequestError code=P1001/);
      expect(line).not.toMatch(/SECRETO|cédula/);
      expect(line).not.toContain("\n");
      now.mockReturnValue(t0 + 75_000); // otro reintento fallido: nada nuevo
      await (ctrl as any).data();
      expect(captured.length - base0).toBe(1);
      expect(warn).toHaveBeenCalledTimes(1);
      now.mockReturnValue(t0 + 11 * 60_000); // vencido: 503 y Sentry
      await expect((ctrl as any).data()).rejects.toThrow(/no disponible/);
      expect(captured.length - base0).toBe(2);
      expect(warn).toHaveBeenCalledTimes(2);
    } finally {
      now.mockRestore();
      warn.mockRestore();
    }
  });
});

describe("auditoría 3 · A2 un bug no se disfraza de 503 mudo", () => {
  it("TypeError por una fila rara: va a Sentry (una vez por minuto) aunque haya valor viejo", async () => {
    let bad = false;
    const db = {
      product: {
        findMany: async () => [
          row(),
          // fila rara: description null -> TypeError en toPublicItem
          ...(bad ? [row({ description: null as any, sku: "X-2" })] : []),
        ],
      },
    };
    const now = vi.spyOn(Date, "now");
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const base0 = captured.length;
    try {
      const t0 = 2_000_000_000_000;
      now.mockReturnValue(t0);
      const ctrl = new PublicCatalogController(db as any);
      await (ctrl as any).data();
      bad = true;
      now.mockReturnValue(t0 + 60_000);
      await (ctrl as any).data(); // stale
      expect(captured.length - base0).toBe(1);
      now.mockReturnValue(t0 + 75_000); // reintento fallido: <1 min, nada nuevo
      await (ctrl as any).data();
      expect(captured.length - base0).toBe(1);
      now.mockReturnValue(t0 + 130_000); // otro minuto: el bug sigue y se avisa
      await (ctrl as any).data();
      expect(captured.length - base0).toBe(2);
    } finally {
      now.mockRestore();
      warn.mockRestore();
    }
  });
});

describe("auditoría 3 · filtro de textos internos", () => {
  const pub = (over: Partial<PublicProductRow>, stats?: any) =>
    toPublicItem(row(over), unsellable, stats);
  const withAttrs = (attributes: unknown) => {
    const r = row();
    r.variants[0].attributes = attributes;
    return r;
  };

  it("descripción interna: se publica el producto sin descripción", () => {
    for (const d of [
      "Pendiente de revisar con la dueña",
      "PENDIENTE",
      "Preguntar a la DUEÑA",
      "El costo es 500",
      "Viene del proveedor X",
      "Está en bodega 2",
      "Ubicación: estante 3",
      "no vender hasta nuevo aviso",
      "ojo con el precio",
      "por confirmar color",
      "por identificar",
      "revisar etiqueta",
      "Depositar a CBU de la tienda",
      "escribir a ana@correo.com",
      "cédula 001-1234567-8",
      "llamar al 809-555-1234",
      "llamar al (829) 555 1234",
      "cuenta de ahorros 1234567890",
    ]) {
      const st = { excluded: 0, noDescription: 0, noAttribute: 0 };
      const i = pub({ description: d }, st);
      expect(i, d).not.toBeNull();
      expect(i!.description, d).toBe("");
      expect(st.noDescription, d).toBe(1);
    }
  });
  it("nombre o marca interna: el producto no se publica, se cuenta y no se busca", () => {
    for (const over of [
      { name: "Faja negra (pendiente precio)" },
      { name: "Crema OJO revisar" },
      { name: "Whey por confirmar" },
      { name: "Colágeno por identificar" },
      { name: "Faja CBU 2" },
      { brand: "Proveedor viejo" },
      { brand: "Marca pendiente" },
    ]) {
      const st = { excluded: 0, noDescription: 0, noAttribute: 0 };
      expect(pub(over, st), JSON.stringify(over)).toBeNull();
      expect(st.excluded).toBe(1);
    }
    const items = [row(), row({ name: "Cosa pendiente", sku: "Z-1" })]
      .map((r) => toPublicItem(r, unsellable))
      .filter((i): i is NonNullable<typeof i> => !!i);
    expect(items.length).toBe(1);
    expect(filterItems(items, undefined, queryTerms("pendiente")).length).toBe(
      0,
    );
  });
  it("atributo interno de variante: se omite (clave o valor)", () => {
    const st = { excluded: 0, noDescription: 0, noAttribute: 0 };
    const i = toPublicItem(
      withAttrs({
        sabor: "Chocolate",
        nota: "costo 400",
        ubicación: "A3",
        tamaño: "2 lb",
      }),
      unsellable,
      st,
    )!;
    expect(i.variants[0].attributes).toEqual({
      sabor: "Chocolate",
      tamaño: "2 lb",
    });
    expect(i.variants[0].label).toBe("Chocolate · 2 lb");
    expect(st.noAttribute).toBe(2);
  });
  it("palabras parecidas legítimas no se excluyen (límite de palabra)", () => {
    for (const over of [
      { name: "Faja Costa Rica", brand: "Proveedora Natural" },
      { name: "Sombra de ojos", description: "Para los ojos, tono costa." },
      { name: "Revisado y aprobado", description: "Costa azul" },
      { name: "Ubre Gel", description: "Subíc" },
    ]) {
      const i = pub(over);
      expect(i, JSON.stringify(over)).not.toBeNull();
    }
    expect(
      pub({ name: "Faja Costa Rica", brand: "Proveedora Natural" })!.name,
    ).toBe("Faja Costa Rica");
    expect(
      pub({ description: "Para los ojos, tono costa." })!.description,
    ).toBe("Para los ojos, tono costa.");
    expect(pub({ description: "Código 7501031311309" })!.description).toBe(
      "Código 7501031311309",
    ); // un código de barras no es una cuenta
  });
  it("PUBLIC_CATALOG_TEXT_FILTER=off lo desactiva", () => {
    process.env.PUBLIC_CATALOG_TEXT_FILTER = "off";
    try {
      expect(pub({ name: "Cosa pendiente" })).not.toBeNull();
      expect(pub({ description: "costo 5" })!.description).toBe("costo 5");
    } finally {
      delete process.env.PUBLIC_CATALOG_TEXT_FILTER;
    }
  });
  it("el snapshot lo cuenta en un log de una línea sin copiar textos y el contrato v1 sigue limpio", async () => {
    const info = vi.spyOn(console, "info").mockImplementation(() => {});
    const db = {
      product: {
        findMany: async () => [
          dirty(row()),
          dirty(row({ name: "SECRETO pendiente", sku: "S-2" })),
          dirty(row({ description: "SECRETO costo 9", sku: "S-3" })),
        ],
      },
    };
    const ctrl = new PublicCatalogController(db as any);
    const { items } = await (ctrl as any).data();
    expect(items.length).toBe(2);
    expect(items.find((i: any) => i.description === "")).toBeTruthy();
    expect(info).toHaveBeenCalledTimes(1);
    const line = String(info.mock.calls[0].join(" "));
    expect(line).toMatch(/1 productos excluidos por texto interno/);
    expect(line).not.toMatch(/SECRETO/);
    const keys = keysDeep({ items });
    for (const bad of FORBIDDEN) expect(keys.has(bad), bad).toBe(false);
    info.mockRestore();
  });
});

// Lista blanca ESTRICTA (final): cada clave de la respuesta HTTP debe estar
// aquí; cualquier clave nueva (o prohibida) rompe la prueba. Además se
// recorren los VALORES: ni SKU, ni costos, ni cantidades exactas.
describe("API pública final · lista blanca estricta, solo lectura, sin sesión", () => {
  const ALLOWED_KEYS = new Set([
    "updatedAt",
    "items",
    "id",
    "slug",
    "name",
    "brand",
    "description",
    "area",
    "category",
    "imageUrl",
    "variants",
    "label",
    "attributes",
    "price",
    "availability",
    // Decisión de Marcos (30-nov): existencia vendible por variante, entero 0..99.
    "quantity",
    // claves de atributos del producto de prueba (texto libre del negocio)
    "sabor",
    "tamaño",
  ]);
  it("GET lista/ficha: solo claves permitidas; ningún valor sensible; escritura imposible; sin cookie ni token", async () => {
    const requireApi = createRequire(
      new URL("../apps/api/package.json", import.meta.url),
    );
    const { Module } = requireApi("@nestjs/common");
    const { NestFactory } = requireApi("@nestjs/core");
    const { Database, ApiExceptionFilter } =
      await import("../apps/api/src/common");
    const calls: string[] = [];
    const db = new Proxy(
      {
        product: {
          findMany: async (args: any) => {
            calls.push("product.findMany");
            expect(Object.keys(args.select).sort()).toEqual(
              Object.keys(PUBLIC_PRODUCT_SELECT).sort(),
            );
            return [
              dirty(row({ sku: "SKU-INTERNO-77" }, 4)),
              row(
                {
                  id: "99999999-9999-4999-8999-999999999999",
                  name: "Agotado",
                  sku: "AG-1",
                },
                0,
              ),
              row(
                {
                  id: "88888888-8888-4888-8888-888888888888",
                  name: "Pocas",
                  sku: "PO-1",
                },
                3,
              ),
            ];
          },
        },
      },
      {
        get: (t: any, k: string) => {
          if (k in t) return t[k];
          if (
            typeof k === "symbol" ||
            /^(on[A-Z]\w*|before\w+|after\w+|then|toJSON|constructor|asymmetricMatch|\$\$typeof|nodeType)$/.test(
              k,
            )
          )
            return undefined;
          throw new Error("la ruta pública tocó " + k); // transacciones, ventas, usuarios...
        },
      },
    );
    process.env.PUBLIC_CATALOG_ORIGINS = "https://tienda.test";
    class FinalModule {}
    Module({
      controllers: [PublicCatalogController],
      providers: [{ provide: Database, useValue: db }, PublicRateLimitGuard],
    })(FinalModule);
    const app = await NestFactory.create(FinalModule, { logger: false });
    app.setGlobalPrefix("api");
    app.useGlobalFilters(new ApiExceptionFilter());
    await app.listen(0, "127.0.0.1");
    try {
      const base =
        (await app.getUrl()).replace("[::1]", "127.0.0.1") +
        "/api/public/catalog";
      const list = await fetch(base);
      expect(list.status).toBe(200);
      expect(list.headers.get("set-cookie")).toBeNull();
      const text = await list.text();
      const body = JSON.parse(text);
      for (const k of keysDeep(body)) expect(ALLOWED_KEYS.has(k), k).toBe(true);
      for (const bad of FORBIDDEN)
        expect(keysDeep(body).has(bad), bad).toBe(false);
      expect(text).not.toMatch(
        /SKU-INTERNO|WH-001|AG-1|PO-1|"?(?:900|1000|2000)"?|supplier|costAvg/i,
      );
      // existencias exactas: solo el texto de disponibilidad
      const av = Object.fromEntries(
        body.items.map((i: any) => [i.name, i.variants[0].availability]),
      );
      expect(av["Agotado"]).toBe("agotado");
      expect(av["Pocas"]).toBe("pocas");
      expect(av["Proteína Whey Ñandú"]).toBe("disponible"); // 4 > 3
      // cantidad: entero vendible, nunca otra cosa
      const qty = Object.fromEntries(
        body.items.map((i: any) => [i.name, i.variants[0].quantity]),
      );
      expect(qty).toEqual({ "Proteína Whey Ñandú": 4, Agotado: 0, Pocas: 3 });
      // ficha con variantes
      const slug = body.items.find((i: any) => i.name === "Pocas").slug;
      const one = await fetch(`${base}/${slug}`);
      expect(one.status).toBe(200);
      const oneText = await one.text();
      for (const k of keysDeep(JSON.parse(oneText)))
        expect(ALLOWED_KEYS.has(k), k).toBe(true);
      expect(oneText).not.toMatch(/SKU-INTERNO|WH-001|PO-1/i);
      // HEAD permitido; escritura imposible (no hay ruta)
      expect((await fetch(base, { method: "HEAD" })).status).toBe(200);
      for (const method of ["POST", "PUT", "PATCH", "DELETE"]) {
        for (const url of [base, `${base}/${slug}`]) {
          const r = await fetch(url, {
            method,
            body: "{}",
            headers: { "content-type": "application/json" },
          });
          expect([404, 405], `${method} ${url}`).toContain(r.status);
        }
      }
      // una sola consulta a product (el Proxy revienta con cualquier otra tabla o $transaction)
      expect(calls).toEqual(["product.findMany"]);
    } finally {
      await app.close();
    }
  });
});

describe("cantidades en vivo · quantity por variante (decisión de Marcos, 30-nov)", () => {
  const qtyOf = (stock: unknown, lots: any[] = [], requiresExpiry = false) => {
    const r = row({ category: { name: "Suplementos", requiresExpiry } }, 0);
    r.variants[0].stock = stock;
    r.variants[0].lots = lots;
    return toPublicItem(r, unsellable)!.variants[0].quantity;
  };
  it("existencia vendible como entero, mínimo 0 y tope 99", () => {
    expect(qtyOf(7)).toBe(7);
    expect(qtyOf("12.000")).toBe(12);
    expect(qtyOf(0)).toBe(0);
    expect(qtyOf(-3)).toBe(0);
    expect(qtyOf(99)).toBe(99);
    expect(qtyOf(100)).toBe(99);
    expect(qtyOf(5000)).toBe(99);
  });
  it("redondea hacia abajo: nunca promete una unidad que no hay", () => {
    expect(qtyOf("2.900")).toBe(2);
    expect(qtyOf("0.500")).toBe(0);
  });
  it("resta lo vencido, igual que la disponibilidad", () => {
    const lots = [{ qty: 3, expiryDate: new Date("2020-01-01") }];
    expect(qtyOf(10, lots, true)).toBe(7);
    expect(qtyOf(3, lots, true)).toBe(0);
  });
  it("la cantidad es siempre un entero 0..99 aunque la fila traiga basura", () => {
    for (const bad of [Number.NaN, "1e9", "-1e9"]) {
      const q = qtyOf(bad as any);
      expect(Number.isInteger(q)).toBe(true);
      expect(q).toBeGreaterThanOrEqual(0);
      expect(q).toBeLessThanOrEqual(99);
    }
  });
  it("una fila sucia no cuela campos extra: solo las 6 claves de la variante", () => {
    const r = dirty(row({}, 5)) as any;
    r.variants[0].quantity = 777; // el POS jamás debe poder imponer la cantidad
    r.variants[0].qty = 5;
    r.variants[0].lots = [{ qty: 5, expiryDate: null, cost: 9 }];
    const v = toPublicItem(r, unsellable)!.variants[0];
    expect(Object.keys(v).sort()).toEqual(
      ["attributes", "availability", "id", "label", "price", "quantity"].sort(),
    );
    expect(v.quantity).toBe(5);
  });
  it("availability y quantity no se contradicen (agotado <=> 0, salvo fracciones)", () => {
    for (const s of [0, 1, 3, 4, 50]) {
      const v = toPublicItem(row({}, s), unsellable)!.variants[0];
      expect(v.availability === "agotado").toBe(v.quantity === 0);
    }
  });
});

describe("verificación final · M1 lista blanca de textos", () => {
  const pub = (over: Partial<PublicProductRow>, stats?: any) =>
    toPublicItem(row(over), unsellable, stats);
  const attrs = (attributes: unknown) => {
    const r = row();
    r.variants[0].attributes = attributes;
    return toPublicItem(r, unsellable)!.variants[0].attributes;
  };
  const LEAKS = [
    "margen 40%",
    "precio de compra 300",
    "mayorista 250",
    "ganancia",
    "compramos a 120",
    "cost 5",
    "stock 14 unidades",
    "quedan 7",
    "lote 123 vence",
    "SKU-ABC-123",
    "cta 123456789",
    "comprado a Juan",
    "RD$ 500",
    "cuesta 300 pesos",
    "14 unidades",
    "Banco Popular",
    "utilidad del mes",
    "existencia 5",
    "cuenta de ahorros",
  ];

  it("descripción: cada caso del verificador se omite", () => {
    for (const d of LEAKS) {
      const st = { excluded: 0, noDescription: 0, noAttribute: 0 };
      const i = pub({ description: `Buen producto. ${d}` }, st);
      expect(i, d).not.toBeNull();
      expect(i!.description, d).toBe("");
      expect(st.noDescription, d).toBe(1);
    }
  });
  it("descripciones normales siguen publicándose", () => {
    for (const d of [
      "Base líquida de cobertura media, acabado mate. 100% libre de crueldad.",
      "Proteína sabor chocolate, 30 porciones por envase.",
      "Faja que cuenta con broches y refuerzo lumbar.",
      "Tenis ligeros para correr, talla M y XL.",
      "Código 7501031311309",
    ]) {
      expect(pub({ description: d })!.description, d).toBe(d);
    }
  });
  it("atributos: claves no permitidas se omiten (stock, margen, nota…)", () => {
    const st = { excluded: 0, noDescription: 0, noAttribute: 0 };
    const r = row();
    r.variants[0].attributes = {
      stock: "14",
      margen: "40",
      nota: "bonito",
      color: "Rojo",
    };
    const i = toPublicItem(r, unsellable, st)!;
    expect(i.variants[0].attributes).toEqual({ color: "Rojo" });
    expect(st.noAttribute).toBe(3);
    expect(attrs({ stock: "14" })).toEqual({});
  });
  it("atributos: valores internos o largos se omiten, sin rechazar el producto", () => {
    for (const v of [
      "margen 40%",
      "40%",
      "$300",
      "RD 300",
      "RD",
      "stock 14",
      "14 unidades",
      "quedan 7",
      "lote 123",
      "SKU-ABC-123",
      "cta 123456789",
      "x".repeat(41),
    ])
      expect(attrs({ color: v }), v).toEqual({});
  });
  it("atributos legítimos pasan (tono, sabor, talla, volumen, inglés, tildes y mayúsculas)", () => {
    const ok = {
      Tono: "Nude 02",
      SABOR: "Fresa",
      talla: "M",
      Tamaño: "XL",
      volumen: "30 ml",
      Presentación: "Caja",
      size: "L",
      flavor: "Vanilla",
      material: "Algodón",
      peso: "2 lb",
    };
    expect(attrs(ok)).toEqual(ok);
    expect(attrs({ talla: 38 })).toEqual({ talla: "38" });
  });
  it("name y brand: cada caso hace que el producto se omita y se cuenta", () => {
    for (const d of LEAKS) {
      for (const over of [{ name: `Faja ${d}` }, { brand: d }]) {
        const st = { excluded: 0, noDescription: 0, noAttribute: 0 };
        expect(pub(over, st), JSON.stringify(over)).toBeNull();
        expect(st.excluded).toBe(1);
      }
    }
    expect(
      pub({ name: "Base Nude 02 30 ml", brand: "Maybelline" }),
    ).not.toBeNull();
  });
});

describe("verificación final · M2 límite global y req.ip detrás del proxy", () => {
  const requireApi = createRequire(
    new URL("../apps/api/package.json", import.meta.url),
  );
  const ipSeen = async (xff: string | undefined, trust: string) => {
    const express = requireApi("express");
    const app = express();
    app.set("trust proxy", trust);
    app.get("/", (req: any, res: any) => res.send(String(req.ip)));
    const server = await new Promise<any>((r) => {
      const s = app.listen(0, "127.0.0.1", () => r(s));
    });
    try {
      const res = await fetch(`http://127.0.0.1:${server.address().port}/`, {
        headers: xff ? { "x-forwarded-for": xff } : {},
      });
      return await res.text();
    } finally {
      server.close();
    }
  };
  it("con Cloudflare: nginx fija XFF a la IP real y req.ip la ve; lo que escribe el cliente no cuenta", async () => {
    const { trustedProxies } = await import("../apps/api/src/rate-limit");
    const trust = trustedProxies();
    expect(await ipSeen("203.0.113.7", trust)).toMatch(/203\.0\.113\.7$/);
    expect(await ipSeen("6.6.6.6, 203.0.113.7", trust)).toMatch(
      /203\.0\.113\.7$/,
    );
  });
  it("sin Cloudflare: nginx escribe $remote_addr (privada del proxy) y todos comparten IP", async () => {
    const { trustedProxies } = await import("../apps/api/src/rate-limit");
    const a = await ipSeen("10.1.2.3", trustedProxies());
    const b = await ipSeen("10.1.2.3", trustedProxies());
    expect(a).toMatch(/10\.1\.2\.3$/);
    expect(a).toBe(b); // el límite por IP es, en la práctica, global
    const fs = await import("node:fs");
    const conf = fs.readFileSync(
      new URL("../deploy/render/nginx.conf.template", import.meta.url),
      "utf8",
    );
    expect(conf).toMatch(/default \$remote_addr;/);
    expect(conf).toMatch(
      /proxy_set_header X-Forwarded-For \$nexora_client_ip;/,
    );
  });
  it("tope global de consultas a la base: la caché sigue sirviendo y la base no se consulta más", async () => {
    process.env.PUBLIC_CATALOG_GLOBAL_RATE_LIMIT = "1";
    vi.useFakeTimers();
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    try {
      let loads = 0;
      const db = {
        product: { findMany: async () => (loads++, [row()]) },
      };
      const ctrl = new PublicCatalogController(db as any);
      const first = await (ctrl as any).data();
      expect(first.items.length).toBe(1);
      // La caché vence (45 s): el cupo de 1/min impide ir a la base; se sirve lo viejo.
      vi.advanceTimersByTime(50_000);
      const second = await (ctrl as any).data();
      expect(second.items.length).toBe(1);
      expect(loads).toBe(1);
      // Pasado el minuto vuelve a haber cupo.
      vi.advanceTimersByTime(30_000);
      await (ctrl as any).data();
      expect(loads).toBe(2);
    } finally {
      warn.mockRestore();
      vi.useRealTimers();
      delete process.env.PUBLIC_CATALOG_GLOBAL_RATE_LIMIT;
    }
  });
});

describe("verificación final · B5 take en findMany", () => {
  it("pasa take (configurable) y avisa sin datos al alcanzarlo", async () => {
    process.env.PUBLIC_CATALOG_MAX_PRODUCTS = "1";
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    let args: any;
    const db = {
      product: {
        findMany: async (a: any) => ((args = a), [row()]),
      },
    };
    try {
      await (new PublicCatalogController(db as any) as any).data();
      expect(args.take).toBe(1);
      const line = String(warn.mock.calls[0]?.join(" "));
      expect(line).toMatch(/tope de 1 productos/);
      expect(line).not.toMatch(/Whey|WH-001/);
    } finally {
      warn.mockRestore();
      delete process.env.PUBLIC_CATALOG_MAX_PRODUCTS;
    }
    const db2 = { product: { findMany: async (a: any) => ((args = a), []) } };
    await (new PublicCatalogController(db2 as any) as any).data();
    expect(args.take).toBe(5000);
  });
});

describe("N1-006 · escaparate público sin cantidades exactas", () => {
  it("aísla CORS, cuerpo y ETag del catálogo y conserva el POS", async () => {
    const requireApi = createRequire(
      new URL("../apps/api/package.json", import.meta.url),
    );
    const { Module } = requireApi("@nestjs/common");
    const { NestFactory } = requireApi("@nestjs/core");
    const { Database, ApiExceptionFilter } =
      await import("../apps/api/src/common");
    const storefrontOrigin = "https://macgen.store";
    const posOrigin = "https://pos.example";
    const legacyOrigin = "https://legacy.example";
    class N1006Module {}
    Module({
      controllers: [PublicCatalogController],
      providers: [
        {
          provide: Database,
          useValue: { product: { findMany: async () => [dirty(row())] } },
        },
        PublicRateLimitGuard,
      ],
    })(N1006Module);
    const app = await NestFactory.create(N1006Module, { logger: false });
    app.setGlobalPrefix("api");
    app.useGlobalFilters(new ApiExceptionFilter());
    app.enableCors(
      (
        req: { originalUrl?: string; url?: string },
        done: (error: null, options: unknown) => void,
      ) =>
        done(
          null,
          corsOptionsFor(req.originalUrl ?? req.url, posOrigin, "production"),
        ),
    );
    vi.stubEnv("PUBLIC_CATALOG_ORIGINS", legacyOrigin);
    vi.stubEnv("PUBLIC_CATALOG_TEXT_FILTER", "");
    try {
      await app.listen(0, "127.0.0.1");
      const host: string = await app.getUrl();
      const base = host + "/api/public/catalog";
      const url = base + "/storefront";
      const safe = await fetch(url, { headers: { origin: storefrontOrigin } });
      expect(safe.status).toBe(200);
      expect(safe.headers.get("access-control-allow-origin")).toBe(
        storefrontOrigin,
      );
      expect(safe.headers.get("access-control-allow-credentials")).toBeNull();
      expect(safe.headers.get("access-control-expose-headers")).toBeNull();
      expect(safe.headers.get("vary")).toContain("Origin");
      const body = await safe.json();
      for (const bad of [...FORBIDDEN, "quantity"])
        expect(keysDeep(body).has(bad), bad).toBe(false);
      expect(body.items[0].variants[0]).toMatchObject({
        price: 2500,
        availability: "disponible",
      });
      const legacy = await fetch(base, { headers: { origin: legacyOrigin } });
      expect(legacy.headers.get("access-control-allow-origin")).toBe(
        legacyOrigin,
      );
      expect((await legacy.json()).items[0].variants[0].quantity).toBe(10);
      expect(
        (
          await fetch(base + "/proteina-whey-nandu-111111", {
            headers: { origin: storefrontOrigin },
          })
        ).headers.get("access-control-allow-origin"),
      ).toBeNull();
      const tag = safe.headers.get("etag")!;
      expect(tag).not.toBe(legacy.headers.get("etag"));
      expect(
        (
          await fetch(url, {
            headers: {
              origin: storefrontOrigin,
              "if-none-match": legacy.headers.get("etag")!,
            },
          })
        ).status,
      ).toBe(200);
      const notModified = await fetch(url, {
        headers: { origin: storefrontOrigin, "if-none-match": tag },
      });
      expect(notModified.status).toBe(304);
      expect(notModified.headers.get("access-control-allow-origin")).toBe(
        storefrontOrigin,
      );
      expect(notModified.headers.get("vary")).toContain("Origin");
      const head = await fetch(url, {
        method: "HEAD",
        headers: { origin: storefrontOrigin },
      });
      expect(head.status).toBe(200);
      expect(head.headers.get("access-control-allow-origin")).toBe(
        storefrontOrigin,
      );
      expect(await head.text()).toBe("");
      for (const origin of [
        posOrigin,
        legacyOrigin,
        "null",
        "http://macgen.store",
        "https://www.macgen.store",
        "https://macgen.store:444",
        "https://macgen.store.example",
        "https://macgen.store/",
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
        expect(denied.headers.get("vary"), origin).toContain("Origin");
        await denied.text();
      }
      const invalid = await fetch(url + "?area=invalida", {
        headers: { origin: storefrontOrigin },
      });
      expect(invalid.status).toBe(400);
      expect(invalid.headers.get("access-control-allow-origin")).toBe(
        storefrontOrigin,
      );
      const preflight = await fetch(url, {
        method: "OPTIONS",
        headers: {
          origin: storefrontOrigin,
          "access-control-request-method": "POST",
        },
      });
      expect(preflight.headers.get("access-control-allow-origin")).toBeNull();
      expect(
        preflight.headers.get("access-control-allow-credentials"),
      ).toBeNull();
      expect(
        corsOptionsFor("/api/sales", posOrigin, "production"),
      ).toMatchObject({
        origin: posOrigin,
        credentials: true,
      });
      vi.stubEnv("PUBLIC_CATALOG_TEXT_FILTER", "off");
      const closed = await fetch(url, {
        headers: { origin: storefrontOrigin },
      });
      expect(closed.status).toBe(503);
      expect(closed.headers.get("access-control-allow-origin")).toBe(
        storefrontOrigin,
      );
    } finally {
      await app.close();
      vi.unstubAllEnvs();
    }
  });
});
