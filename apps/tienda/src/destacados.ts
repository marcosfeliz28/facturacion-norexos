import { useEffect, useState } from "react";
import { API_URL } from "./api";
import type { Catalog, Product, Variant } from "./types";

// Más vendidos y super especiales: salen del sistema de ventas (GET …/public/catalog/destacados).
// Sin la API conectada no existen: nunca se inventan ni se guardan en la copia estática.
export const HIGHLIGHTS_URL = API_URL && `${API_URL.replace(/\/+$/, "")}/destacados`;
const FRESH_MS = 300_000;

export interface Drop { product: Product; variant: Variant; before: number }
export interface Highlights { top: Product[]; drops: Drop[] }

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

const valid = (raw: unknown): raw is { masVendidos: unknown[]; superEspeciales: unknown[] } =>
  isObj(raw) && Array.isArray(raw.masVendidos) && Array.isArray(raw.superEspeciales);

/** Cruza la respuesta con el catálogo en pantalla: ese precio y esa disponibilidad mandan. */
export function matchHighlights(raw: unknown, catalog: Catalog): Highlights {
  if (!valid(raw)) throw new Error("Formato incorrecto");
  const byId = new Map(catalog.items.map((p) => [p.id, p]));
  const top = [...new Set(raw.masVendidos)].map((id) => byId.get(id as string))
    .filter((p): p is Product => !!p && p.variants.some((v) => v.availability !== "agotado")).slice(0, 10);
  const drops: Drop[] = [];
  for (const d of raw.superEspeciales) {
    if (!isObj(d) || typeof d.antes !== "number" || !Number.isFinite(d.antes)) continue;
    const product = byId.get(d.productId as string);
    const variant = product?.variants.find((v) => v.id === d.variantId);
    if (!product || !variant || variant.availability === "agotado" || variant.price !== d.ahora || d.antes <= variant.price) continue;
    if (!drops.some((x) => x.product.id === product.id)) drops.push({ product, variant, before: d.antes });
  }
  return { top, drops };
}

let cache: { at: number; raw: Promise<unknown> } | null = null;
export function loadHighlights(): Promise<unknown> {
  if (cache && Date.now() - cache.at < FRESH_MS) return cache.raw;
  const raw = fetch(HIGHLIGHTS_URL, { credentials: "omit", signal: AbortSignal.timeout(8000) }).then((r) => {
    if (!r.ok) throw new Error(`No disponible (${r.status})`);
    return r.json() as Promise<unknown>;
  }).then((body) => {
    // Un 200 con formato malo no se guarda: «Reintentar» debe volver a pedirlo.
    if (!valid(body)) throw new Error("Formato incorrecto");
    return body;
  });
  cache = { at: Date.now(), raw };
  raw.catch(() => { cache = null; });
  return raw;
}

export type HighlightsState = { status: "cargando" | "error" } | ({ status: "listo" } & Highlights);

export function useHighlights(catalog: Catalog): HighlightsState & { retry: () => void } {
  const [state, set] = useState<HighlightsState>({ status: HIGHLIGHTS_URL ? "cargando" : "error" });
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (!HIGHLIGHTS_URL) return;
    let live = true;
    loadHighlights().then((raw) => matchHighlights(raw, catalog)).then(
      (h) => { if (live) set({ status: "listo", ...h }); },
      () => { if (live) set({ status: "error" }); },
    );
    return () => { live = false; };
  }, [catalog, attempt]);
  return { ...state, retry: () => { set({ status: "cargando" }); setAttempt((n) => n + 1); } };
}
