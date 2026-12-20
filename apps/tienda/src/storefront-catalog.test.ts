import { describe, expect, it, vi } from "vitest";
import { isBackup, loadCatalog, refreshCatalog, ropaSnapshotDate } from "./catalog-live";
import { storefrontCatalogUrl } from "./storefront-catalog-url";

const API = "https://nexora-pos-web.onrender.com/api/public/catalog/storefront";
const STATIC = "/catalog.json";
const photo = "/products/fotos/fajas/top-sq3003-rojo.webp";
const variant = (id: string, price = 100, availability = "disponible") => ({
  id, label: "Talla S", attributes: { talla: "S", sku: "sintético" }, price, availability, quantity: 23, cost: 5,
});
const makeup = { id: "m", slug: "labial", name: "Labial", category: "Maquillaje", area: "maquillaje", brand: "", description: "Estática", imageUrl: "/labial.webp", variants: [variant("v")] };
const ropa = { ...makeup, id: "r", slug: "top", area: "ropa", name: "Top", category: "Ropa deportiva", imageUrl: photo, variants: [variant("vr", 200)] };
const snapshot = { updatedAt: "2026-12-17", items: [makeup, ropa], ropaSelection: { source: "build", ids: ["r"], exportDate: "2026-12-16" } };
const novel = (id: string) => ({ ...makeup, id, slug: id, variants: [variant(`v-${id}`)] });
const different = { ...makeup, name: "Otro nombre", description: "Otra descripción", imageUrl: "/otra.webp", variants: [variant("v", 150, "pocas")] };
const payload = (...items: unknown[]) => Response.json({ updatedAt: "2026-12-19", items });
const options = { apiUrl: API, staticUrl: STATIC, storefront: true, timeoutMs: 20 };
const request = (api: (init?: RequestInit) => Promise<Response> | Response, staticValue: unknown = snapshot) =>
  vi.fn(async (url: string | URL | Request, init?: RequestInit) => url === STATIC ? Response.json(staticValue) : api(init));
const approved = ["nueva", "segunda"];
const prices = (items: readonly { variants: readonly { price: number }[] }[]) => items.map(p => p.variants[0]?.price);

describe("N1-011: escaparate solo agregar", () => {
  it("solo permite el endpoint HTTPS exacto en producción", () => {
    expect(storefrontCatalogUrl(API, false)).toBe(API);
    for (const url of [undefined, "", API + "/", API + "?x", API.replace("nexora-pos-web", "extrano"), API.replace("https", "http"), API.replace("https://", "https://login@"), API.replace("/storefront", ""), "http://localhost:8000/api/public/catalog/storefront"]) {
      expect(storefrontCatalogUrl(url, false)).toBe("");
    }
    expect(storefrontCatalogUrl("http://127.0.0.1:8000/api/public/catalog/storefront", true)).not.toBe("");
  });

  it("sin URL o lista aprobada no consulta el API ni activa refrescos", async () => {
    for (const o of [{ ...options }, { ...options, apiUrl: "", storefrontApprovedIds: approved }]) {
      const f = request(() => payload(novel("nueva")));
      const result = await loadCatalog({ ...o, fetchImpl: f });
      expect(result.items.map(p => p.id)).toEqual(["m", "r"]);
      expect(isBackup(result)).toBe(false);
      expect(f).toHaveBeenCalledTimes(1);
      expect(await refreshCatalog(result, o.apiUrl, f, true)).toBeNull();
      expect(f).toHaveBeenCalledTimes(1);
    }
  });

  it("conserva íntegra la copia estática y solo suma fichas aprobadas válidas", async () => {
    const base = await loadCatalog({ ...options, fetchImpl: request(() => payload()) });
    const f = request(() => payload(different, novel("nueva"), novel("ignorada"), {
      ...ropa, id: "segunda", slug: "ropa-intrusa", variants: [variant("v-ropa-intrusa")],
    }));
    const result = await loadCatalog({ ...options, storefrontApprovedIds: [...approved, "m"], fetchImpl: f });
    expect(f).toHaveBeenCalledWith(API, expect.objectContaining({ method: "GET", credentials: "omit" }));
    expect(result.items.map(p => p.id)).toEqual(["m", "r", "nueva"]);
    expect(result.items.slice(0, 2)).toEqual(base.items);
    expect(result.items[2]?.imageUrl).toBeNull();
    expect(result.updatedAt).toBe(snapshot.updatedAt);
    expect(JSON.stringify(result)).not.toMatch(/"(quantity|cost|sku)"/);
    expect(ropaSnapshotDate(result)).toBe("2026-12-16");
  });

  it("conserva las 56 fichas Ropa de un lote sintético, en orden y con sus fotos", async () => {
    const clothes = Array.from({ length: 56 }, (_, i) => ({
      ...ropa, id: `ropa-${i}`, slug: `ropa-${i}`, variants: [variant(`variante-ropa-${i}`, 100 + i)],
    }));
    const catalog = { ...snapshot, items: [makeup, ...clothes], ropaSelection: { ...snapshot.ropaSelection, ids: clothes.map(p => p.id) } };
    const base = await loadCatalog({ ...options, fetchImpl: request(() => payload(), catalog) });
    const f = request(() => payload(novel("nueva"), { ...clothes[0], name: "No mostrar" }), catalog);
    const result = await loadCatalog({ ...options, fetchImpl: f, storefrontApprovedIds: ["nueva", "ropa-0"] });
    expect(result.items.filter(p => p.area === "ropa")).toHaveLength(56);
    expect(result.items.slice(0, 57)).toStrictEqual(base.items);
    expect(ropaSnapshotDate(result)).toBe("2026-12-16");
  });

  it.each(["error", "lenta", "inválida", "mezcla inválida"])("con API %s entrega solo estática", async mode => {
    const f = request((init) => mode === "error" ? new Response("", { status: 503 }) :
      mode === "inválida" ? Response.json({ items: [] }) :
        mode === "mezcla inválida" ? payload(novel("nueva"), { id: "incorrecta" }) :
          new Promise<Response>((_res, rej) => init?.signal?.addEventListener("abort", () => rej(new Error("timeout")))));
    const result = await loadCatalog({ ...options, storefrontApprovedIds: approved, fetchImpl: f });
    expect(isBackup(result)).toBe(true);
    expect(prices(result.items)).toEqual([100, 200]);
    expect(ropaSnapshotDate(result)).toBe("2026-12-16");
  });

  it("refresco usa la base original antes, durante y después de un fallo", async () => {
    const base = await loadCatalog({ ...options, storefrontApprovedIds: approved, fetchImpl: request(() => payload(novel("nueva"), different)) });
    expect(base.items.map(p => p.id)).toEqual(["m", "r", "nueva"]);
    const invalid = await refreshCatalog(base, API, async () => Response.json({ items: [] }), true);
    expect(invalid?.items.map(p => p.id)).toEqual(["m", "r"]);
    expect(isBackup(invalid!)).toBe(true);
    const recovered = await refreshCatalog(invalid!, API, async () => payload(novel("segunda")), true);
    expect(recovered?.items.map(p => p.id)).toEqual(["m", "r", "segunda"]);
    expect(ropaSnapshotDate(recovered!)).toBe("2026-12-16");
    const timedOut = refreshCatalog(recovered!, API, async (_url, init) =>
      new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener("abort", () => reject(new Error("timeout")));
      }), true);
    expect((await timedOut)?.items.map(p => p.id)).toEqual(["m", "r"]);
  }, 7000);

  it("sin respaldo válido nunca sirve ni consulta el API, incluso al refrescar", async () => {
    for (const raw of [null, { ...snapshot, items: [makeup, { id: "inválida" }] }]) {
      const f = request(() => payload(novel("nueva")), raw);
      await expect(loadCatalog({ ...options, storefrontApprovedIds: approved, fetchImpl: f })).rejects.toThrow("Catálogo no disponible");
      expect(f).toHaveBeenCalledTimes(1);
    }
    const f = vi.fn(async () => payload(novel("nueva")));
    expect(await refreshCatalog({ updatedAt: snapshot.updatedAt, items: [] }, API, f, true)).toBeNull();
    expect(f).not.toHaveBeenCalled();
  });

  it("no duplica id, slug ni variante contra la copia o entre altas", async () => {
    const f = request(() => payload(
      { ...novel("dup-slug"), slug: makeup.slug },
      { ...novel("dup-variante"), variants: [variant("vr")] },
      { ...novel("r"), slug: "alterada" },
      novel("nueva"),
      { ...novel("nueva"), slug: "otro-slug" },
      { ...novel("segunda"), slug: "nueva" },
      { ...novel("tercera"), variants: [variant("v-nueva")] },
      { ...novel("cuarta"), variants: [variant("v-dup"), variant("v-dup")] },
    ));
    const result = await loadCatalog({ ...options, storefrontApprovedIds: [...approved, "r", "dup-slug", "dup-variante", "tercera", "cuarta"], fetchImpl: f });
    expect(result.items.map(p => p.id)).toEqual(["m", "r", "nueva"]);
  });
});
