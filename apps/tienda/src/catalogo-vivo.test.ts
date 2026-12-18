import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import { STATIC_TIMEOUT_MS, ropaSnapshotDate, refreshCatalog, loadCatalog, mergeImages, sanitizeCatalog } from "./catalog-live";
import { availabilityStamp } from "./format";
import type { Catalog } from "./types";

const stat: Catalog = JSON.parse(readFileSync(new URL("../public/catalog.json", import.meta.url), "utf8"));

const API = "https://api.test/api/public/catalog";
const STATIC = "/catalog.json";
const variant = (o: Record<string, unknown> = {}) => ({ id: "v1", label: "Rojo", attributes: { color: "Rojo" }, price: 1200.5, availability: "disponible", ...o });
const product = (o: Record<string, unknown> = {}) => ({
  id: "p1", slug: "labial-p1", name: "Labial", brand: "Marca", description: "Mate", area: "maquillaje", category: "Maquillaje",
  imageUrl: null, variants: [variant()], ...o,
});
const live = (items: unknown[] = [product()], updatedAt = "2026-11-29T18:00:00.000Z") => ({ updatedAt, items });
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

type Handler = (init: RequestInit) => Response | Promise<Response>;
function fakeFetch(api: Handler) {
  const fn = vi.fn(async (url: string | URL | Request, init: RequestInit = {}) => {
    if (String(url) === STATIC) return json(stat);
    if (String(url) === API) return api(init);
    throw new TypeError("sin ruta " + String(url));
  });
  return fn as unknown as typeof fetch & typeof fn;
}
const opts = { apiUrl: API, staticUrl: STATIC, timeoutMs: 50 };

describe("catálogo en vivo", () => {
  it("éxito: usa precio, disponibilidad y sello de la API", async () => {
    const f = fakeFetch(() => json(live([product({ variants: [variant({ price: 999, availability: "pocas" })] })], "2026-11-29T18:30:00.000Z")));
    const c = await loadCatalog({ ...opts, fetchImpl: f });
    expect(c.items).toHaveLength(1);
    expect(c.items[0]!.variants[0]).toMatchObject({ price: 999, availability: "pocas" });
    expect(c.updatedAt).toBe("2026-11-29T18:30:00.000Z");
    expect(availabilityStamp(c.updatedAt)).toBe("Disponibilidad consultada el 29/11 a las 14:30");
  });

  it("solo hace GET sin credenciales", async () => {
    const f = fakeFetch(() => json(live()));
    await loadCatalog({ ...opts, fetchImpl: f });
    expect(f.mock.calls.length).toBe(2);
    for (const call of f.mock.calls) {
      const init = call[1] as RequestInit;
      expect(init.method).toBe("GET");
      expect(init.credentials).toBe("omit");
    }
  });

  it("las fotos salen de la copia estática; en vivo solo se acepta URL absoluta", async () => {
    const s = stat.items.find((p) => p.imageUrl)!;
    const f = fakeFetch(() => json(live([
      product({ id: s.id, slug: s.slug, imageUrl: "/api/uploads/x.jpg" }),
      product({ id: "nuevo", slug: "nuevo-1", imageUrl: "/api/uploads/y.jpg" }),
      product({ id: "abs", slug: "abs-1", imageUrl: "https://cdn.test/a.jpg" }),
    ])));
    const c = await loadCatalog({ ...opts, fetchImpl: f });
    expect(c.items[0]!.imageUrl).toBe(s.imageUrl);
    expect(c.items[1]!.imageUrl).toBeNull();
    expect(c.items[2]!.imageUrl).toBe("https://cdn.test/a.jpg");
  });

  it.each([
    ["red caída", () => { throw new TypeError("Failed to fetch"); }],
    ["503", () => json({ message: "Catálogo no disponible." }, 503)],
    ["429", () => json({}, 429)],
    ["respuesta no JSON", () => new Response("<html>", { status: 200 })],
    ["tarda más del tope", (init: RequestInit) => new Promise<Response>((_, rej) => init.signal?.addEventListener("abort", () => rej(new DOMException("abort", "AbortError"))))],
  ] as [string, Handler][])("API con falla (%s): sigue con catalog.json y su sello", async (_caso, fallo) => {
    const c = await loadCatalog({ ...opts, fetchImpl: fakeFetch(fallo) });
    expect(c.updatedAt).toBe(stat.updatedAt);
    expect(c.items).toHaveLength(stat.items.length);
    expect(availabilityStamp(c.updatedAt)).toMatch(/^Disponibilidad consultada el \d\d\/\d\d a las \d\d:\d\d$/);
  });

  it("sin VITE_CATALOG_API_URL no toca la API: solo catalog.json", async () => {
    const f = fakeFetch(() => { throw new Error("no debe llamarse"); });
    const c = await loadCatalog({ staticUrl: STATIC, fetchImpl: f });
    expect(c.items).toHaveLength(stat.items.length);
    expect(f).toHaveBeenCalledTimes(1);
  });

  it("falla solo si no sirve ninguna fuente", async () => {
    const f = vi.fn(async () => json({}, 503)) as unknown as typeof fetch;
    await expect(loadCatalog({ ...opts, fetchImpl: f })).rejects.toThrow("Catálogo no disponible");
  });

  it.each([
    ["null", null], ["arreglo", []], ["texto", "x"], ["sin fecha", { items: [product()] }],
    ["fecha inválida", { updatedAt: "no-fecha", items: [product()] }], ["sin productos", live([])], ["solo basura", live([{ nada: 1 }])],
  ] as [string, unknown][])("API con raíz inválida (%s): respaldo catalog.json", async (_caso, bad) => {
    const c = await loadCatalog({ ...opts, fetchImpl: fakeFetch(() => json(bad)) });
    expect(c.updatedAt).toBe(stat.updatedAt);
  });

  it("filas inválidas o repetidas se descartan una a una", () => {
    const c = sanitizeCatalog(live([
      product(),
      product({ id: "p1", slug: "otro-p1" }), // id repetido
      product({ id: "p2", slug: "labial-p1" }), // slug repetido
      product({ id: "p3", slug: "Con Espacios" }),
      product({ id: "p4", slug: "p4", area: "joyeria" }),
      product({ id: "p5", slug: "p5", variants: [] }),
      product({ id: "p6", slug: "p6", variants: [variant({ price: "12" })] }),
      product({ id: "p7", slug: "p7", variants: [variant({ price: -1 })] }),
      product({ id: "p8", slug: "p8", variants: [variant({ price: NaN })] }),
      product({ id: "p9", slug: "p9", variants: [variant({ availability: "mucho" })] }),
      product({ id: "p10", slug: "p10", variants: [variant({ id: "a" }), variant({ id: "a" }), variant({ id: "b", availability: "x" })] }),
      null, 7, "x",
    ]));
    expect(c!.items.map((p) => p.id)).toEqual(["p1", "p10"]);
    expect(c!.items[1]!.variants).toHaveLength(1);
  });

  it("la copia estática real pasa la validación intacta (no se altera ningún dato)", () => {
    expect(sanitizeCatalog(stat)).toEqual(stat);
  });
});

describe("lista blanca de lo que llega a la tienda", () => {
  const FORBIDDEN = ["costAvg", "cost", "wholesalePrice", "margin", "supplierId", "supplier", "minStock", "maxStock", "branchId", "barcode", "sku", "lots", "stock", "physicalStock", "customer"];
  const dirty = {
    updatedAt: "2026-11-29T18:00:00.000Z", secret: "x", sku: "SKU-1",
    items: [{
      ...product(), sku: "SKU-9", costAvg: 500, wholesalePrice: 700, margin: 0.4, supplierId: "s", stock: 14, lots: [{ qty: 3 }], branchId: "main", barcode: "123", customer: { name: "Ana" },
      variants: [{ ...variant(), costAvg: 1, stock: 14, sku: "SKU-9-A", physicalStock: 20, minStock: 2, attributes: { color: "Rojo", sku: "SKU-9-A", cost: "4", stock: "14", supplierName: "Fulano", anidado: { a: 1 } } }],
    }],
  };
  const ITEM_KEYS = ["area", "brand", "category", "description", "id", "imageUrl", "name", "slug", "variants"];
  const VAR_KEYS = ["attributes", "availability", "id", "label", "price"];

  it("sanitizeCatalog descarta toda clave fuera del contrato v1", () => {
    const c = sanitizeCatalog(dirty)!;
    expect(Object.keys(c).sort()).toEqual(["items", "updatedAt"]);
    expect(Object.keys(c.items[0]!).sort()).toEqual(ITEM_KEYS);
    expect(Object.keys(c.items[0]!.variants[0]!).sort()).toEqual(VAR_KEYS);
    expect(c.items[0]!.variants[0]!.attributes).toEqual({ color: "Rojo" });
    const text = JSON.stringify(c);
    for (const k of FORBIDDEN) expect(text, k).not.toContain(`"${k}"`);
    for (const v of ["SKU-9", "Ana", "Fulano"]) expect(text, v).not.toContain(v);
  });

  it("de punta a punta: la respuesta sucia de la API llega limpia a la tienda", async () => {
    const c = await loadCatalog({ ...opts, fetchImpl: fakeFetch(() => json(dirty)) });
    const text = JSON.stringify(c);
    for (const k of FORBIDDEN) expect(text, k).not.toContain(`"${k}"`);
    for (const v of ["SKU-9", "secret"]) expect(text, v).not.toContain(v);
    expect(Object.keys(c.items[0]!).sort()).toEqual(ITEM_KEYS);
  });

  it("mergeImages no añade campos", () => {
    const c = mergeImages(sanitizeCatalog(dirty)!, stat);
    expect(Object.keys(c.items[0]!).sort()).toEqual(ITEM_KEYS);
  });
});

describe("E-03: catalog.json colgado no deja la pantalla cargando para siempre", () => {
  // fetch que respeta la señal de aborto y, si no, nunca responde (conexión colgada).
  const hanging = () => vi.fn((_url: string | URL | Request, init: RequestInit = {}) => new Promise<Response>((_res, rej) => {
    init.signal?.addEventListener("abort", () => rej(new DOMException("aborted", "AbortError")));
  })) as unknown as typeof fetch;

  it("sin API: la copia estática colgada falla al llegar al tope", async () => {
    await expect(loadCatalog({ staticUrl: STATIC, staticTimeoutMs: 40, fetchImpl: hanging() })).rejects.toThrow("Catálogo no disponible");
  });
  it("con API y estático colgados: también falla (la pantalla ofrece reintentar)", async () => {
    await expect(loadCatalog({ apiUrl: API, staticUrl: STATIC, timeoutMs: 20, staticTimeoutMs: 60, fetchImpl: hanging() })).rejects.toThrow();
  });
  it("API colgada pero estático sano: cae al respaldo", async () => {
    const f = vi.fn((url: string | URL | Request, init: RequestInit = {}) =>
      String(url) === STATIC ? Promise.resolve(json(stat)) : new Promise<Response>((_r, rej) => init.signal?.addEventListener("abort", () => rej(new Error("abort"))))) as unknown as typeof fetch;
    expect((await loadCatalog({ apiUrl: API, staticUrl: STATIC, timeoutMs: 20, staticTimeoutMs: 500, fetchImpl: f })).items.length).toBeGreaterThan(0);
  });
  it("un estático lento pero dentro del tope se acepta, y el tope por defecto es de 15 s", async () => {
    const slow = vi.fn(() => new Promise<Response>((res) => setTimeout(() => res(json(stat)), 30))) as unknown as typeof fetch;
    expect((await loadCatalog({ staticUrl: STATIC, staticTimeoutMs: 500, fetchImpl: slow })).items.length).toBeGreaterThan(0);
    expect(STATIC_TIMEOUT_MS).toBe(15000);
  });
});

describe("Ropa de escaparate", () => {
  const row = product({ area: "ropa", category: "Ropa deportiva", id: "r", slug: "r",
    imageUrl: "/products/fotos/fajas/top-sq3003-rojo.webp", variants: [variant({ id: "vr", quantity: 3 })] });
  const snapshot = { ...live([product(), row, { ...row, id: "extra", slug: "extra" }], "2026-11-20"),
    ropaSelection: { apiUrl: API, ids: ["r"] } };
  const request = (items: unknown[], data: unknown = snapshot): typeof fetch =>
    async url => json(url === STATIC ? data : live(items));
  it("conserva solo las prendas aprobadas sin cantidad al actualizar", async () => {
    const f = request([product()]);
    const first = await loadCatalog({ ...opts, fetchImpl: f });
    const again = await refreshCatalog(first, API, f);
    for (const c of [first, again]) {
      expect(ropaSnapshotDate(c!)).toBe(snapshot.updatedAt);
      expect(c?.items.map(p => p.id)).toEqual(["p1", "r"]);
      expect(c?.items[1]?.variants[0]).not.toHaveProperty("quantity");
    }
  });
  it("mantiene el día de exportación de Ropa separado de la fecha global", async () => {
    const data = { ...snapshot, ropaSelection: { ...snapshot.ropaSelection, exportDate: "2026-11-19" } };
    const f = request([product()], data);
    const c = await loadCatalog({ ...opts, fetchImpl: f });
    expect(ropaSnapshotDate(c)).toBe("2026-11-19");
    expect(ropaSnapshotDate((await refreshCatalog(c, API, f))!)).toBe("2026-11-19");
  });
  it("no completa otra fuente ni recupera artículos retirados", async () => {
    const other = await loadCatalog({ ...opts, apiUrl: API + "/otro", fetchImpl: request([product()]) });
    expect(other.items).toHaveLength(1);
    const first = await loadCatalog({ ...opts, fetchImpl: request([product()]) });
    const next = await refreshCatalog(first, API, request([product(), { ...row,
      variants: [variant({ id: "vr", price: 89, availability: "agotado" })] }]));
    expect(ropaSnapshotDate(next!)).toBeUndefined();
    expect(next?.items[1]?.variants[0]).toMatchObject({ price: 89, availability: "agotado" });
    expect((await refreshCatalog(next!, API, request([product()])))?.items).toHaveLength(1);
  });
});
