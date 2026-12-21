// N1-023 (preflight): política de fusión de la copia estática con la vitrina en
// vivo (GET /api/public/catalog/storefront). Módulo PURO y SIN CABLEAR: no lo
// usa ninguna pantalla. Tipos propios mínimos para poder llevarlo tal cual a la
// tienda vigente (que ya tiene el área «ropa»). Basado en combineStorefront /
// readStorefront de 48a363a5 (N1-011): feed inválido = se descarta entero,
// altas solo aprobadas, sin colisión de id/slug/variante, sin foto del API.

export type Disponibilidad = "disponible" | "pocas" | "agotado";
export interface VarianteV {
  id: string;
  price: number;
  availability: Disponibilidad;
}
export interface FichaV {
  id: string;
  slug: string;
  area: string;
  imageUrl: string | null;
  variants: VarianteV[];
}
export interface CatalogoV<F extends FichaV = FichaV> {
  updatedAt: string;
  items: F[];
}

export interface OpcionesVivo {
  /** Altas: solo estos ids de ficha. Vacía = no se agrega nada. */
  aprobados: ReadonlySet<string>;
  /** Actualizar precio de fichas existentes. Apagado = diferencia → «consultar». */
  precioEnVivo: boolean;
  /** Actualizar disponibilidad de fichas existentes. Apagado = diferencia → «consultar». */
  disponibilidadEnVivo: boolean;
  /** updatedAt del último feed aceptado; uno más viejo se ignora. */
  anterior?: string;
  /** N1-027: el borde marcó el feed «vencido» (origen caído). Sus datos solo sirven
   *  para comparar: toda diferencia → «consultar», no hay altas y se muestra aviso. */
  vencido?: boolean;
}

export interface Resultado<F extends FichaV = FichaV> {
  catalogo: CatalogoV<F>;
  /** Variantes que no se cotizan: la tienda muestra «Consultar por WhatsApp». */
  consultar: ReadonlySet<string>;
  origen: "vivo" | "estatico";
  /** Texto para el aviso discreto cuando se usa solo la copia estática. */
  aviso?: string;
}

/** La tienda pide el feed como mucho cada 10 min por pestaña. */
export const CADENCIA_MS = 10 * 60_000;
/** Si el feed trae menos de esta fracción de las fichas no-Ropa, es una falla, no 990 bajas. */
export const COBERTURA_MINIMA = 0.8;
export const AVISO_ESTATICO =
  "Precios y disponibilidad de referencia; confírmalos por WhatsApp.";
export const AVISO_VENCIDO =
  "No pudimos confirmar precios y disponibilidad en este momento; lo que cambió aparece como «Consultar».";

const isObj = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);
const str = (v: unknown): v is string => typeof v === "string" && v !== "";
const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const AREAS_FEED = new Set(["maquillaje", "suplementos", "fajas-tenis"]);

type FeedVariante = { id: string; price: number; availability: "disponible" | "agotado" };
type FeedFicha = { id: string; slug: string; area: string; raw: Record<string, unknown>; variants: FeedVariante[] };

/** Valida el feed completo; una fila mala lo invalida entero (como 48a363a5). */
export function leerFeed(raw: unknown): { updatedAt: string; items: FeedFicha[] } | null {
  if (!isObj(raw) || !str(raw.updatedAt) || Number.isNaN(Date.parse(raw.updatedAt)) || !Array.isArray(raw.items))
    return null;
  const items: FeedFicha[] = [];
  const ids = new Set<string>();
  for (const r of raw.items) {
    if (!isObj(r) || !str(r.id) || !str(r.slug) || !SLUG.test(r.slug) || !str(r.area) || !Array.isArray(r.variants) || ids.has(r.id))
      return null;
    // Ropa nunca viene del feed: el paquete privado manda.
    if (!AREAS_FEED.has(r.area)) return null;
    const variants: FeedVariante[] = [];
    const vids = new Set<string>();
    for (const v of r.variants) {
      if (!isObj(v) || !str(v.id) || vids.has(v.id) || typeof v.price !== "number" || !Number.isFinite(v.price) || v.price < 0 ||
        (v.availability !== "disponible" && v.availability !== "agotado"))
        return null;
      vids.add(v.id);
      variants.push({ id: v.id, price: v.price, availability: v.availability });
    }
    ids.add(r.id);
    items.push({ id: r.id, slug: r.slug, area: r.area, raw: r, variants });
  }
  return { updatedAt: raw.updatedAt, items };
}

const texto = (v: unknown, max: number) => (typeof v === "string" ? v.slice(0, max) : "");

/** Alta aprobada copiada campo por campo (lista blanca), sin foto y sin variantes a 0. */
function altaSegura(f: FeedFicha) {
  const name = texto(f.raw.name, 200).trim();
  const category = texto(f.raw.category, 80).trim();
  if (!name || !category) return null;
  const crudas = f.raw.variants as Record<string, unknown>[];
  const variants = f.variants.flatMap((v, i) =>
    v.price > 0 ? [{ ...v, label: texto(crudas[i].label, 120) || "Único", attributes: {} }] : [],
  );
  if (!variants.length) return null;
  return {
    id: f.id, slug: f.slug, area: f.area, name, category,
    brand: texto(f.raw.brand, 120), description: texto(f.raw.description, 1000),
    imageUrl: null, variants,
  };
}

const soloEstatico = <F extends FichaV>(estatico: CatalogoV<F>): Resultado<F> => ({
  catalogo: estatico,
  consultar: new Set(),
  origen: "estatico",
  aviso: AVISO_ESTATICO,
});

/**
 * Fusiona. La copia estática es la base completa y nunca pierde fichas:
 * - Ropa: pasa intacta (mismo objeto), el feed no la toca.
 * - Ficha existente: nombre, slug, foto y descripción siempre de la estática.
 *   Variante ausente en el feed, con precio 0, o con precio/disponibilidad
 *   distintos y ese campo apagado → «consultar». Con el campo encendido se
 *   actualiza (precio > 0 siempre).
 * - Ficha nueva del feed: solo si su id está aprobado, sin colisión de
 *   id/slug/variante, sin foto, y solo sus variantes con precio > 0.
 *   Variantes nuevas de fichas existentes no se agregan (serían altas).
 * Feed nulo, inválido, viejo o con poca cobertura → solo estática con aviso.
 */
export function fusionar<F extends FichaV>(estatico: CatalogoV<F>, feedRaw: unknown, o: OpcionesVivo): Resultado<F> {
  const feed = leerFeed(feedRaw);
  if (!feed) return soloEstatico(estatico);
  if (o.anterior && Date.parse(feed.updatedAt) < Date.parse(o.anterior)) return soloEstatico(estatico);
  const enFeed = new Map(feed.items.map((p) => [p.id, p]));
  const base = estatico.items.filter((p) => p.area !== "ropa");
  const cubiertas = base.filter((p) => enFeed.has(p.id)).length;
  if (base.length && cubiertas / base.length < COBERTURA_MINIMA) return soloEstatico(estatico);

  if (o.vencido) o = { ...o, precioEnVivo: false, disponibilidadEnVivo: false, aprobados: new Set() };
  const consultar = new Set<string>();
  const items = estatico.items.map((p) => {
    if (p.area === "ropa") return p;
    const viva = new Map((enFeed.get(p.id)?.variants ?? []).map((v) => [v.id, v]));
    let cambio = false;
    const variants = p.variants.map((v) => {
      const f = viva.get(v.id);
      if (!f || f.price <= 0) {
        consultar.add(v.id);
        return v;
      }
      const precioDistinto = f.price !== v.price;
      // «pocas» en la estática equivale a «disponible» en el feed.
      const dispDistinta = (v.availability === "agotado") !== (f.availability === "agotado");
      if ((precioDistinto && !o.precioEnVivo) || (dispDistinta && !o.disponibilidadEnVivo)) {
        consultar.add(v.id);
        return v;
      }
      if (!precioDistinto && !dispDistinta) return v;
      cambio = true;
      return { ...v, price: f.price, availability: dispDistinta ? f.availability : v.availability };
    });
    return cambio ? { ...p, variants } : p;
  });

  const ids = new Set(items.map((p) => p.id));
  const slugs = new Set(items.map((p) => p.slug));
  const vids = new Set(items.flatMap((p) => p.variants.map((v) => v.id)));
  for (const f of feed.items) {
    if (!o.aprobados.has(f.id) || ids.has(f.id) || slugs.has(f.slug) || f.variants.some((v) => vids.has(v.id))) continue;
    const nueva = altaSegura(f);
    if (!nueva) continue;
    // El alta trae los campos del contrato de la tienda (id…variants), sin más.
    items.push(nueva as unknown as F);
    ids.add(f.id);
    slugs.add(f.slug);
    for (const v of nueva.variants) vids.add(v.id);
  }
  return { catalogo: { updatedAt: feed.updatedAt, items }, consultar, origen: "vivo", ...(o.vencido ? { aviso: AVISO_VENCIDO } : {}) };
}
