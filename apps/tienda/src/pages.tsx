import { AmaveLine, MascaraGallery, isMascara, front } from "./Amave";
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from "react";
import { add, changeQty, clearAreaCart, groupCount, groupTotal, parseQtyDraft, removeLine, selectedLines, selectionCount, useCarts, MAX_QTY, MAX_SELECTION, type CartLine, type Carts } from "./cart";
import { checkLines, isQuotable, noticeFor } from "./revalidate";
import { findProduct } from "./api";
import { HIGHLIGHTS_URL, type Drop } from "./destacados";
import { brandIndex, brandOf, brandSlug } from "./marcas.mjs";
import { BrandTile, HomeHighlights } from "./marcas-page";
import { ropaSnapshotDate } from "./catalog-live";
import { availabilityStamp, formatRD } from "./format";
import { FEATURES } from "./config";
import { StockAlertSection } from "./AvisoReposicion";
import { productQuantityLabel, variantQuantityLabel } from "./existencias";
import { MAX_NAME, MAX_NOTE, MAX_PHONE, submitQuote, validateCustomer, type Channel, type Customer, type FieldErrors } from "./orders";
import { whatsappFor, whatsappTargets } from "./whatsapp";
import { claimCatalogReturnFocus, Link, navigate } from "./router";
import { MAX_QUERY, PAGE_SIZE, clampQuery, filterProducts, filtersToSearch, foldText, isListingPath, matchesQuery, persistReturnState, rangeLabel, readFilters, readReturnState, visibleCount, type CatalogFilters } from "./catalogView";
import { SelectionStage } from "./SelectionStage";
import { LegalLinks } from "./legal";
import { DetailPhoto } from "./DetailPhoto";
import { productJsonLd, productMetaDescription, useHead } from "./seo";
import { AREAS, AREA_LABEL, AVAILABILITY_LABEL, type Area, type Catalog, type Product } from "./types";

export const fromPrice = (p: Product): number | null => (p.variants.length ? Math.min(...p.variants.map((v) => v.price)) : null);
const allSoldOut = (p: Product) => p.variants.length > 0 && p.variants.every((v) => v.availability === "agotado");

export function Photo({ product, decorative = false }: { product: Product; decorative?: boolean }) {
  const [failedUrl, setFailedUrl] = useState<string>();
  const url = product.imageUrl;
  // Tamaño fijo (width/height + aspect-ratio en CSS) para no saltar el diseño.
  return url && url !== failedUrl ? (
    <img key={url} className="photo" src={url} alt={decorative ? "" : product.name} width={320} height={320} loading="lazy" decoding="async" onError={() => setFailedUrl(url)} />
  ) : (
    <div className="photo photo-empty" role={decorative ? undefined : "img"} aria-hidden={decorative || undefined} aria-label={decorative ? undefined : `${product.name}, sin foto`}>Sin foto</div>
  );
}

export function ProductCard({ p, rank, drop }: { p: Product; rank?: number; drop?: Drop }) {
  const from = fromPrice(p);
  const brand = brandOf(p);
  const [message, setMessage] = useState("");
  const firstAvailable = p.variants.find((variant) => variant.availability !== "agotado");
  const requiresChoice = p.variants.length > 1;
  const noOptions = p.variants.length === 0;
  const soldOut = allSoldOut(p);
  const total = productQuantityLabel(p);
  const lowStock = p.variants.length === 1 && p.variants[0]?.availability === "pocas";
  const select = () => {
    if (!firstAvailable) return;
    const result = add(p.area, p, firstAvailable.id);
    setMessage(result.ok ? "Añadido a la plataforma." : result.reason === "limite" ? "La plataforma admite hasta 20 productos distintos." : "No se pudo añadir.");
  };
  return (
    <li className="card" data-product-id={p.id}>
      {rank && <span className="card-rank" aria-hidden="true">{rank}</span>}
      {drop && <span className="card-off">−{Math.round((1 - drop.variant.price / drop.before) * 100)} %</span>}
      <Link to={`/p/${p.slug}`}>
        <Photo product={isMascara(p) ? { ...p, imageUrl: front } : p} decorative />
        <h2>{p.name}</h2>
      </Link>
      <p className="muted">{brand ? `${brand} · ` : ""}{p.category}</p>
      {drop
        ? <p className="price">{formatRD(drop.variant.price)} <s><span className="sr-only">Antes </span>{formatRD(drop.before)}</s>{p.variants.length > 1 && <small>{drop.variant.label}</small>}</p>
        : <p className="price">{from === null ? "Sin precio" : `Desde ${formatRD(from)}`}</p>}
      {total && <p className="muted card-quantity">{total}</p>}
      {lowStock && <p className="availability-badge availability-badge--low"><span aria-hidden="true">!</span> Pocas unidades</p>}
      {soldOut && <p className="availability-badge availability-badge--sold"><span aria-hidden="true">×</span> Agotado</p>}
      {noOptions || soldOut
        ? <button className="card-select availability-action" type="button" disabled>{noOptions ? "Sin opciones disponibles" : "No disponible"}</button>
        : requiresChoice
          ? <Link to={`/p/${p.slug}`} className="card-select availability-action">Elegir opción</Link>
          : <button className="card-select availability-action" type="button" onClick={select}>Añadir a plataforma</button>}
      <p className="card-message" role="status" aria-live="polite">{message}</p>
    </li>
  );
}

function featuredProducts(catalog: Catalog): Product[] {
  const chosen: Product[] = [];
  const images = new Set<string>();
  const take = (matches: (product: Product) => boolean, count: number) => {
    let added = 0;
    for (const product of catalog.items) {
      if (added >= count) break;
      if (!product.imageUrl || images.has(product.imageUrl) || allSoldOut(product) || !matches(product)) continue;
      chosen.push(product);
      images.add(product.imageUrl);
      added += 1;
    }
  };
  take((product) => product.area === "maquillaje", 2);
  take((product) => product.area === "suplementos", 2);
  take((product) => product.area === "ropa", 2);
  take((product) => product.area === "fajas-tenis" && /faja/i.test(product.category), 1);
  take((product) => product.area === "fajas-tenis" && /tenis/i.test(product.category), 1);
  take(() => true, 8 - chosen.length);
  if (chosen.length === 8) return chosen;
  const chosenIds = new Set(chosen.map((product) => product.id));
  const remaining = catalog.items.filter((product) => !chosenIds.has(product.id));
  return [
    ...chosen,
    ...remaining.filter((product) => !allSoldOut(product)),
    ...remaining.filter(allSoldOut),
  ].slice(0, 8);
}

/** Las 5 categorías de la tienda, cada una con su cápsula en el Hero. Fajas y tenis comparten área, no cápsula. */
const INDEX = [
  { n: "01", label: "Maquillaje", to: "/maquillaje", match: (p: Product) => p.area === "maquillaje" },
  { n: "02", label: "Suplementos", to: "/suplementos", match: (p: Product) => p.area === "suplementos" },
  { n: "03", label: "Fajas", to: "/fajas-tenis?cat=Fajas", match: (p: Product) => p.area === "fajas-tenis" && p.category === "Fajas" },
  { n: "04", label: "Tenis", to: "/fajas-tenis?cat=Tenis", match: (p: Product) => p.area === "fajas-tenis" && p.category === "Tenis" },
  { n: "05", label: "Ropa", to: "/ropa", match: (p: Product) => p.area === "ropa" },
];
// Producto real que representa cada cápsula; si falta o se agota, se usa otro de la misma categoría con foto.
const CAPSULE_PICK: Record<string, string> = {
  Maquillaje: "538b27df-492d-428e-9d60-5d2e20996178", // Maybelline Super Stay Matte Ink 155
  Suplementos: "b53af505-d0d1-4667-b922-bd5df2bdfd03", // Isopure Vanilla 4.5 lb
  Fajas: "86ecbeff-45e6-493c-90cb-f669450bfe05", // Faja tipo chaleco
  Tenis: "13a6efd3-7d11-48ab-bdd9-b0b11c37d799", // Nike Free Crema
  Ropa: "jumpsuit-manga-larga-corto-rojo-cereza-s-a78895", // Jumpsuit manga larga corto Rojo cereza
};
const INDEX_PHOTO: Record<string, string | undefined> = {
  Maquillaje: "/products/fotos/INV-1284.webp",
  Suplementos: "/products/fotos/INV-1218.webp",
  Fajas: "/products/fotos/fajas/faja-tipo-chaleco.webp",
  Tenis: "/products/fotos/tenis/nike-free-crema.webp",
  Ropa: "/products/fotos/fajas/jumpsuit-corto-sq3003-rojo-cereza.webp",
};
const TRUST = [
  ["Cotización directa por WhatsApp", "Te responde la asesora de cada área."],
  ["Precios en RD$ con ITBIS incluido", ""],
  ["Disponibilidad al día", "Tomada de nuestro inventario."],
  ["Tienda física en Plaza Lope de Vega", "Santo Domingo."],
  ["Atención personalizada", "Asesoras por área."],
] as const;
const WHY: Record<string, string> = {
  Maquillaje: "Bases, labiales y polvos de las marcas que ya usas.",
  Suplementos: "Proteínas, creatinas y vitaminas con precio en RD$.",
  Fajas: "Fajas, chalecos y cinturillas por talla.",
  Tenis: "Tenis por modelo, color y talla.",
  Ropa: "Prendas deportivas por color y talla.",
};
// Destacados curados (fotos de estudio); los que falten se completan con la selección automática de siempre.
const FEATURED_IDS = [
  "15416ec6-ca9a-4462-a89a-1e5d50e56626", // Maybelline Super Stay Matte Ink 120
  "5ca988d7-b243-4757-bc65-73d26751c424", // ISO100 Dymatize
  "aa1d7008-960e-47ee-9398-0472cd54ff67", // Maybelline Vinyl Ink 25
  "c94482ef-398d-4c5a-a1ef-bda1c4d7f273", // C4 Original
  "6823d067-8518-4f80-8a21-09b40fd1da92", // NYX Duck Plump
  "49a9cabe-72d1-40e5-b3b8-e6576a89d1d4", // Nike Free Negro
  "3ad5e698-8a4e-448b-8458-6f37b576f258", // Maybelline Fit Me 220
  "4d871b0e-00c4-4d53-9546-1078249f0900", // ON Micronized Creatine
];
const STEPS = [
  ["Elige", "Explora las áreas y añade lo que te guste. Talla, tono o sabor se eligen en la ficha de cada producto."],
  ["Arma tu plataforma", "Guarda hasta 20 productos distintos. Quita o cambia cantidades cuando quieras."],
  ["Cotiza por WhatsApp", "Envía tu lista a la asesora de cada área, que confirma precio y disponibilidad."],
] as const;
// shortcut: sin reseñas reales en el repo; la sección aparece sola cuando Marcos las entregue aquí.
const RESENAS: { texto: string; autor: string }[] = [];

const available = (catalog: Catalog, ids: string[]) =>
  ids.map((id) => catalog.items.find((p) => p.id === id)).filter((p): p is Product => !!p && !!p.imageUrl && !allSoldOut(p));

function homeFeatured(catalog: Catalog): Product[] {
  const picked = available(catalog, FEATURED_IDS);
  const ids = new Set(picked.map((p) => p.id));
  return [...picked, ...featuredProducts(catalog).filter((p) => !ids.has(p.id))].slice(0, 8);
}

/** Marcas con más productos. */
function topBrands(items: Product[], min: number, max: number) {
  return brandIndex(items).filter((b) => b.items.length >= min).sort((a, b) => b.items.length - a.items.length).slice(0, max);
}

/** Foco que recorre las cápsulas del Hero. Quieto con movimiento reducido, al pasar el puntero o con la pestaña oculta. */
function useCycle(size: number, running: boolean) {
  const [i, setI] = useState(0);
  useEffect(() => {
    if (!running || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const t = window.setInterval(() => { if (!document.hidden) setI((n) => (n + 1) % size); }, 2600);
    return () => window.clearInterval(t);
  }, [size, running]);
  return i;
}

/** El hilo de los pasos se dibuja al entrar en pantalla. Sin JS o con movimiento reducido el contenido se ve tal cual. */
function useReveal() {
  useEffect(() => {
    const root = document.documentElement;
    if (typeof IntersectionObserver === "undefined" || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    root.classList.add("vt-motion");
    const io = new IntersectionObserver((entries) => entries.forEach((e) => { if (e.isIntersecting) { e.target.classList.add("is-in"); io.unobserve(e.target); } }), { rootMargin: "0px 0px -8% 0px" });
    document.querySelectorAll(".vt-reveal").forEach((el) => io.observe(el));
    return () => { io.disconnect(); root.classList.remove("vt-motion"); };
  }, []);
}

const countText = (n: number) => (n ? `${n} productos` : "Ver colección");

export function HomePage({ catalog }: { catalog: Catalog }) {
  useHead("MACGEN | Maquillaje, suplementos, fajas, tenis y ropa", "Elige maquillaje, suplementos, fajas, tenis y ropa y pide tu cotización por WhatsApp.");
  useReveal();
  const counts = INDEX.map((entry) => catalog.items.filter(entry.match).length);
  // Cada cápsula muestra un producto real de su categoría, con foto y sin agotar.
  const capsules = INDEX.map((entry) => available(catalog, [CAPSULE_PICK[entry.label]!])[0] ?? catalog.items.find((p) => entry.match(p) && p.imageUrl && !allSoldOut(p)));
  const [spot, setSpot] = useState<number | null>(null);
  const cycle = useCycle(INDEX.length, spot === null);
  const brands = topBrands(catalog.items, 4, 12);
  const brandCount = brandIndex(catalog.items).length;
  return (
    <>
      <section className="fx-hero" aria-labelledby="mg-hero-title">
        <div className="fx-backdrop" aria-hidden="true"><span className="fx-glow" /><span className="fx-floor" /></div>
        <div className="mg-hero-copy">
          <p className="fx-place">Plaza Lope de Vega · Santo Domingo</p>
          <h1 id="mg-hero-title"><span className="fx-line">Belleza y rendimiento,</span> <em className="fx-line">en un solo lugar.</em></h1>
          <p className="mg-hero-sub">Maquillaje, suplementos, fajas, tenis y ropa. Elige tus productos y cotiza por WhatsApp.</p>
          <div className="vt-actions">
            <a className="mg-cta" href="#productos">Ver catálogo <span aria-hidden="true">→</span></a>
            {HIGHLIGHTS_URL ? <Link to="/super-especiales" className="vt-ghost">Super especiales</Link> : <Link to="/especiales" className="vt-ghost">Ver especiales</Link>}
          </div>
        </div>
        <nav className="mg-index" aria-label="Categorías de la tienda" onPointerLeave={() => setSpot(null)}>
          {INDEX.map((entry, i) => {
            const photo = capsules[i]?.imageUrl ?? INDEX_PHOTO[entry.label];
            return <Link key={entry.n} to={entry.to} className={`mg-index-item fx-capsule${(spot ?? cycle) === i ? " is-lit" : ""}${entry.label === "Fajas" ? " fx-capsule--scene" : ""}`}>
              <span className="fx-pod" onPointerEnter={() => setSpot(i)}>
                {photo && <img src={photo} alt="" width={320} height={320} decoding="async" fetchPriority={i < 2 ? "high" : undefined} loading={i < 2 ? undefined : "lazy"} />}
              </span>
              <span className="mg-index-label">{entry.label}<small>{countText(counts[i]!)}</small></span>
            </Link>;
          })}
        </nav>
      </section>
      <ul className="mg-trust" aria-label="Cómo compras en MACGEN">
        {TRUST.map(([title, detail]) => <li key={title}><strong>{title}</strong>{detail && <span>{detail}</span>}</li>)}
      </ul>
      <HomeHighlights catalog={catalog} />
      <section className="mg-section" aria-labelledby="productos">
        <div className="mg-section-head"><h2 id="productos">Explora los productos</h2><p>Una selección de toda la tienda. Toca un producto para ver tallas, tonos y precio.</p></div>
        <ul className="grid">{homeFeatured(catalog).map((p) => <ProductCard key={p.id} p={p} />)}</ul>
      </section>
      <section className="vt-steps vt-reveal" aria-labelledby="vt-steps-title">
        <h2 id="vt-steps-title">Así compras en MACGEN</h2>
        <ol>{STEPS.map(([title, text]) => <li key={title}><h3>{title}</h3><p>{text}</p></li>)}</ol>
      </section>
      <SelectionStage catalog={catalog} />
      <section className="vt-chapters fx-bento" aria-labelledby="mg-why-title">
        <div className="mg-section-head"><h2 id="mg-why-title">Cinco categorías, una sola tienda</h2><p>Con asesoras por área que conocen cada producto.</p></div>
        {INDEX.map((entry, i) => {
          const photo = INDEX_PHOTO[entry.label];
          const areaBrands = topBrands(catalog.items.filter(entry.match), 3, 4);
          return <article key={entry.n} className={`vt-chapter${entry.label === "Fajas" ? " vt-chapter--scene" : ""}`} aria-labelledby={`vt-ch-${i}`}>
            <div className="vt-chapter-media">{photo && <img src={photo} alt="" width={640} height={640} loading="lazy" decoding="async" />}</div>
            <div className="vt-chapter-copy">
              <h3 id={`vt-ch-${i}`}>{entry.label}</h3>
              <p>{WHY[entry.label]}</p>
              {areaBrands.length > 0 && <p className="vt-chapter-brands">{areaBrands.map((b) => b.name).join(" · ")}</p>}
              <Link to={entry.to} className="vt-link" ariaLabel={counts[i] ? `Ver ${counts[i]} productos de ${entry.label}` : `Ver colección de ${entry.label}`}>{counts[i] ? `Ver ${counts[i]} productos` : "Ver colección"} <span aria-hidden="true">→</span></Link>
            </div>
          </article>;
        })}
      </section>
      {brands.length >= 6 && <section className="mg-section" aria-labelledby="vt-brands-title">
        <div className="mg-section-head"><h2 id="vt-brands-title">Compra por marca</h2><p><Link to="/marcas" className="vt-link">Ver las {brandCount} marcas <span aria-hidden="true">→</span></Link></p></div>
        <ul className="brand-grid">{brands.map((b) => <BrandTile key={b.slug} brand={b} />)}</ul>
      </section>}
      {RESENAS.length > 0 && <section className="mg-reviews" aria-labelledby="mg-reviews-title">
        <h2 id="mg-reviews-title">Lo que dicen nuestras clientas</h2>
        <ul>{RESENAS.map((r) => <li key={r.autor + r.texto}><blockquote>{r.texto}</blockquote><p>{r.autor}</p></li>)}</ul>
      </section>}
      <section className="vt-visit fx-panel" aria-labelledby="vt-visit-title">
        <h2 id="vt-visit-title">Visítanos en Plaza Lope de Vega</h2>
        <p>Nuestra tienda física está en Santo Domingo. Si prefieres, arma tu selección aquí y te cotizamos por WhatsApp.</p>
        <div className="vt-actions"><a className="mg-cta" href="#productos">Empezar a elegir <span aria-hidden="true">→</span></a><Link to="/carrito" className="vt-ghost">Ir a Caja</Link></div>
      </section>
    </>
  );
}

export function SearchPage({ catalog, query }: { catalog: Catalog; query: string }) {
  // La consulta se recorta (una URL fabricada puede traer miles de caracteres) y no distingue acentos ni mayúsculas.
  const shownQuery = clampQuery(query).trim();
  const term = foldText(shownQuery);
  const matches = useMemo(() => (term ? catalog.items.filter((p) => matchesQuery(`${p.name} ${brandOf(p)} ${p.category}`, shownQuery)) : []), [catalog, term, shownQuery]);
  const [requested, setRequested] = useState(PAGE_SIZE);
  const endNote = useRef<HTMLParagraphElement>(null);
  const loadedMore = useRef(false);
  const total = matches.length;
  const count = visibleCount(total, requested);
  const atEnd = count >= total;
  useHead(term ? `Buscar ${shownQuery} | MACGEN` : "Buscar | MACGEN", "Busca productos del catálogo MACGEN.");
  useEffect(() => { setRequested(PAGE_SIZE); }, [term]);
  // Igual que el catálogo: si «Cargar más» desaparece al llegar al final, el foco pasa al aviso final.
  useEffect(() => {
    if (loadedMore.current && atEnd) endNote.current?.focus({ preventScroll: true });
    loadedMore.current = false;
  }, [count, atEnd]);
  return <>
    <h1>Resultados de búsqueda</h1>
    <p className="muted search-summary">{term ? `${total} productos para «${shownQuery}»` : "Escribe un producto, marca o categoría en el buscador."}</p>
    {term && (total ? <>
      <p className="muted catalog-count" role="status" aria-live="polite">{rangeLabel(count, total)}</p>
      <ul className="grid">{matches.slice(0, count).map((p) => <ProductCard key={p.id} p={p} />)}</ul>
      <div className="catalog-more">
        {atEnd
          ? <p className="muted" ref={endNote} tabIndex={-1}>Llegaste al final: viste los {total} {total === 1 ? "producto" : "productos"}.</p>
          : <button type="button" className="btn" onClick={() => { loadedMore.current = true; setRequested(count + PAGE_SIZE); }}>Cargar más <span className="sr-only">({Math.min(PAGE_SIZE, total - count)} más, quedan {total - count})</span></button>}
      </div>
    </> : <p>No hay productos con ese nombre.</p>)}
  </>;
}

export function NotFoundPage({ title = "Página no encontrada" }: { title?: string }) {
  useHead(`${title} | MACGEN`, "La página que buscas no existe.");
  return <><h1>{title}</h1><p><Link to="/">Ir al inicio</Link></p></>;
}

export function CatalogPage({ catalog, area }: { catalog: Catalog; area: Area }) {
  useHead(`${AREA_LABEL[area]} | MACGEN`, `Catálogo de ${AREA_LABEL[area].toLowerCase()}.`);
  const inArea = useMemo(() => catalog.items.filter((p) => p.area === area), [catalog, area]);
  const mascara = area === "maquillaje" ? inArea.find(isMascara) : undefined;
  return <Listing items={inArea} title={AREA_LABEL[area]} path={`/${area}`} intro={mascara && <AmaveLine product={mascara} />} />;
}

/** Listado con filtros en la URL, «Cargar más» y retorno exacto desde una ficha. Lo usan las áreas y las marcas. */
export function Listing({ items, title, path, intro }: { items: Product[]; title: string; path: string; intro?: ReactNode }) {
  const cats = useMemo(() => [...new Set(items.map((p) => p.category))].sort(), [items]);
  const where = typeof window === "undefined" ? { pathname: path, search: "" } : window.location;
  const [filters, setFilters] = useState<CatalogFilters>(() => readFilters(where.search, cats));
  const [restore] = useState(() => (typeof window === "undefined" ? null : readReturnState(window.history.state, `${where.pathname}${where.search}`)));
  const [requested, setRequested] = useState(restore?.visible ?? PAGE_SIZE);
  const list = useRef<HTMLUListElement>(null);
  const endNote = useRef<HTMLParagraphElement>(null);
  const loadedMore = useRef(false);

  const matches = useMemo(() => filterProducts(items, filters), [items, filters]);
  const total = matches.length;
  const count = visibleCount(total, requested);
  const atEnd = count >= total;
  const url = (f: CatalogFilters) => `${where.pathname}${filtersToSearch(f)}`;

  // Cambiar el filtro vuelve a 12 y deja la URL (sin añadir entradas al historial) con los filtros.
  const update = (next: CatalogFilters) => {
    setFilters(next);
    setRequested(PAGE_SIZE);
    persistReturnState({ key: url(next), visible: PAGE_SIZE, originId: null, scrollY: 0 }, url(next));
  };
  const loadMore = () => {
    const next = Math.min(total, count + PAGE_SIZE);
    loadedMore.current = true;
    setRequested(next);
    persistReturnState({ key: url(filters), visible: next, originId: null, scrollY: 0 }, url(filters));
  };
  // Al abrir una ficha se guarda cantidad visible, tarjeta de origen y posición en la entrada actual del historial.
  const rememberOrigin = (event: { target: EventTarget }) => {
    const target = event.target as HTMLElement;
    const card = target.closest?.("li[data-product-id]") as HTMLElement | null;
    if (!card || !target.closest("a")) return;
    persistReturnState({ key: url(filters), visible: Math.max(PAGE_SIZE, count), originId: card.dataset.productId ?? null, scrollY: window.scrollY }, url(filters));
  };

  // Volver de una ficha: la lista ya está montada con la cantidad guardada; foco primero, posición después.
  useLayoutEffect(() => {
    try { window.history.scrollRestoration = "manual"; } catch { /* el navegador decide */ }
    if (!restore?.originId) return;
    const origin = [...(list.current?.children ?? [])].find((el) => (el as HTMLElement).dataset.productId === restore.originId);
    const link = origin?.querySelector("a");
    if (!link || !claimCatalogReturnFocus()) return;
    link.focus({ preventScroll: true });
    window.scrollTo({ top: restore.scrollY, left: 0, behavior: "instant" });
    const currentUrl = window.location.pathname + window.location.search + window.location.hash;
    persistReturnState({ ...restore, originId: null, scrollY: 0 }, currentUrl);
  }, [restore]);
  // Si «Cargar más» desaparece al llegar al final, el foco pasa al aviso final en vez de perderse.
  useEffect(() => {
    if (loadedMore.current && atEnd) endNote.current?.focus({ preventScroll: true });
    loadedMore.current = false;
  }, [count, atEnd]);

  return (
    <>
      <h1>{title}</h1>
      {!Object.values(filters).some(value => value.trim()) && intro}
      <div className="filters">
        <label>Buscar
          <input type="search" value={filters.q} maxLength={MAX_QUERY} onChange={(e) => update({ ...filters, q: e.target.value })} />
        </label>
        <label>Categoría
          <select value={filters.cat} onChange={(e) => update({ ...filters, cat: e.target.value })}>
            <option value="">Todas</option>
            {cats.map((c) => <option key={c}>{c}</option>)}
          </select>
        </label>
      </div>
      <p className="muted catalog-count" role="status" aria-live="polite">{rangeLabel(count, total)}</p>
      {total === 0
        ? <p>No hay productos con ese filtro.</p>
        : <ul className="grid" ref={list} onClickCapture={rememberOrigin}>{matches.slice(0, count).map((p) => <ProductCard key={p.id} p={p} />)}</ul>}
      {total > 0 && (
        <div className="catalog-more">
          {atEnd
            ? <p className="muted" ref={endNote} tabIndex={-1}>Llegaste al final: viste los {total} {total === 1 ? "producto" : "productos"}.</p>
            : <button type="button" className="btn" onClick={loadMore}>Cargar más <span className="sr-only">({Math.min(PAGE_SIZE, total - count)} más, quedan {total - count})</span></button>}
        </div>
      )}
    </>
  );
}

export function RopaSource({ catalog }: { catalog: Catalog }) {
  const date = ropaSnapshotDate(catalog);
  if (!date) return null;
  const day = date.slice(0, 10).split("-").reverse().join("/");
  return <p className="muted">Ropa · Catálogo de referencia del {day}. Confirma precio y disponibilidad.</p>;
}

export function ProductPage({ catalog, slug }: { catalog: Catalog; slug: string }) {
  const p = findProduct(catalog, slug) ?? undefined;
  const [variantId, setVariantId] = useState<string>(() => p?.variants.length === 1 ? p.variants[0]?.id ?? "" : "");
  const [msg, setMsg] = useState("");
  const stamp = p?.area === "ropa" && ropaSnapshotDate(catalog) ? null : availabilityStamp(catalog.updatedAt);
  const ld = useMemo(() => (p ? productJsonLd(p) : undefined), [p]);
  useHead(p ? `${p.name} | ${AREA_LABEL[p.area]} | MACGEN` : "Producto no encontrado | MACGEN", p ? productMetaDescription(p) : "", ld, p ? `p/${p.slug}` : undefined);
  if (!p) return <NotFoundPage title="Producto no encontrado" />;
  const variant = p.variants.find((v) => v.id === variantId);
  const noOptions = p.variants.length === 0;
  const needsChoice = p.variants.length > 1 && !variant;
  const soldOut = noOptions || allSoldOut(p) || variant?.availability === "agotado";
  const onAdd = () => {
    const r = add(p.area, p, variantId);
    if (r.ok) {
      const from = window.history.state?.from;
      if (isListingPath(from ?? "")) window.history.back();
      else navigate("/" + p.area);
      return;
    }
    setMsg(r.ok ? "Añadido a la plataforma." : r.reason === "agotado" ? "Agotado: no se puede añadir." : r.reason === "limite" ? "La plataforma admite hasta 20 productos distintos." : "No se pudo añadir.");
  };
  return (
    <article className="product-detail">
      {isMascara(p) ? <MascaraGallery product={p} /> : <DetailPhoto key={`${p.id}:${p.imageUrl ?? "sin-imagen"}`} product={p} />}
      <h1>{p.name}</h1>
      <p className="muted">{brandOf(p) && <><Link to={`/marca/${brandSlug(brandOf(p))}`} className="product-brand">{brandOf(p)}</Link> · </>}{p.category}</p>
      <p>{p.description}</p>
      <fieldset>
        <legend>Opción</legend>
        {p.variants.map((v) => (
          <label key={v.id} className={`variant variant-option variant-option--${v.availability}`}>
            <input type="radio" name="variant" value={v.id} checked={v.id === variantId} onChange={() => { setVariantId(v.id); setMsg(""); }} />
            <span>{v.label} · {formatRD(v.price)}</span>
            <span className={`availability-badge availability-badge--${v.availability}`}>
              {v.availability !== "disponible" && <span aria-hidden="true">{v.availability === "pocas" ? "!" : "×"}</span>}
              {AVAILABILITY_LABEL[v.availability]}
            </span>
            {variantQuantityLabel(v) && <span className="variant-quantity muted">{variantQuantityLabel(v)}</span>}
          </label>
        ))}
      </fieldset>
      {p.area === "ropa" && <RopaSource catalog={catalog} />}
      {stamp && <p className="muted">{stamp}</p>}
      {variant && <p className="price">{formatRD(variant.price)} <span className="muted">ITBIS incluido</span></p>}
      <button className="buy availability-action" type="button" disabled={soldOut || needsChoice} onClick={onAdd}
        onFocus={(event) => {
          if (event.currentTarget.matches(":focus-visible")) {
            event.currentTarget.scrollIntoView({ block: "center" });
          }
        }}>
        {noOptions ? "Sin opciones disponibles" : soldOut ? "Agotado" : needsChoice ? "Elige una opción" : "Añadir a plataforma"}
      </button>
      <p role="status">{msg}</p>
      <StockAlertSection variant={variant} productName={p.name} />
    </article>
  );
}

export function CartPage({ catalog }: { catalog?: Catalog }) {
  return <CartView carts={useCarts()} catalog={catalog} />;
}

/**
 * Cantidad de una línea. El campo puede quedar vacío mientras se escribe: la línea solo cambia
 * con una cantidad válida (1..99) y se quita únicamente con el botón «Quitar».
 */
function QtyInput({ area, line }: { area: Area; line: CartLine }) {
  const [draft, setDraft] = useState<string | null>(null);
  return <input aria-label={`Cantidad de ${line.name} ${line.label}`} type="number" inputMode="numeric" min={1} max={MAX_QTY} value={draft ?? String(line.qty)}
    onChange={(e) => {
      const qty = parseQtyDraft(e.target.value);
      if (qty === null) return setDraft(e.target.value);
      setDraft(String(qty));
      changeQty(area, line.variantId, qty);
    }}
    onBlur={() => setDraft(null)} />;
}

export function CartView({ carts, catalog }: { carts: Carts; catalog?: Catalog }) {
  const any = AREAS.some((a) => carts[a].length);
  const distinct = selectionCount(carts);
  // Precio y disponibilidad vigentes: lo guardado en el carrito puede estar desactualizado.
  const checked = useMemo(() => Object.fromEntries(AREAS.map((a) => [a, checkLines(carts[a], catalog)])) as Record<Area, ReturnType<typeof checkLines>>, [carts, catalog]);
  const ids = [...new Set(selectedLines(carts).map(line => line.productId))];
  const availableAreas = AREAS.filter(area => checked[area].some(isQuotable));
  const total = groupTotal(AREAS.flatMap(area => checked[area].filter(isQuotable).map(entry => entry.line)));
  useHead("Carrito | MACGEN", "Tus carritos por área.");
  return (
    <>
      <h1 className={any ? "sr-only" : ""}>Caja</h1>
      {any && catalog && <SelectionStage catalog={catalog} caja />}
      {any && <nav id="seguir" className="more-areas" aria-label="Seguir añadiendo productos"><strong>Seguir añadiendo</strong>{AREAS.map(area => <Link key={area} to={`/${area}`}>+ {AREA_LABEL[area]}</Link>)}</nav>}
      {any && <h2 id="detalle" tabIndex={-1} className="review-heading">Selección completa <small>{distinct} de {MAX_SELECTION}</small></h2>}
      {!any && <div className="cart-empty-layout">
        <section className="cart-empty-panel" aria-labelledby="cart-empty-title">
          <div className="cart-empty-kicker"><span>PLATAFORMA VACÍA</span><strong>{distinct} / {MAX_SELECTION}</strong></div>
          <div className="cart-empty-art" aria-hidden="true"><span>+</span><span>+</span><span>+</span></div>
          <h2 id="cart-empty-title">Tu selección empieza aquí.</h2>
          <p>Aún no has añadido productos. Explora una de las cuatro áreas y elige lo que te interese.</p>
          <Link to="/" className="cart-empty-explore">Explorar productos <span aria-hidden="true">→</span></Link>
        </section>
        <aside className="cart-empty-summary" aria-label="Resumen de selección vacía">
          <p className="cart-empty-overline">SELECCIÓN ACTUAL</p>
          <h2>Todo en orden.</h2>
          <p>Aún no has añadido productos.</p>
          <div className="cart-empty-meter"><span>Productos distintos</span><strong>{distinct} / {MAX_SELECTION}</strong><div aria-hidden="true" /></div>
          <ul>{AREAS.map((a) => <li key={a}><span>{AREA_LABEL[a]}</span><strong>{new Set(carts[a].map((line) => line.productId)).size}</strong></li>)}</ul>
          <button type="button" className="cart-empty-checkout" disabled>Ir a Caja</button>
          <p>Selecciona al menos un producto para continuar. Entrar a Caja no borra tu selección.</p>
        </aside>
      </div>}
      {AREAS.filter(area => !any || carts[area].length).map((a) => (
        <section key={a} aria-labelledby={`h-${a}`} className="cart-group" data-area={a}>
          <h2 id={`h-${a}`} tabIndex={-1}>{AREA_LABEL[a]} ({groupCount(carts[a])})</h2>
          {a === "ropa" && catalog && <RopaSource catalog={catalog} />}
          {carts[a].length === 0 ? <><p className="muted">Aún no hay productos de {AREA_LABEL[a]} en tu selección.</p><Link to={`/${a}`} className="btn">Explorar {AREA_LABEL[a]}</Link></> : <>
            <ol className="checkout-products">
              {checked[a]!.map((c) => {
                const l = c.line;
                const notice = noticeFor(c, formatRD);
                const product = catalog?.items.find((item) => item.id === l.productId);
                const number = ids.indexOf(l.productId) + 1;
                return (
                  <li key={l.variantId} className="checkout-product">
                    <span className="checkout-product-number">{String(number).padStart(2, "0")}</span>
                    <div className="checkout-product-photo">{product ? <Photo product={product} /> : <span>Sin foto</span>}</div>
                    <div className="checkout-product-info"><Link to={`/p/${l.slug}`}>{l.name}</Link><span>Variante: {l.label}</span><span>Precio unitario: {formatRD(l.price)}</span>{notice && <p className="error" role="status">{notice}</p>}</div>
                    <div className="checkout-product-actions"><label>Cantidad <QtyInput area={a} line={l} /></label><strong>{formatRD(l.price * l.qty)}</strong><button type="button" onClick={() => removeLine(a, l.variantId)} aria-label={`Quitar ${l.name} ${l.label}`}>Quitar</button></div>
                  </li>
                );
              })}
            </ol>
            <p className="price">Total {AREA_LABEL[a]}: {formatRD(groupTotal(checked[a]!.filter(isQuotable).map((c) => c.line)))} <span className="muted">ITBIS incluido</span></p>
            <button type="button" onClick={() => clearAreaCart(a)}>Vaciar</button>
          </>}
        </section>
      ))}
      {any && <section className="review-end">
        <div><span>Total de referencia · ITBIS incluido</span><strong>{formatRD(total)}</strong></div>
        <p>Solo se suman las opciones disponibles.</p>
        {availableAreas.length > 0 && <details><summary>Continuar al checkout →</summary>
          <p>Elige un área para revisar los datos de tu cotización.</p>
          {availableAreas.map(area => <Link key={area} to={`/cotizacion/${area}`}>{AREA_LABEL[area]} →</Link>)}
        </details>}
      </section>}
    </>
  );
}

/** Descargar o compartir la proforma en PDF; WhatsApp no deja adjuntar archivos desde un enlace. */
function ProformaActions({ orderNumber, area, lines, whatsappUrl, local = false }: { local?: boolean; orderNumber: string; area: string; lines: CartLine[]; whatsappUrl?: string }) {
  const [error, setError] = useState(false);
  const file = async () => {
    const { buildProformaPdf } = await import("./proforma-pdf");
    return new File([buildProformaPdf({ orderNumber, date: new Date(), area, lines })], `MACGEN-${orderNumber}.pdf`, { type: "application/pdf" });
  };
  const download = async () => {
    try {
      const url = URL.createObjectURL(await file());
      const a = Object.assign(document.createElement("a"), { href: url, download: `MACGEN-${orderNumber}.pdf` });
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 10000);
    } catch { setError(true); }
  };
  const canShare = !local && typeof navigator !== "undefined" && typeof navigator.canShare === "function";
  const share = async () => {
    try {
      const pdf = await file();
      if (navigator.canShare({ files: [pdf] })) await navigator.share({ files: [pdf], title: `Cotización ${orderNumber}` });
      else await download();
    } catch (e) { if ((e as Error).name !== "AbortError") setError(true); }
  };
  return <div className="proforma-actions">
    <p>{local ? "Guarda una proforma local. No se enviará ni registrará un pedido." : "Si quieres, guarda tu cotización en PDF y adjúntala en el chat."}</p>
    <button type="button" className="btn" onClick={download}>Descargar PDF</button>
    {canShare && <button type="button" className="btn" onClick={share}>Compartir PDF</button>}
    {whatsappUrl && <a className="btn" href={whatsappUrl} target="_blank" rel="noopener noreferrer">Abrir WhatsApp otra vez</a>}
    {error && <p role="alert" className="error">No se pudo preparar el PDF. Intenta de nuevo.</p>}
  </div>;
}

export function QuotePage({ group, catalog }: { group: Area; catalog: Catalog }) {
  return <QuoteView group={group} lines={useCarts()[group]} catalog={catalog} />;
}

export function QuoteView({ group, lines, catalog }: { group: Area; lines: CartLine[]; catalog: Catalog }) {
  const [c, setC] = useState<Customer>({ name: "", phone: "", note: "" });
  const [errors, setErrors] = useState<FieldErrors>({});
  const [done, setDone] = useState("");
  const [pending, setPending] = useState(false);
  const [trimmed, setTrimmed] = useState(false);
  // A qué WhatsApp va (pedido de Marcos, 16-dic): se elige entre las áreas activas; por defecto, la de esta cotización.
  const active = whatsappTargets();
  const ropaPending = group === "ropa" && !active.includes(group);
  const targets = ropaPending ? [] : active;
  const [to, setTo] = useState<Area>(targets.includes(group) ? group : targets[0] ?? group);
  const [sent, setSent] = useState<{ lines: CartLine[]; url?: string }>();
  // La cotización usa el precio vigente del catálogo y deja fuera lo agotado o retirado.
  const checked = useMemo(() => checkLines(lines, catalog), [lines, catalog]);
  const quotable = useMemo(() => checked.filter(isQuotable).map((x) => x.line), [checked]);
  const [noItems, setNoItems] = useState(false);
  useHead(`Cotización ${AREA_LABEL[group]} | MACGEN`, "Revisa tu selección antes de solicitar una cotización.");
  const send = async (e: FormEvent, channel: Channel) => {
    e.preventDefault();
    const er = validateCustomer(c);
    setErrors(er);
    if (Object.keys(er).length || !lines.length) return;
    setNoItems(!quotable.length);
    if (!quotable.length) return;
    if (ropaPending) return;
    const r = await submitQuote(group, quotable, c, channel);
    const w = channel === "whatsapp" ? whatsappFor(group, quotable, c, r.orderNumber, to) : undefined;
    if (w ? "pending" in w : r.configPending) return setPending(true);
    setPending(false);
    const url = w && "url" in w ? w.url : undefined;
    if (url) window.open(url, "_blank", "noopener");
    setTrimmed(!!(w && "url" in w ? w.trimmed : r.trimmed));
    setSent({ lines: quotable, url });
    setDone(r.orderNumber);
  };
  if (done) return <div role="status" className="quote-done"><p>Resumen de cotización preparado (referencia {done}). Si se abrió WhatsApp, envía el mensaje a la vendedora para recibir su confirmación. No hay una compra confirmada.</p>{trimmed && <p>El mensaje era demasiado largo para WhatsApp y se recortó (nota o productos). La vendedora te confirmará el detalle completo.</p>}
    {sent && <ProformaActions orderNumber={done} area={AREA_LABEL[group]} lines={sent.lines} whatsappUrl={sent.url} />}</div>;
  if (!lines.length) return <div><h1 tabIndex={-1}>Cotización de {AREA_LABEL[group]}</h1><p>No hay productos en este carrito.</p><Link to={`/carrito#h-${group}`} className="btn">← Volver al carrito</Link></div>;
  const distinct = new Set(quotable.map((line) => line.productId)).size;
  const total = groupTotal(quotable);
  return <div className="quote-review">
    <nav className="quote-back" aria-label="Regreso al carrito"><Link to={`/carrito#h-${group}`} className="btn">← Volver al carrito</Link></nav>
    <section className="quote-hero" aria-labelledby="quote-title">
      <div className="quote-hero-copy">
        <span className="quote-eyebrow">Vista previa · Sin envío</span>
        <h1 id="quote-title" tabIndex={-1}>Tu selección,<br /><em>lista para revisar.</em></h1>
        <p>Confirma productos, variantes y cantidades de {AREA_LABEL[group]} {ropaPending ? "antes de descargar tu proforma." : "antes de solicitar tu cotización por WhatsApp."}</p>
        <a href="#quote-detail" className="quote-hero-link">Ver detalle <span aria-hidden="true">↓</span></a>
      </div>
      <div className="quote-hero-scene" aria-hidden="true"><div className="quote-stage"><span>01</span><strong>{AREA_LABEL[group]}</strong><small>Selección por área</small></div></div>
    </section>
    <div className="quote-state" role="note"><span className="quote-state-mark" aria-hidden="true">✓</span><div><strong>Selección preparada</strong><p>Todavía no se ha enviado ninguna cotización. Revisa el resumen antes de continuar.</p></div><span className="quote-state-pill">Pendiente de enviar</span></div>
    <div className="quote-heading"><span>RESUMEN DE COTIZACIÓN</span><h2>Revisa cada detalle<span>.</span></h2><p>Los datos corresponden a la selección actual de {AREA_LABEL[group]}.</p></div>
    <div className="quote-layout">
      <section className="quote-group" id="quote-detail" aria-labelledby="quote-group-title">
        <header className="quote-group-header"><span className="quote-group-number">01</span><div><small>ÁREA DE SELECCIÓN</small><h3 id="quote-group-title">{AREA_LABEL[group]}</h3></div><strong>{distinct} {distinct === 1 ? "producto" : "productos"}</strong></header>
        <ul className="quote-products">{checked.map((entry) => {
          const line = entry.line;
          const notice = noticeFor(entry, formatRD);
          const product = catalog.items.find((item) => item.id === line.productId);
          return <li key={line.variantId} className="quote-product">
            <div className="quote-product-image">{product ? <Photo product={product} /> : <div className="quote-missing-photo" role="img" aria-label={`${line.name}, sin foto`}>Sin foto</div>}</div>
            <div className="quote-product-copy"><strong>{line.name}</strong><span>Variante: {line.label}</span><span>Cantidad: {line.qty}</span>{notice && <span className="error" role="status">{notice}</span>}</div>
            <strong className="quote-product-price">{formatRD(line.price * line.qty)}</strong>
          </li>;
        })}</ul>
        <div className="quote-group-total"><span>Total de {AREA_LABEL[group]}</span><strong>{formatRD(total)}</strong></div>
      </section>
      <aside className="quote-sidebar" aria-labelledby="quote-sidebar-title">
        <span className="quote-overline">ANTES DE CONTINUAR</span><h3 id="quote-sidebar-title">Todo a la vista.</h3>
        <p>Confirma tus datos para solicitar una cotización. La disponibilidad se verifica con la vendedora.</p>
        <div className="quote-stat"><span>Productos distintos</span><strong>{distinct}</strong></div>
        <div className="quote-stat quote-stat-total"><span>Total de referencia</span><strong>{formatRD(total)}</strong></div>
        <p className="quote-legal">Cotización / Proforma, documento no fiscal, sujeto a disponibilidad, ITBIS incluido.</p>
        {group === "ropa" && <RopaSource catalog={catalog} />}
        {ropaPending ? <div className="quote-form">
          <p role="status">Configuración pendiente: el WhatsApp de esta área aún no está activo.</p>
          {quotable.length > 0
            ? <ProformaActions local orderNumber="BORRADOR" area={AREA_LABEL[group]} lines={quotable} />
            : <p>No hay prendas disponibles para la proforma.</p>}
        </div> : <form className="quote-form" noValidate onSubmit={(e) => e.preventDefault()}>
          <label>Nombre<input value={c.name} maxLength={MAX_NAME} onChange={(e) => setC({ ...c, name: e.target.value })} aria-invalid={!!errors.name} autoComplete="name" required /></label>
          {errors.name && <p role="alert" className="error">{errors.name}</p>}
          <label>Teléfono<input type="tel" value={c.phone} maxLength={MAX_PHONE} onChange={(e) => setC({ ...c, phone: e.target.value })} aria-invalid={!!errors.phone} autoComplete="tel" required /></label>
          {errors.phone && <p role="alert" className="error">{errors.phone}</p>}
          <label>Nota (opcional)<textarea value={c.note} maxLength={MAX_NOTE} onChange={(e) => setC({ ...c, note: e.target.value })} /></label>
          {errors.note && <p role="alert" className="error">{errors.note}</p>}
          {FEATURES.transferencia && <button type="button" className="buy" onClick={(e) => send(e, "transferencia")}>Pagar por transferencia</button>}
          {FEATURES.whatsapp && targets.length > 1 && <fieldset className="quote-to"><legend>¿A qué asesora la envías?</legend>
            {targets.map((a) => <label key={a}><input type="radio" name="quote-to" value={a} checked={to === a} onChange={() => setTo(a)} />{AREA_LABEL[a]}</label>)}
          </fieldset>}
          {FEATURES.whatsapp && !ropaPending && <>
            <p id="quote-notice" className="quote-notice">Al abrir WhatsApp, se cargará un borrador con tu nombre, teléfono, selección y nota, si la escribiste, dirigido a la asesora que elegiste. Tú decides si lo envías. No es una compra. No incluyas datos sensibles.</p>
            <LegalLinks className="quote-legal-links" />
            <button type="button" className="buy quote-send" aria-describedby="quote-notice" onClick={(e) => send(e, "whatsapp")}>Enviar a {AREA_LABEL[to]} por WhatsApp</button>
          </>}
          {noItems && <p role="alert" className="error">Ningún producto de esta selección está disponible ahora. Revisa el carrito.</p>}
          {pending && <p role="alert" className="error">Configuración pendiente: el WhatsApp de esta área aún no está activo. Intenta más tarde.</p>}
        </form>}
      </aside>
    </div>
  </div>;
}
