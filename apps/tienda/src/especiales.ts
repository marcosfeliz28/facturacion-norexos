import { useEffect, useState } from "react";
import { findProduct } from "./api";
import type { Catalog, Product } from "./types";

// Sección «Especiales». El JSON publicado (public/especiales/especiales.json) NUNCA lleva precios:
// solo dice qué foto y qué productos (por slug). El precio y la disponibilidad se leen del catálogo
// cargado en el momento de mostrar. Un especial no cambia precios ni crea descuentos.

export const ESPECIALES_URL = "/especiales/especiales.json";
const ID = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const SLUG = ID;
const FECHA = /^\d{4}-\d{2}-\d{2}$/;

export interface Especial {
  id: string;
  titulo: string;
  /** Siempre `/especiales/<id>.webp`. */
  foto: string;
  productos: string[];
  nota?: string;
  /** Último día vigente (YYYY-MM-DD, hora de Santo Domingo, inclusive). */
  hasta?: string;
}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

export function validDate(text: string): boolean {
  if (!FECHA.test(text)) return false;
  const d = new Date(`${text}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === text;
}

/** Copia campo por campo (lista blanca): un `precio` o cualquier otro campo colado en el JSON se descarta. */
export function sanitizeEspeciales(raw: unknown): Especial[] {
  const list = isObj(raw) ? raw.especiales : raw;
  if (!Array.isArray(list)) return [];
  const seen = new Set<string>();
  const out: Especial[] = [];
  for (const r of list) {
    if (!isObj(r)) continue;
    const { id, titulo, foto, productos, nota, hasta } = r;
    if (typeof id !== "string" || !ID.test(id) || seen.has(id)) continue;
    if (typeof titulo !== "string" || !titulo.trim()) continue;
    if (foto !== `/especiales/${id}.webp`) continue;
    if (!Array.isArray(productos)) continue;
    const slugs = [...new Set(productos.filter((s): s is string => typeof s === "string" && SLUG.test(s)))];
    if (!slugs.length) continue;
    seen.add(id);
    out.push({
      id, titulo: titulo.trim(), foto, productos: slugs,
      ...(typeof nota === "string" && nota.trim() ? { nota: nota.trim() } : {}),
      ...(typeof hasta === "string" && validDate(hasta) ? { hasta } : {}),
    });
  }
  return out;
}

const DR_DAY = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Santo_Domingo", year: "numeric", month: "2-digit", day: "2-digit" });

/** Fecha de hoy en Santo Domingo como YYYY-MM-DD. */
export function todayDR(now: Date): string {
  return DR_DAY.format(now);
}

/** Vigente hasta el final del día `hasta` (hora de Santo Domingo). Sin `hasta`, no vence. */
export function isVigente(e: Pick<Especial, "hasta">, now: Date): boolean {
  return !e.hasta || todayDR(now) <= e.hasta;
}

export interface EspecialVisible { especial: Especial; productos: Product[] }

/**
 * Lo que se muestra: especiales vigentes, con los productos que aún existen en el catálogo
 * (un slug que ya no existe se omite). Un especial sin ningún producto existente no se muestra.
 */
export function especialesVisibles(list: readonly Especial[], catalog: Catalog, now: Date): EspecialVisible[] {
  const out: EspecialVisible[] = [];
  for (const especial of list) {
    if (!isVigente(especial, now)) continue;
    const productos = especial.productos.map((s) => findProduct(catalog, s)).filter((p): p is Product => p !== null);
    if (productos.length) out.push({ especial, productos });
  }
  return out;
}

/** El menú solo muestra «Especiales» si hay al menos uno vigente (sin mirar el catálogo, que puede estar cargando). */
export const hayEspecialesVigentes = (list: readonly Especial[], now: Date): boolean => list.some((e) => isVigente(e, now));

/**
 * Enlace del menú: con el catálogo cargado, solo si la página tendría algo que mostrar; mientras carga,
 * basta con que haya un especial vigente. Así el enlace nunca lleva a una página vacía por slugs desaparecidos.
 */
export const mostrarEnlaceEspeciales = (list: readonly Especial[], catalog: Catalog | undefined, now: Date): boolean =>
  catalog ? especialesVisibles(list, catalog, now).length > 0 : hayEspecialesVigentes(list, now);

export async function loadEspeciales(fetchImpl: typeof fetch = fetch, url = ESPECIALES_URL): Promise<Especial[]> {
  try {
    const r = await fetchImpl(url, { method: "GET", headers: { accept: "application/json" }, credentials: "omit" });
    if (!r.ok) return [];
    return sanitizeEspeciales(await r.json());
  } catch {
    return []; // sin archivo o roto: la tienda sigue igual, sin especiales
  }
}

let cache: Promise<Especial[]> | null = null;

/** `null` mientras carga; luego la lista (vacía si no hay o falló). */
export function useEspeciales(): Especial[] | null {
  const [list, setList] = useState<Especial[] | null>(null);
  useEffect(() => {
    let live = true;
    cache ??= loadEspeciales();
    void cache.then((l) => { if (live) setList(l); });
    return () => { live = false; };
  }, []);
  return list;
}
