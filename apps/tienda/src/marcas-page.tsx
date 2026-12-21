import { useMemo, useState, type ReactNode } from "react";
import { foldText } from "./catalogView";
import { HIGHLIGHTS_URL, useHighlights, type Highlights } from "./destacados";
import { brandIndex, type Brand } from "./marcas.mjs";
import { Listing, NotFoundPage, Photo, ProductCard } from "./pages";
import { Link } from "./router";
import { useHead } from "./seo";
import type { Catalog } from "./types";

const amount = (n: number) => `${n} ${n === 1 ? "producto" : "productos"}`;

export function BrandTile({ brand }: { brand: Brand }) {
  const sample = brand.items.find((p) => p.imageUrl);
  return <li><Link to={`/marca/${brand.slug}`} className="brand-tile">
    {sample ? <Photo product={sample} decorative /> : <span className="brand-initial" aria-hidden="true">{brand.name[0]!.toUpperCase()}</span>}
    <strong>{brand.name}</strong> <span className="brand-count">{amount(brand.items.length)}</span>
  </Link></li>;
}

export function BrandsPage({ catalog }: { catalog: Catalog }) {
  useHead("Marcas | MACGEN", "Todas las marcas del catálogo de MACGEN.");
  const brands = useMemo(() => brandIndex(catalog.items), [catalog]);
  const [q, setQ] = useState("");
  const shown = brands.filter((b) => foldText(b.name).includes(foldText(q.trim())));
  return <>
    <h1>Marcas</h1>
    <div className="filters"><label>Buscar marca
      <input type="search" value={q} maxLength={60} onChange={(e) => setQ(e.target.value)} />
    </label></div>
    <p className="muted catalog-count" role="status" aria-live="polite">{shown.length} {shown.length === 1 ? "marca" : "marcas"}</p>
    {shown.length ? <ul className="brand-grid">{shown.map((b) => <BrandTile key={b.slug} brand={b} />)}</ul> : <p>No hay marcas con ese nombre.</p>}
  </>;
}

export function BrandPage({ catalog, slug }: { catalog: Catalog; slug: string }) {
  const brand = useMemo(() => brandIndex(catalog.items).find((b) => b.slug === slug), [catalog, slug]);
  useHead(brand ? `${brand.name} | MACGEN` : "Marca no encontrada | MACGEN", brand ? `Productos ${brand.name} en el catálogo de MACGEN.` : "", undefined, brand ? `marca/${slug}` : undefined);
  if (!brand) return <NotFoundPage title="Marca no encontrada" />;
  return <>
    <Listing items={brand.items} title={brand.name} path={`/marca/${slug}`} />
    <p className="brand-back"><Link to="/marcas">Ver todas las marcas</Link></p>
  </>;
}

function HighlightsPage({ catalog, title, lead, empty, pick }: { catalog: Catalog; title: string; lead: string; empty: string; pick: (h: Highlights) => ReactNode }) {
  useHead(`${title} | MACGEN`, lead);
  const h = useHighlights(catalog);
  const list = h.status === "listo" ? pick(h) : null;
  return <div className="mg-specials">
    <h1>{title}</h1>
    {list ? <><p className="muted">{lead}</p>{list}</>
      : h.status === "cargando" ? <p role="status" aria-live="polite" className="muted">Cargando…</p>
        : <section className="especiales-vacio">
          <p role={h.status === "error" ? "alert" : undefined}>{h.status === "error" ? "No pudimos cargar esta lista." : empty}</p>
          {h.status === "error" && HIGHLIGHTS_URL ? <button type="button" onClick={h.retry}>Reintentar</button> : <Link to="/marcas">Ver las marcas</Link>}
        </section>}
  </div>;
}

export function TopPage({ catalog }: { catalog: Catalog }) {
  return <HighlightsPage catalog={catalog} title="Más vendidos" lead="Lo que más se vendió en los últimos 30 días." empty="Todavía no hay ventas suficientes para esta lista."
    pick={({ top }) => top.length > 0 && <TopList items={top} className="grid" />} />;
}

export function SuperPage({ catalog }: { catalog: Catalog }) {
  return <HighlightsPage catalog={catalog} title="Super especiales" lead="Productos que bajaron de precio, de mayor a menor rebaja." empty="Ahora mismo no hay productos rebajados."
    pick={({ drops }) => drops.length > 0 && <DropList drops={drops} />} />;
}

const TopList = ({ items, className }: { items: Highlights["top"]; className: string }) =>
  <ol className={className}>{items.map((p, i) => <ProductCard key={p.id} p={p} rank={i + 1} />)}</ol>;
const DropList = ({ drops }: { drops: Highlights["drops"] }) =>
  <ul className="grid">{drops.map((d) => <ProductCard key={d.product.id} p={d.product} drop={d} />)}</ul>;

/** Portada: cada bloque aparece solo si el sistema de ventas trae datos para él. */
export function HomeHighlights({ catalog }: { catalog: Catalog }) {
  const h = useHighlights(catalog);
  if (h.status !== "listo") return null;
  return <>
    {h.drops.length > 0 && <section className="fx-deals" aria-labelledby="fx-deals-title">
      <div className="mg-section-head"><h2 id="fx-deals-title">Super especiales</h2><p>Las mayores rebajas de la tienda ahora mismo.</p></div>
      <DropList drops={h.drops.slice(0, 4)} />
      <Link to="/super-especiales" className="vt-ghost">Ver todos los super especiales</Link>
    </section>}
    {h.top.length > 0 && <section className="mg-section fx-top" aria-labelledby="fx-top-title">
      <div className="mg-section-head"><h2 id="fx-top-title">Los {h.top.length} más vendidos</h2><p>En los últimos 30 días.</p></div>
      <TopList items={h.top} className="fx-rail" />
    </section>}
  </>;
}
