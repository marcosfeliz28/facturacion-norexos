import { useEffect, useState, type ReactNode } from "react";
import { fetchCatalog } from "./api";
import { selectionCount, useCarts } from "./cart";
import { Link, usePath } from "./router";
import { AREAS, AREA_LABEL, type Area, type Catalog } from "./types";
import { CartPage, CatalogPage, HomePage, ProductPage, QuotePage, SearchPage } from "./pages";

function useCatalog() {
  const [state, set] = useState<{ catalog?: Catalog; error?: string }>({});
  useEffect(() => {
    let live = true;
    fetchCatalog().then((catalog) => live && set({ catalog }), (e: Error) => live && set({ error: e.message }));
    return () => { live = false; };
  }, []);
  return state;
}

const themes = [
  { id: "violeta", label: "Violeta", color: "#6d28d9" },
  { id: "esmeralda", label: "Esmeralda", color: "#0c8564" },
  { id: "cobalto", label: "Cobalto", color: "#1767c5" },
  { id: "ambar", label: "Ámbar", color: "#a76608" },
] as const;

function ThemePicker() {
  const [theme, setTheme] = useState<string>(() => {
    try { const saved = localStorage.getItem("macgen-accent"); return themes.some((item) => item.id === saved) ? saved! : "violeta"; } catch { return "violeta"; }
  });
  useEffect(() => {
    document.documentElement.dataset.accent = themes.some((item) => item.id === theme) ? theme : "violeta";
    try { localStorage.setItem("macgen-accent", theme); } catch { /* preferencia solo en memoria */ }
  }, [theme]);
  return <div className="theme-picker" role="group" aria-label="Cambiar color de la pantalla">
    <span>Color: {themes.find((item) => item.id === theme)?.label ?? "Violeta"}</span>
    {themes.map((item) => <button key={item.id} type="button" className="theme-choice" style={{ background: item.color }} aria-label={item.label} aria-pressed={theme === item.id} onClick={() => setTheme(item.id)} />)}
  </div>;
}

export function Shell({ children }: { children: ReactNode }) {
  const carts = useCarts();
  const total = selectionCount(carts);
  const [menuOpen, setMenuOpen] = useState(false);
  useEffect(() => {
    if (!menuOpen) return;
    const closeOnEscape = (event: KeyboardEvent) => { if (event.key === "Escape") setMenuOpen(false); };
    window.addEventListener("keydown", closeOnEscape);
    return () => window.removeEventListener("keydown", closeOnEscape);
  }, [menuOpen]);
  return (
    <>
      <a className="skip" href="#main">Saltar al contenido</a>
      <header className="top">
        <Link to="/" className="brand">MACGEN</Link>
        <button className="menu-toggle" type="button" aria-expanded={menuOpen} aria-controls="header-panel" onClick={() => setMenuOpen(!menuOpen)}>☰ <span className="sr-only">Menú</span></button>
        <Link to="/carrito" className="header-cart" aria-label={`Revisar compra, ${total} productos`}>▣ <span>{total}</span></Link>
        <div id="header-panel" className={`header-panel ${menuOpen ? "is-open" : ""}`}>
          <nav aria-label="Áreas" onClick={() => setMenuOpen(false)}>
            {AREAS.map((a) => <Link key={a} to={`/${a}`}>{AREA_LABEL[a]}</Link>)}
            <Link to="/carrito">Revisar compra ({total})</Link>
          </nav>
          <ThemePicker />
        </div>
      </header>
      <form className="mobile-search" action="/buscar" method="get" role="search">
        <label className="sr-only" htmlFor="site-search">Buscar productos</label>
        <input id="site-search" type="search" name="q" placeholder="Buscar productos, marcas o categorías" required />
        <button type="submit" aria-label="Buscar">⌕</button>
      </form>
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
  else if (seg[0] === "buscar") page = <SearchPage catalog={catalog} query={new URLSearchParams(window.location.search).get("q") ?? ""} />;
  else if ((AREAS as readonly string[]).includes(seg[0]!) && seg.length === 1) page = <CatalogPage catalog={catalog} area={seg[0] as Area} />;
  else if (seg[0] === "p" && seg[1]) page = <ProductPage key={seg[1]} catalog={catalog} slug={seg[1]} />;
  else if (seg[0] === "carrito") page = <CartPage />;
  else if (seg[0] === "cotizacion" && (AREAS as readonly string[]).includes(seg[1] ?? "")) page = <QuotePage group={seg[1] as Area} />;
  else page = <p>Página no encontrada. <Link to="/">Ir al inicio</Link></p>;
  return <Shell>{page}</Shell>;
}
