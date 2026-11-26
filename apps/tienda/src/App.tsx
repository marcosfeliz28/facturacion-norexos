import { useEffect, useState, type ReactNode } from "react";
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
        <Link to="/" className="brand">Tienda</Link>
        <nav aria-label="Áreas">
          {AREAS.map((a) => <Link key={a} to={`/${a}`}>{AREA_LABEL[a]}</Link>)}
          <Link to="/carrito">Carrito ({total})</Link>
        </nav>
      </header>
      <main id="main">{children}</main>
      <footer className="foot">Precios en RD$ con ITBIS incluido. Las cotizaciones no son facturas fiscales.</footer>
    </>
  );
}

export function App() {
  const path = usePath();
  const { catalog, error } = useCatalog();
  let page: ReactNode;
  const seg = path.split("/").filter(Boolean);
  if (error) page = <p role="alert">No se pudo cargar el catálogo. Intenta de nuevo más tarde.</p>;
  else if (!catalog) page = <p aria-busy="true">Cargando…</p>;
  else if (seg.length === 0) page = <HomePage catalog={catalog} />;
  else if ((AREAS as readonly string[]).includes(seg[0]!) && seg.length === 1) page = <CatalogPage key={seg[0]} catalog={catalog} area={seg[0] as Area} />;
  else if (seg[0] === "p" && seg[1]) page = <ProductPage key={seg[1]} catalog={catalog} slug={seg[1]} />;
  else if (seg[0] === "carrito") page = <CartPage />;
  else if (seg[0] === "cotizacion" && (AREAS as readonly string[]).includes(seg[1] ?? "")) page = <QuotePage group={seg[1] as Area} />;
  else page = <p>Página no encontrada. <Link to="/">Ir al inicio</Link></p>;
  return <Shell>{page}</Shell>;
}
