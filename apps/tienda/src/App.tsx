import { useEffect, useRef, useState, type ReactNode } from "react";
import { fetchCatalog } from "./api";
import { groupCount, useCarts } from "./cart";
import { Link, usePath } from "./router";
import { AREAS, AREA_LABEL, type Area, type Catalog } from "./types";
import { CartPage, CatalogPage, HomePage, ProductPage, QuotePage } from "./pages";

function useCatalog() {
  const [state, set] = useState<{ catalog?: Catalog; error?: string }>({});
  useEffect(() => {
    let live = true;
    fetchCatalog().then((catalog) => live && set({ catalog }), (e: Error) => live && set({ error: e.message }));
    return () => { live = false; };
  }, []);
  return state;
}

export function Shell({ children }: { children: ReactNode }) {
  const carts = useCarts();
  const total = AREAS.reduce((s, a) => s + groupCount(carts[a]), 0);
  return (
    <>
      <a className="skip" href="#main">Saltar al contenido</a>
      <header className="top">
        <Link to="/" className="brand">
          <span>Norexos</span><small>Tienda</small>
        </Link>
        <nav className="desktop-nav" aria-label="Áreas">
          {AREAS.map((a) => <Link key={a} to={`/${a}`}>{AREA_LABEL[a]}</Link>)}
        </nav>
        <details className="mobile-nav">
          <summary>Áreas</summary>
          <div>{AREAS.map((a) => <Link key={a} to={`/${a}`}>{AREA_LABEL[a]}</Link>)}</div>
        </details>
        <Link to="/carrito" className="cart-link">
          <span>Carrito</span><strong aria-label={`${total} ${total === 1 ? "producto" : "productos"}`}>{total}</strong>
        </Link>
      </header>
      <main id="main" tabIndex={-1}>{children}</main>
      <footer className="foot">Precios en RD$ con ITBIS incluido. Las cotizaciones no son facturas fiscales.</footer>
    </>
  );
}

export function App() {
  const path = usePath();
  const previousPath = useRef(path);
  const { catalog, error } = useCatalog();
  useEffect(() => {
    if (previousPath.current === path) return;
    previousPath.current = path;
    document.querySelector<HTMLDetailsElement>(".mobile-nav[open]")?.removeAttribute("open");
    requestAnimationFrame(() => document.getElementById("main")?.focus({ preventScroll: true }));
  }, [path]);
  let page: ReactNode;
  const seg = path.split("/").filter(Boolean);
  if (error) page = (
    <section className="state-panel error-state" role="alert">
      <span className="state-icon" aria-hidden="true">!</span>
      <div><h1>No pudimos cargar el catálogo</h1><p>Intenta de nuevo más tarde.</p></div>
    </section>
  );
  else if (!catalog) page = (
    <section className="loading-state" aria-busy="true" aria-labelledby="loading-title">
      <h1 id="loading-title">Cargando catálogo</h1>
      <div className="skeleton-grid" aria-hidden="true">
        {Array.from({ length: 4 }, (_, i) => <span className="skeleton-card" key={i} />)}
      </div>
    </section>
  );
  else if (seg.length === 0) page = <HomePage catalog={catalog} />;
  else if ((AREAS as readonly string[]).includes(seg[0]!) && seg.length === 1) page = <CatalogPage key={seg[0]} catalog={catalog} area={seg[0] as Area} />;
  else if (seg[0] === "p" && seg[1]) page = <ProductPage key={seg[1]} catalog={catalog} slug={seg[1]} />;
  else if (seg[0] === "carrito") page = <CartPage />;
  else if (seg[0] === "cotizacion" && (AREAS as readonly string[]).includes(seg[1] ?? "")) page = <QuotePage key={seg[1]} group={seg[1] as Area} />;
  else page = <p>Página no encontrada. <Link to="/">Ir al inicio</Link></p>;
  return <Shell>{page}</Shell>;
}
