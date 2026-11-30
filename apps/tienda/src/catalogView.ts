import type { Product } from "./types";

/** Tamaño de cada tanda del listado (contrato #51B: 12 y +12 por acción). */
export const PAGE_SIZE = 12;

export type CatalogFilters = { q: string; cat: string };

/** Lo que se guarda en history.state de la entrada del listado para el retorno desde una ficha. */
export type ReturnState = { key: string; visible: number; originId: string | null; scrollY: number };

export const STATE_KEY = "tienda51b";

/** Lee búsqueda y categoría de la URL; una categoría que no existe en el área se ignora. */
export function readFilters(search: string, cats: readonly string[]): CatalogFilters {
  const params = new URLSearchParams(search);
  const q = params.get("q") ?? "";
  const cat = params.get("cat") ?? "";
  return { q, cat: cats.includes(cat) ? cat : "" };
}

/** Cadena de consulta ("" o "?q=…&cat=…") para los filtros activos. */
export function filtersToSearch(filters: CatalogFilters): string {
  const params = new URLSearchParams();
  if (filters.q.trim()) params.set("q", filters.q);
  if (filters.cat) params.set("cat", filters.cat);
  const text = params.toString();
  return text ? `?${text}` : "";
}

/** Mismo criterio de filtrado que tenía el listado; el total sale SIEMPRE de este resultado. */
export function filterProducts(items: readonly Product[], filters: CatalogFilters): Product[] {
  const term = filters.q.trim().toLowerCase();
  return items.filter((p) => (!filters.cat || p.category === filters.cat) && `${p.name} ${p.brand}`.toLowerCase().includes(term));
}

/** Cuántas tarjetas montar: lo pedido, mínimo 12 y nunca más que el total filtrado. */
export function visibleCount(total: number, requested: number): number {
  const wanted = Number.isFinite(requested) ? Math.max(PAGE_SIZE, Math.floor(requested)) : PAGE_SIZE;
  return Math.min(total, wanted);
}

export function rangeLabel(shown: number, total: number): string {
  if (total === 0) return "0 productos con este filtro";
  const noun = total === 1 ? "producto" : "productos";
  return shown >= total ? `Mostrando los ${total} ${noun}` : `Mostrando 1–${shown} de ${total} ${noun}`;
}

export function readReturnState(state: unknown, key: string): ReturnState | null {
  const saved = (state as Record<string, unknown> | null)?.[STATE_KEY] as Partial<ReturnState> | undefined;
  if (!saved || saved.key !== key) return null;
  const visible = Number(saved.visible);
  const scrollY = Number(saved.scrollY);
  if (!Number.isFinite(visible) || visible < PAGE_SIZE) return null;
  return { key, visible: Math.floor(visible), originId: typeof saved.originId === "string" ? saved.originId : null, scrollY: Number.isFinite(scrollY) && scrollY > 0 ? scrollY : 0 };
}

/** Escribe el estado de retorno sin añadir entradas al historial. */
export function persistReturnState(next: ReturnState, url: string): void {
  try {
    const current = (window.history.state ?? {}) as Record<string, unknown>;
    window.history.replaceState({ ...current, [STATE_KEY]: next }, "", url);
  } catch { /* historial no disponible: el listado funciona sin retorno exacto */ }
}
