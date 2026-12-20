import { describe, expect, it, vi } from "vitest";
import { isBackup, loadCatalog, refreshCatalog, ropaSnapshotDate } from "./catalog-live";
import { storefrontCatalogUrl } from "./storefront-catalog-url";

const API = "https://nexora-pos-web.onrender.com/api/public/catalog/storefront";
const STATIC = "/catalog.json";
const photo = "/products/fotos/fajas/top-sq3003-rojo.webp";
const variant = (id: string, price: number, availability = "disponible") => ({
  id, label: "Talla S", attributes: { talla: "S", sku: "privado" }, price, availability, quantity: 23, cost: 5,
});
const makeup = { id: "m", slug: "labial", name: "Labial", category: "Maquillaje", area: "maquillaje", brand: "", description: "", imageUrl: "/labial.webp", variants: [variant("v", 100)] };
const ropa = { ...makeup, id: "r", slug: "top", area: "ropa", name: "Top", category: "Ropa deportiva", imageUrl: photo, variants: [variant("vr", 200)] };
const snapshot = { updatedAt: "2026-12-17", items: [makeup, ropa], ropaSelection: { source: "build", ids: ["r"], exportDate: "2026-12-16" } };
const incoming = { updatedAt: "2026-12-19", items: [{ ...makeup, imageUrl: "https://other.invalid/f.jpg", variants: [variant("v", 150, "pocas")] }] };
const options = { apiUrl: API, staticUrl: STATIC, storefront: true, timeoutMs: 20 };
const request = (api: (init?: RequestInit) => Promise<Response> | Response, staticValue: unknown = snapshot) =>
  vi.fn(async (url: string | URL | Request, init?: RequestInit) => url === STATIC ? Response.json(staticValue) : api(init));

describe("opt-in N1-006", () => {
  it("solo permite el endpoint HTTPS exacto en producción", () => {
    expect(storefrontCatalogUrl(API, false)).toBe(API);
    for (const url of [undefined, "", API + "/", API + "?x", API.replace("nexora-pos-web", "extrano"), API.replace("https", "http"), API.replace("https://", "https://login@"), API.replace("/storefront", ""), "http://localhost:8000/api/public/catalog/storefront"]) {
      expect(storefrontCatalogUrl(url, false)).toBe("");
    }
    expect(storefrontCatalogUrl("http://127.0.0.1:8000/api/public/catalog/storefront", true)).not.toBe("");
  });

  it("combina fichas saneadas con el lote aprobado sin duplicados ni fotos ajenas", async () => {
    const f = request(() => Response.json({ ...incoming, items: [...incoming.items,
      { ...makeup, id: "dupe", name: "No duplicar" },
      { ...makeup, id: "rv", slug: "real-nuevo", imageUrl: "https://other.invalid/unapproved.webp", variants: [variant("new", 100)] },
      { ...ropa, id: "no-aprobado", slug: "ropa-intrusa" },
    ] }));
    const c = await loadCatalog({ ...options, fetchImpl: f });
    expect(f).toHaveBeenCalledWith(API, expect.objectContaining({ method: "GET", credentials: "omit" }));
    expect(c.items.map(p => p.id)).toEqual(["m", "rv", "r"]);
    expect(c.items.map(p => p.imageUrl)).toEqual([makeup.imageUrl, null, photo]);
    expect(c.items[0]?.variants[0]).toEqual({ id: "v", label: "Talla S", attributes: { talla: "S" }, price: 150, availability: "pocas" });
    expect(JSON.stringify(c)).not.toContain("\"quantity\"");
    expect(ropaSnapshotDate(c)).toBe("2026-12-16");
  });

  it.each(["error", "lenta", "inválida"])("con API %s conserva respaldo y no incorpora cantidades", async mode => {
    const f = request((init) => mode === "error" ? new Response("", { status: 503 }) :
      mode === "inválida" ? Response.json({ items: [] }) :
        new Promise<Response>((_res, rej) => init?.signal?.addEventListener("abort", () => rej(new Error("timeout")))));
    const c = await loadCatalog({ ...options, fetchImpl: f });
    expect(isBackup(c)).toBe(true);
    expect(c.items.map(p => p.variants[0]?.price)).toEqual([100, 200]);
    expect(JSON.stringify(c)).not.toContain("\"quantity\"");
  });

  it("recupera la foto curada tras retirar y volver a introducir una ficha", async () => {
    const f = request(() => Response.json(incoming));
    const c = await loadCatalog({ ...options, fetchImpl: f });
    const next = await refreshCatalog(c, API, async () => Response.json({ ...incoming, items: [{ ...makeup, id: "nuevo", slug: "nuevo" }] }), true);
    expect(next?.items.map(p => p.id)).toEqual(["nuevo", "r"]);
    const final = await refreshCatalog(next!, API, f, true);
    expect(final?.items.map(p => p.imageUrl)).toEqual([makeup.imageUrl, photo]);
    expect(JSON.stringify(final)).not.toContain("\"quantity\"");
  });

  it("sin respaldo válido no publica una versión sin Ropa o fotos curadas", async () => {
    await expect(loadCatalog({ ...options, fetchImpl: request(() => Response.json(incoming), null) })).rejects.toThrow("Catálogo no disponible");
  });

  it("si hay colisión de id, slug o variante se conserva una sola ficha", async () => {
    for (const override of [{ id: "r" }, { slug: "top" }, { variants: [variant("vr", 150)] }]) {
      const c = await loadCatalog({ ...options, fetchImpl: request(() => Response.json({ ...incoming, items: [{ ...makeup, ...override }] })) });
      expect(c.items.map(p => p.id)).toEqual(["r"]);
    }
  });
});
