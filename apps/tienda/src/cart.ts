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
export const emptyCarts = (): Carts => ({ maquillaje: [], suplementos: [], "fajas-tenis": [] });
export const selectedLines = (carts: Carts): CartLine[] => AREAS.flatMap((area) => carts[area]);
export const selectionCount = (carts: Carts): number => new Set(selectedLines(carts).map((line) => line.productId)).size;
export const removeProduct = (carts: Carts, productId: string): Carts => ({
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

// --- persistencia y store ---
const KEY = "tienda.carts.v1";

export function loadCarts(storage?: Pick<Storage, "getItem">): Carts {
  try {
    const raw = (storage ?? localStorage).getItem(KEY);
    if (!raw) return emptyCarts();
    const p = JSON.parse(raw) as Partial<Carts>;
    const out = emptyCarts();
    for (const a of AREAS) if (Array.isArray(p[a])) out[a] = p[a]!.filter((l) => l && typeof l.price === "number" && l.qty > 0);
    return limitSelection(out);
  } catch {
    return emptyCarts();
  }
}
function saveCarts(c: Carts) {
  try {
    localStorage.setItem(KEY, JSON.stringify(c));
  } catch {
    /* sin almacenamiento: el carrito vive solo en memoria */
  }
}

let state: Carts | null = null;
const listeners = new Set<() => void>();
const get = (): Carts => (state ??= loadCarts());
export function setCarts(c: Carts) {
  state = limitSelection(c);
  saveCarts(state);
  listeners.forEach((l) => l());
}
export function useCarts(): Carts {
  return useSyncExternalStore((cb) => (listeners.add(cb), () => listeners.delete(cb)), get, emptyCarts);
}
export function add(group: Area, product: Product, variantId: string, qty = 1): AddResult {
  const r = addToCart(get(), group, product, variantId, qty);
  if (r.ok) setCarts(r.carts);
  return r;
}
