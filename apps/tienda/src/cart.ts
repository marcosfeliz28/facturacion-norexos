import { useSyncExternalStore } from "react";
import type { Area, Product, Variant } from "./types";
import { AREAS } from "./types";

export interface CartLine {
  variantId: string;
  productId: string;
  slug: string;
  name: string;
  label: string;
  price: number;
  qty: number;
}
export type Carts = Record<Area, CartLine[]>;
export type AddResult = { ok: true; carts: Carts } | { ok: false; reason: "agotado" | "area" | "variante" | "cantidad" | "limite" };

export const MAX_QTY = 99;
export const MAX_SELECTION = 20;
export const emptyCarts = (): Carts => ({ maquillaje: [], suplementos: [], "fajas-tenis": [], ropa: [] });
export const selectedLines = (carts: Carts): CartLine[] => AREAS.flatMap((area) => carts[area]);
export const selectionCount = (carts: Carts): number => new Set(selectedLines(carts).map((line) => line.productId)).size;
export const removeProduct = (carts: Carts, productId: string): Carts => ({
  ropa: carts.ropa.filter((line) => line.productId !== productId),
  maquillaje: carts.maquillaje.filter((line) => line.productId !== productId),
  suplementos: carts.suplementos.filter((line) => line.productId !== productId),
  "fajas-tenis": carts["fajas-tenis"].filter((line) => line.productId !== productId),
});

function limitSelection(carts: Carts): Carts {
  const seen = new Set<string>();
  const next = emptyCarts();
  for (const area of AREAS) for (const line of carts[area]) {
    if (!seen.has(line.productId) && seen.size >= MAX_SELECTION) continue;
    seen.add(line.productId);
    next[area].push(line);
  }
  return next;
}

/** Regla: un producto solo entra al carrito de su área; agotado no se añade. */
export function addToCart(carts: Carts, group: Area, product: Product, variantId: string, qty = 1): AddResult {
  if (product.area !== group) return { ok: false, reason: "area" };
  const variant: Variant | undefined = product.variants.find((x) => x.id === variantId);
  if (!variant) return { ok: false, reason: "variante" };
  if (variant.availability === "agotado") return { ok: false, reason: "agotado" };
  if (!Number.isInteger(qty) || qty < 1) return { ok: false, reason: "cantidad" };
  const lines = carts[group];
  const found = lines.find((l) => l.variantId === variant.id);
  if (!found && !selectedLines(carts).some((line) => line.productId === product.id) && selectionCount(carts) >= MAX_SELECTION) return { ok: false, reason: "limite" };
  const next = found
    ? lines.map((l) => (l === found ? { ...l, qty: Math.min(MAX_QTY, l.qty + qty) } : l))
    : [...lines, { variantId: variant.id, productId: product.id, slug: product.slug, name: product.name, label: variant.label, price: variant.price, qty: Math.min(MAX_QTY, qty) }];
  return { ok: true, carts: { ...carts, [group]: next } };
}

export function setQty(carts: Carts, group: Area, variantId: string, qty: number): Carts {
  const lines = carts[group]
    .map((l) => (l.variantId === variantId ? { ...l, qty: Math.min(MAX_QTY, Math.floor(qty)) } : l))
    .filter((l) => l.qty > 0);
  return { ...carts, [group]: lines };
}

export const clearGroup = (carts: Carts, group: Area): Carts => ({ ...carts, [group]: [] });

/** Total del grupo en centavos redondeados a 2 decimales (precio ya incluye ITBIS). */
export function groupTotal(lines: CartLine[]): number {
  return Math.round(lines.reduce((s, l) => s + Math.round(l.price * 100) * l.qty, 0)) / 100;
}
export const groupCount = (lines: CartLine[]): number => lines.reduce((s, l) => s + l.qty, 0);

// --- saneamiento de lo guardado ---
const MAX_TEXT = 200;
const text = (v: unknown): v is string => typeof v === "string" && v.trim().length > 0;

/**
 * Convierte lo que haya en el almacenamiento en líneas válidas: cantidad entera 1..99,
 * precio finito y no negativo, textos presentes (acotados). Lo que no sirve se descarta.
 * El precio guardado es solo un respaldo: al mostrar el carrito se contrasta con el catálogo.
 */
export function sanitizeLine(raw: unknown): CartLine | null {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return null;
  const l = raw as Record<string, unknown>;
  if (!text(l.variantId) || !text(l.productId) || !text(l.slug) || !text(l.name)) return null;
  if (typeof l.price !== "number" || !Number.isFinite(l.price) || l.price < 0) return null;
  if (typeof l.qty !== "number" || !Number.isFinite(l.qty)) return null;
  const qty = Math.min(MAX_QTY, Math.floor(l.qty));
  if (qty < 1) return null;
  const clip = (s: string) => s.slice(0, MAX_TEXT);
  return {
    variantId: clip(l.variantId), productId: clip(l.productId), slug: clip(l.slug), name: clip(l.name),
    label: typeof l.label === "string" ? clip(l.label) : "", price: l.price, qty,
  };
}

export function sanitizeCarts(raw: unknown): Carts {
  const out = emptyCarts();
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return out;
  const p = raw as Record<string, unknown>;
  for (const a of AREAS) {
    if (!Array.isArray(p[a])) continue;
    const seen = new Set<string>();
    for (const item of p[a] as unknown[]) {
      const line = sanitizeLine(item);
      if (!line || seen.has(line.variantId)) continue;
      seen.add(line.variantId);
      out[a].push(line);
    }
  }
  return limitSelection(out);
}

/**
 * Texto del campo de cantidad → cantidad válida (entero 1..99) o null si todavía no lo es
 * (vacío, 0, negativo, no numérico). Con null el carrito conserva la cantidad anterior:
 * el campo puede quedar vacío mientras se escribe y la línea no desaparece.
 */
export function parseQtyDraft(raw: string): number | null {
  if (raw.trim() === "") return null;
  const n = Number(raw);
  if (!Number.isFinite(n)) return null;
  const qty = Math.min(MAX_QTY, Math.floor(n));
  return qty >= 1 ? qty : null;
}

// --- persistencia y store ---
const KEY = "tienda.carts.v1";

/** Lee y sanea el almacenamiento. null = no se pudo leer (no se debe tomar por «carrito vacío»). */
function readStored(storage?: Pick<Storage, "getItem">): Carts | null {
  try {
    const raw = (storage ?? localStorage).getItem(KEY);
    return raw ? sanitizeCarts(JSON.parse(raw)) : emptyCarts();
  } catch {
    return null;
  }
}

export function loadCarts(storage?: Pick<Storage, "getItem">): Carts {
  try {
    const raw = (storage ?? localStorage).getItem(KEY);
    return raw ? sanitizeCarts(JSON.parse(raw)) : emptyCarts();
  } catch {
    return emptyCarts();
  }
}
// Si el último guardado falló (cuota llena, modo privado), lo guardado ya no es la verdad: la memoria sí.
const backupKey = KEY + ".tab";
let persistence: "local" | "session" | "memory" = "local";
export const cartPersistence = () => persistence;
export const cartSaveLabel = () => persistence === "local" ? "Guardado en este navegador" :
  persistence === "session" ? "Guardado solo en esta pestaña" : "No se pudo guardar. Mantén abierta esta página.";

function restoredCart(): Carts {
  let raw: string | null = null;
  try { raw = localStorage.getItem(KEY); } catch { /* Puede quedar respaldo. */ }
  try {
    const tab = sessionStorage.getItem(backupKey);
    if (tab) {
      const backup = JSON.parse(tab);
      if (backup.base === raw && backup.carts) {
        persistence = "session";
        return sanitizeCarts(backup.carts);
      }
      sessionStorage.removeItem(backupKey);
    }
  } catch { /* Se conserva el almacenamiento principal. */ }
  return loadCarts();
}
function saveCarts(c: Carts) {
  let base: string | null = null;
  try {
    base = localStorage.getItem(KEY);
    const data = JSON.stringify(c);
    localStorage.setItem(KEY, data);
    if (localStorage.getItem(KEY) !== data) throw Error("Guardado incompleto");
    persistence = "local";
  } catch {
    persistence = "memory";
    try {
      const data = JSON.stringify({base, carts:c});
      sessionStorage.setItem(backupKey, data);
      if (sessionStorage.getItem(backupKey) === data) persistence = "session";
    } catch { /* El aviso informa de que solo queda en memoria. */ }
    return;
  }
  try { sessionStorage.removeItem(backupKey); } catch { /* Guardado local confirmado. */ }
}

let state: Carts | null = null;
const listeners = new Set<() => void>();
const get = (): Carts => (state ??= restoredCart());
export const getCartsSnapshot = get;
const notify = () => listeners.forEach((l) => l());

/**
 * Toma el carrito guardado (lo que escribió otra pestaña) y avisa si cambió.
 * Si el almacenamiento no se puede leer conserva el de memoria.
 */
export function syncFromStorage(): boolean {
  const stored = persistence !== "local" ? null : readStored();
  if (!stored) return false;
  if (state && JSON.stringify(stored) === JSON.stringify(state)) return false;
  state = stored;
  notify();
  return true;
}
function onStorage(e: StorageEvent) {
  if (e.key === null || e.key === KEY) syncFromStorage();
}
export function subscribeCarts(cb: () => void): () => void {
  if (listeners.size === 0 && typeof window !== "undefined") { window.addEventListener("storage", onStorage); window.addEventListener("pageshow", syncFromStorage); }
  listeners.add(cb);
  return () => {
    listeners.delete(cb);
    if (listeners.size === 0 && typeof window !== "undefined") { window.removeEventListener("storage", onStorage); window.removeEventListener("pageshow", syncFromStorage); }
  };
}

export function setCarts(c: Carts) {
  state = limitSelection(c);
  saveCarts(state);
  notify();
}
export function useCarts(): Carts {
  return useSyncExternalStore(subscribeCarts, get, emptyCarts);
}
/** Cada cambio parte de lo último guardado, para no pisar lo que otra pestaña haya escrito. */
function fresh(): Carts {
  const stored = persistence !== "local" ? null : readStored();
  if (stored) state = stored;
  return get();
}
export function add(group: Area, product: Product, variantId: string, qty = 1): AddResult {
  const r = addToCart(fresh(), group, product, variantId, qty);
  if (r.ok) setCarts(r.carts);
  return r;
}
/** Cambia la cantidad de una línea (entero 1..99). Para quitarla se usa `removeLine`. */
export function changeQty(group: Area, variantId: string, qty: number) {
  if (qty >= 1) setCarts(setQty(fresh(), group, variantId, qty));
}
export function removeLine(group: Area, variantId: string) {
  setCarts(setQty(fresh(), group, variantId, 0));
}
export function clearAreaCart(group: Area) {
  setCarts(clearGroup(fresh(), group));
}

export function removeSelection(id: string) { setCarts(removeProduct(fresh(), id)); }
