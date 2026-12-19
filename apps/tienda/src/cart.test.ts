import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { emptyCarts, loadCarts, parseQtyDraft, sanitizeCarts, syncFromStorage, type CartLine } from "./cart";

const line = (o: Record<string, unknown> = {}) => ({ variantId: "v1", productId: "p1", slug: "labial-p1", name: "Labial", label: "Rojo", price: 650, qty: 2, ...o });
const stored = (maquillaje: unknown[]) => JSON.stringify({ ...emptyCarts(), maquillaje });
const load = (maquillaje: unknown[]) => loadCarts({ getItem: () => stored(maquillaje) }).maquillaje;

describe("E-13: el carrito leído de localStorage se sanea", () => {
  it("no rompe un carrito válido", () => {
    expect(load([line()])).toEqual([line() as CartLine]);
  });
  it("acota la cantidad a enteros 1..99", () => {
    expect(load([line({ qty: 1e15 })])[0]!.qty).toBe(99);
    expect(load([line({ qty: 2.7 })])[0]!.qty).toBe(2);
    expect(load([line({ qty: 99 })])[0]!.qty).toBe(99);
  });
  it("descarta cantidades inválidas", () => {
    for (const qty of [0, -3, 0.4, "5", null, NaN, Infinity, undefined]) expect(load([line({ qty })])).toHaveLength(0);
  });
  it("descarta precios negativos, no numéricos o infinitos", () => {
    for (const price of [-500, "650", null, Infinity, undefined]) expect(load([line({ price })])).toHaveLength(0);
    expect(load([line({ price: 0 })])).toHaveLength(1);
  });
  it("descarta líneas sin identificadores o nombre", () => {
    for (const k of ["variantId", "productId", "slug", "name"]) expect(load([line({ [k]: "" }), line({ [k]: 7 }), line({ [k]: undefined })])).toHaveLength(0);
    expect(load([null, 3, "x", [], line()])).toHaveLength(1);
  });
  it("descarta variantes repetidas y acota textos largos", () => {
    expect(load([line(), line({ qty: 5 })])).toHaveLength(1);
    expect(load([line({ name: "x".repeat(5000) })])[0]!.name.length).toBeLessThanOrEqual(200);
  });
  it("sanitizeCarts tolera formas raras", () => {
    expect(sanitizeCarts(null)).toEqual(emptyCarts());
    expect(sanitizeCarts([])).toEqual(emptyCarts());
    expect(sanitizeCarts({ maquillaje: "x", suplementos: null })).toEqual(emptyCarts());
  });
});

describe("E-01: borrar el campo de cantidad no elimina la línea", () => {
  it("un campo vacío o inválido no es una cantidad (se queda la anterior)", () => {
    for (const text of ["", "   ", "0", "-3", "abc", "0.5"]) expect(parseQtyDraft(text)).toBeNull();
  });
  it("cantidades válidas se acotan a 1..99 y se redondean hacia abajo", () => {
    expect(parseQtyDraft("5")).toBe(5);
    expect(parseQtyDraft("2.7")).toBe(2);
    expect(parseQtyDraft("999")).toBe(99);
    expect(parseQtyDraft("1e2")).toBe(99);
    expect(parseQtyDraft(" 7 ")).toBe(7);
  });
});

describe("E-02: sincronización entre pestañas", () => {
  afterEach(() => vi.unstubAllGlobals());
  beforeEach(() => vi.resetModules());
  const fakeStorage = (initial?: string) => {
    let value = initial ?? null;
    return { getItem: () => value, setItem: (_k: string, v: string) => { value = v; }, set: (v: string | null) => { value = v; } };
  };

  it("syncFromStorage toma lo que otra pestaña guardó y avisa a los oyentes", async () => {
    const mod = await import("./cart");
    const ls = fakeStorage();
    vi.stubGlobal("localStorage", ls);
    mod.syncFromStorage();
    ls.set(stored([line()]));
    const seen = vi.fn();
    const off = mod.subscribeCarts(seen);
    expect(mod.syncFromStorage()).toBe(true);
    expect(seen).toHaveBeenCalledTimes(1);
    expect(mod.getCartsSnapshot().maquillaje).toHaveLength(1);
    // Sin cambios: no avisa de nuevo (evita renders de más).
    expect(mod.syncFromStorage()).toBe(false);
    expect(seen).toHaveBeenCalledTimes(1);
    off();
  });

  it("si el almacenamiento falla no borra el carrito en memoria", async () => {
    const mod = await import("./cart");
    const ls = fakeStorage(stored([line()]));
    vi.stubGlobal("localStorage", ls);
    mod.syncFromStorage();
    expect(mod.getCartsSnapshot().maquillaje).toHaveLength(1);
    vi.stubGlobal("localStorage", { getItem: () => { throw new Error("bloqueado"); } });
    expect(mod.syncFromStorage()).toBe(false);
    expect(mod.getCartsSnapshot().maquillaje).toHaveLength(1);
  });

  it("añadir en una pestaña con datos viejos no pisa lo que guardó la otra", async () => {
    const mod = await import("./cart");
    const ls = fakeStorage();
    vi.stubGlobal("localStorage", ls);
    mod.syncFromStorage();
    // La otra pestaña añadió un producto de maquillaje sin que esta lo supiera.
    ls.set(stored([line()]));
    const sup = { id: "p9", slug: "whey-p9", name: "Whey", brand: "M", description: "", area: "suplementos" as const, category: "Proteínas", imageUrl: null, variants: [{ id: "v9", label: "Único", attributes: {}, price: 100, availability: "disponible" as const }] };
    expect(mod.add("suplementos", sup, "v9").ok).toBe(true);
    const saved = JSON.parse(ls.getItem()!);
    expect(saved.maquillaje).toHaveLength(1);
    expect(saved.suplementos).toHaveLength(1);
  });

  it("si guardar falla (cuota llena) y leer da null, el carrito en memoria no se borra", async () => {
    vi.resetModules();
    const mod = await import("./cart");
    vi.stubGlobal("localStorage", { getItem: () => null, setItem: () => { throw new Error("cuota"); } });
    const mk = (id: string, area: "maquillaje" | "suplementos") => ({ id, slug: id, name: id, brand: "M", description: "", area, category: "C", imageUrl: null, variants: [{ id: `v-${id}`, label: "Único", attributes: {}, price: 10, availability: "disponible" as const }] });
    expect(mod.add("maquillaje", mk("a", "maquillaje"), "v-a").ok).toBe(true);
    expect(mod.add("suplementos", mk("b", "suplementos"), "v-b").ok).toBe(true);
    expect(mod.getCartsSnapshot().maquillaje).toHaveLength(1);
    expect(mod.getCartsSnapshot().suplementos).toHaveLength(1);
  });

  it("changeQty y removeLine actúan sobre el estado más reciente", async () => {
    const mod = await import("./cart");
    const ls = fakeStorage(stored([line(), line({ variantId: "v2", productId: "p2", slug: "b-p2", name: "B" })]));
    vi.stubGlobal("localStorage", ls);
    mod.syncFromStorage();
    mod.changeQty("maquillaje", "v1", 7);
    expect(JSON.parse(ls.getItem()!).maquillaje[0].qty).toBe(7);
    mod.removeLine("maquillaje", "v2");
    expect(JSON.parse(ls.getItem()!).maquillaje).toHaveLength(1);
  });
});

describe("syncFromStorage sin DOM", () => {
  it("no falla si no hay localStorage", () => {
    expect(syncFromStorage()).toBe(false);
  });
});

it("recupera la selección en la pestaña si no hay espacio local", async () => {
  const tab = new Map<string,string>();
  vi.stubGlobal("sessionStorage",{getItem:(k:string)=>tab.get(k)??null,setItem:(k:string,v:string)=>tab.set(k,v),removeItem:(k:string)=>tab.delete(k)});
  vi.stubGlobal("localStorage",{getItem:()=>null,setItem:()=>{throw Error("cuota")}});
  try {
    vi.resetModules();
    const cart = await import("./cart");
    cart.setCarts(cart.sanitizeCarts(JSON.parse(stored([line()]))));
    vi.resetModules();
    const restored = await import("./cart");
    expect(restored.getCartsSnapshot().maquillaje).toHaveLength(1);
    expect(restored.cartPersistence()).toBe("session");
  } finally { vi.unstubAllGlobals(); vi.resetModules(); }
});
