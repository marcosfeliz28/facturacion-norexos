import { useEffect, useRef, useState, type ReactNode } from "react";
import { SpecialsPage } from "./especiales-page";
import { isBackup, refreshCatalog } from "./catalog-live";
import { API_URL, fetchCatalog } from "./api";
import { selectionCount, selectedLines, useCarts } from "./cart";
import { readSiteQuery, ACCOUNT_TRIGGER, Link, SPACE_PATH, usePath, useRouteFocus } from "./router";
import { LegalLinks } from "./legal";
import { isListingPath } from "./catalogView";
import { HIGHLIGHTS_URL } from "./destacados";
import { BrandPage, BrandsPage, SuperPage, TopPage } from "./marcas-page";
import { MySpacePage } from "./mi-espacio";
import { RopaPage } from "./Ropa";
import { AREAS, AREA_LABEL, type Area, type Catalog } from "./types";
import { CartPage, CatalogPage, HomePage, NotFoundPage, ProductPage, QuotePage, SearchPage } from "./pages";

function useCatalog() {
  const [state, set] = useState<{ catalog?: Catalog; error?: string }>({});
  const [attempt, setAttempt] = useState(0);
  const retrying = useRef(false);
  const [stale, setStale] = useState(false);
  useEffect(() => {
    let live = true;
    fetchCatalog().then(
      (catalog) => { if (live) { retrying.current = false; setStale(isBackup(catalog)); set({ catalog }); } },
      () => { if (live) { retrying.current = false; set({ error: "No se pudo cargar el catálogo." }); } },
    );
    return () => { live = false; };
  }, [attempt]);
  useEffect(() => {
    if (!API_URL || !state.catalog) return;
    const current = state.catalog;
    let disposed = false;
    let busy = false;
    const refresh = async () => {
      if (disposed || busy || document.hidden) return;
      busy = true;
      const next = await refreshCatalog(current, API_URL);
      busy = false;
      if (disposed) return;
      setStale(!next || isBackup(next));
      if (next) set({ catalog: next });
    };
    const timer = window.setInterval(refresh, 60000);
    document.addEventListener("visibilitychange", refresh);
    window.addEventListener("online", refresh);
    return () => {
      disposed = true;
      clearInterval(timer);
      document.removeEventListener("visibilitychange", refresh);
      window.removeEventListener("online", refresh);
    };
  }, [state.catalog]);
  const retry = () => {
    if (!state.error || retrying.current) return;
    retrying.current = true;
    set({});
    setAttempt((current) => current + 1);
  };
  return { ...state, stale, retry, hasRetried: attempt > 0 };
}

// Selector sobrio (orden 14-dic). Para quitarlo: borrar <ThemePicker /> en Shell; los ids se conservan para no perder la preferencia guardada.
const themes = [
  { id: "violeta", label: "Latón", color: "#8A6A3A" },
  { id: "esmeralda", label: "Salvia", color: "#4E6650" },
  { id: "cobalto", label: "Pizarra", color: "#4A5F73" },
  { id: "ambar", label: "Arcilla", color: "#94553A" },
] as const;

function ThemePicker() {
  const [theme, setTheme] = useState<string>(() => {
    try { const saved = localStorage.getItem("macgen-accent"); return themes.some((item) => item.id === saved) ? saved! : "violeta"; } catch { return "violeta"; }
  });
  useEffect(() => {
    document.documentElement.dataset.accent = themes.some((item) => item.id === theme) ? theme : "violeta";
    try { localStorage.setItem("macgen-accent", theme); } catch { /* preferencia solo en memoria */ }
  }, [theme]);
  // En el celular el selector se pliega a un solo círculo en la barra; en escritorio se ve completo.
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const toggle = useRef<HTMLButtonElement>(null);
  // Al cerrar desde dentro (Escape o elegir color) el foco vuelve al círculo; si no, quedaría en BODY.
  function closePicker() {
    const inside = box.current?.contains(document.activeElement);
    setOpen(false);
    if (inside && toggle.current?.getClientRects().length) toggle.current.focus({ preventScroll: true });
  }
  useEffect(() => {
    if (!open) return;
    const close = (event: Event) => {
      if (event instanceof KeyboardEvent ? event.key === "Escape" : !box.current?.contains(event.target as Node)) closePicker();
    };
    window.addEventListener("keydown", close);
    window.addEventListener("pointerdown", close);
    return () => { window.removeEventListener("keydown", close); window.removeEventListener("pointerdown", close); };
  }, [open]);
  const current = themes.find((item) => item.id === theme) ?? themes[0];
  return <div className={`theme-box${open ? " is-open" : ""}`} ref={box}>
    <button ref={toggle} type="button" className="theme-toggle" aria-expanded={open} aria-controls="theme-picker" aria-label={`Color de la pantalla: ${current.label}`} onClick={() => setOpen(!open)}>
      <span style={{ background: current.color }} />
    </button>
    <div id="theme-picker" className="theme-picker" role="group" aria-label="Cambiar color de la pantalla">
      <span>Color: {current.label}</span>
      {themes.map((item) => <button key={item.id} type="button" className="theme-choice" style={{ background: item.color }} aria-label={item.label} aria-pressed={theme === item.id} onClick={() => { setTheme(item.id); if (open) closePicker(); }} />)}
    </div>
  </div>;
}

function Icon({ kind }: { kind: "menu" | "close" | "bag" | "search" | "user" }) {
  return <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
    {kind === "menu" && <path d="M4 8h16M4 16h16" />}
    {kind === "close" && <path d="m6 6 12 12M18 6 6 18" />}
    {kind === "bag" && <><path d="M5 8h14l-1 12H6z" /><path d="M9 8V6a3 3 0 0 1 6 0v2" /></>}
    {kind === "search" && <><circle cx="11" cy="11" r="6" /><path d="m20 20-4.5-4.5" /></>}
    {kind === "user" && <><circle cx="12" cy="8" r="4" /><path d="M4 21a8 8 0 0 1 16 0" /></>}
  </svg>;
}

function MobileNavIcon({ kind }: { kind: "inicio" | "maquillaje" | "suplementos" | "fajas" | "ropa" }) {
  return <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
    {kind === "inicio" && <><path d="m3 10 9-7 9 7v10a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1z" /><path d="M9 21v-7h6v7" /></>}
    {kind === "maquillaje" && <><path d="M8 4h8v4H8zM7 8h10v12a1 1 0 0 1-1 1H8a1 1 0 0 1-1-1z" /><path d="M10 4V2h4v2M9 13h6" /></>}
    {kind === "suplementos" && <><rect x="3" y="7" width="18" height="10" rx="5" /><path d="M12 7v10" /></>}
    {kind === "ropa" && <path d="M5 3h14l2 17h-7l-2-8-2 8H3L5 3zm0 4h14" />}
    {kind === "fajas" && <><path d="m7 4-4 3 2 4 2-1v10h10V10l2 1 2-4-4-3-2 2H9z" /><path d="M9 6h6" /></>}
  </svg>;
}

export function Shell({ children, hideFooter = false, catalog }: { children: ReactNode; hideFooter?: boolean; catalog?: Catalog }) {
  const carts = useCarts();
  const path = usePath();
  const siteQuery = readSiteQuery(path, typeof window === "undefined" ? "" : window.location.search);
  const total = selectionCount(carts);
  const trayProducts = [...new Map(selectedLines(carts).map((line) => [line.productId, line])).values()];
  const images = new Map(catalog?.items.map((product) => [product.id, product.imageUrl]) ?? []);
  const [menuOpen, setMenuOpen] = useState(false);
  const menuButton = useRef<HTMLButtonElement>(null);
  useEffect(() => { setMenuOpen(false); }, [path]);
  // Alturas de la cabecera fija y de la barra inferior, para que el foco y los anclas no queden tapados (E-05, E-15).
  useEffect(() => {
    const root = document.documentElement;
    const measure = () => {
      let top = 0;
      document.querySelectorAll<HTMLElement>(".top, .mobile-search").forEach((el) => { if (/sticky|fixed/.test(getComputedStyle(el).position)) top += el.getBoundingClientRect().height; });
      const bar = document.querySelector<HTMLElement>(".mobile-bottom-nav");
      root.style.setProperty("--sticky-top", `${Math.ceil(top)}px`);
      root.style.setProperty("--bottom-bar", `${Math.ceil(bar && getComputedStyle(bar).display !== "none" ? bar.getBoundingClientRect().height : 0)}px`);
    };
    measure();
    window.addEventListener("resize", measure);
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(measure);
    document.querySelectorAll(".top, .mobile-search, .mobile-bottom-nav").forEach((el) => observer?.observe(el));
    return () => { window.removeEventListener("resize", measure); observer?.disconnect(); };
  }, []);
  useEffect(() => {
    if (!menuOpen) return;
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.defaultPrevented) return;
      setMenuOpen(false);
      menuButton.current?.focus({ preventScroll: true });
    };
    window.addEventListener("keydown", closeOnEscape);
    return () => window.removeEventListener("keydown", closeOnEscape);
  }, [menuOpen]);
  return (
    <>
      <a className="skip" href="#main">Saltar al contenido</a>
      <header className="top">
        <Link to="/" className="brand">MACGEN</Link>
        <ThemePicker />
        <button ref={menuButton} className="menu-toggle" type="button" aria-expanded={menuOpen} aria-controls="header-panel" onClick={() => setMenuOpen(!menuOpen)}><Icon kind={menuOpen ? "close" : "menu"} /><span className="sr-only">Menú</span></button>
        <Link to={SPACE_PATH} id={ACCOUNT_TRIGGER.slice(1)} className="header-account" ariaLabel="Mi espacio" ariaCurrent={path === SPACE_PATH ? "page" : undefined}>
          <Icon kind="user" />
        </Link>
        <Link to="/carrito" className="header-cart" ariaLabel={`Ir a Caja, ${total === 1 ? "1 producto" : `${total} productos`}`}><Icon kind="bag" /><span>{total}</span></Link>
        <div id="header-panel" className={`header-panel ${menuOpen ? "is-open" : ""}`}>
          <nav aria-label="Áreas" onClick={() => setMenuOpen(false)}>
            {AREAS.map((a) => <Link key={a} to={`/${a}`} ariaCurrent={path === `/${a}` ? "page" : undefined}>{AREA_LABEL[a]}</Link>)}
            <Link to="/marcas" ariaCurrent={path === "/marcas" ? "page" : undefined}>Marcas</Link>
            {HIGHLIGHTS_URL ? <>
              <Link to="/mas-vendidos" ariaCurrent={path === "/mas-vendidos" ? "page" : undefined}>Más vendidos</Link>
              <Link to="/super-especiales" ariaCurrent={path === "/super-especiales" ? "page" : undefined}>Super especiales</Link>
            </> : <Link to="/especiales">Especiales</Link>}
            <Link to="/carrito">Ir a Caja ({total})</Link>
          </nav>
        </div>
      </header>
      {/* En las páginas de área ya está su buscador: uno solo por página (pedido de Marcos, 14-dic). */}
      {!AREAS.some((a) => path === `/${a}`) && <form className="mobile-search" action="/buscar" method="get" role="search">
        <label className="sr-only" htmlFor="site-search">Buscar productos</label>
        <input key={path + siteQuery} defaultValue={siteQuery} id="site-search" type="search" name="q" placeholder="Buscar productos, marcas o categorías" maxLength={120} required />
        <button type="submit" aria-label="Buscar"><Icon kind="search" /></button>
      </form>}
      {total > 0 && (path.startsWith("/p/") || isListingPath(path)) && <aside className="selected-tray" aria-label="Productos añadidos a la plataforma">
        <div className="selected-tray-head"><strong aria-live="polite">Tu selección · {total} de 20</strong><Link to="/carrito#plataforma">Ver plataforma →</Link></div>
        <ol>{trayProducts.map((line, index) => <li key={line.productId}><span>{String(index + 1).padStart(2, "0")}</span>{images.get(line.productId) ? <img src={images.get(line.productId)!} alt="" loading="lazy" /> : <span className="selected-tray-missing">Sin foto</span>}<span title={line.name}>{line.name}</span></li>)}</ol>
      </aside>}
      <nav className="mobile-bottom-nav" aria-label="Secciones de la tienda">
        <Link to="/" ariaCurrent={path === "/" ? "page" : undefined}><MobileNavIcon kind="inicio" /><span>Inicio</span></Link>
        <Link to="/maquillaje" ariaCurrent={path === "/maquillaje" ? "page" : undefined}><MobileNavIcon kind="maquillaje" /><span>Maquillaje</span></Link>
        <Link to="/suplementos" ariaCurrent={path === "/suplementos" ? "page" : undefined}><MobileNavIcon kind="suplementos" /><span>Suplementos</span></Link>
        <Link to="/fajas-tenis" ariaCurrent={path === "/fajas-tenis" ? "page" : undefined}><MobileNavIcon kind="fajas" /><span>Fajas y tenis</span></Link>
        <Link to="/ropa" ariaCurrent={path === "/ropa" ? "page" : undefined}><MobileNavIcon kind="ropa" /><span>Ropa</span></Link>
      </nav>
      <main id="main" tabIndex={-1}>{children}</main>
      {/* Camino a pagar siempre a la vista (pedido de Marcos, 14-dic): misma ruta /carrito de siempre. */}
      {total > 0 && !path.startsWith("/carrito") && <nav aria-label="Atajo a la Caja"><Link to="/carrito" className="go-checkout" ariaLabel={`Ir a Caja, ${total === 1 ? "1 producto elegido" : `${total} productos elegidos`}`}>Ir a Caja <b>{total}</b> <span aria-hidden="true">→</span></Link></nav>}
      {!hideFooter && <footer className="foot">
        <div className="foot-inner">
          <p className="foot-brand">MACGEN</p>
          <nav aria-label="Áreas en el pie">{AREAS.map((a) => <Link key={a} to={`/${a}`} ariaCurrent={path === `/${a}` ? "page" : undefined}>{AREA_LABEL[a]}</Link>)}<Link to="/carrito">Ir a Caja</Link></nav>
          <p>Tienda física en Plaza Lope de Vega, Santo Domingo. Cotización directa por WhatsApp.</p>
          <p>Precios en RD$ con ITBIS incluido. Las cotizaciones no son facturas fiscales.</p>
          <LegalLinks />
        </div>
      </footer>}
    </>
  );
}

function HomeLoading() {
  // Misma geometría que el Hero real para no mover la página al llegar el catálogo.
  return <div className="home-loading" role="status" aria-live="polite">
    <span className="sr-only">Cargando catálogo</span>
    {/* Pide la serif (normal e itálica) mientras carga: si llega después del titular, el texto salta (CLS). */}
    <span className="vt-font-warm" aria-hidden="true">Aa <em>Aa</em></span>
    <section className="mg-hero loading-hero" aria-hidden="true">
      <div className="mg-hero-copy">
        <div className="loading-bar loading-eyebrow" />
        <div className="loading-bar loading-title" />
        <div className="loading-bar loading-title loading-title-short" />
        <div className="loading-bar loading-description" />
        <div className="loading-bar loading-action" />
      </div>
      <div className="mg-index">{Array.from({ length: 4 }, (_, i) => <div className="mg-index-item" key={i} />)}</div>
    </section>
  </div>;
}

function CatalogLoading() {
  return <section className="catalog-loading" role="status" aria-live="polite" aria-busy="true">
    <span className="sr-only">Cargando catálogo</span>
    <div className="catalog-loading-heading" aria-hidden="true"><div /><div /></div>
    <div className="catalog-loading-grid" aria-hidden="true">{Array.from({ length: 6 }, (_, i) =>
      <div className="catalog-loading-card" key={i}><div /><span /><span /></div>
    )}</div>
  </section>;
}

function CatalogError({ onRetry, focusRetry }: { onRetry: () => void; focusRetry: boolean }) {
  const retryButton = useRef<HTMLButtonElement>(null);
  useEffect(() => { if (focusRetry) retryButton.current?.focus(); }, [focusRetry]);
  return <section className="catalog-error" role="alert">
    <div className="catalog-error-panel">
      <p className="catalog-error-kicker">MACGEN · Catálogo</p>
      <h1>No pudimos mostrar los productos</h1>
      <p>El catálogo no terminó de cargar. Reintentar no borra los productos que ya seleccionaste.</p>
      <button ref={retryButton} type="button" className="catalog-error-retry" onClick={onRetry}>Intentar de nuevo</button>
      <p className="catalog-error-note">Puedes volver a intentarlo. Las áreas se mostrarán cuando cargue el catálogo.</p>
    </div>
    <div className="catalog-error-visual" aria-hidden="true"><div className="catalog-error-disc"><span>MACGEN</span></div></div>
  </section>;
}

export function App() {
  const path = usePath();
  const { catalog, stale, error, retry, hasRetried } = useCatalog();
  let page: ReactNode;
  const seg = path.split("/").filter(Boolean);
  useRouteFocus(!!catalog || seg[0] === "mi-espacio");
  if (seg[0] === "mi-espacio" && seg.length === 1) page = <MySpacePage />;
  else if (error) page = <CatalogError onRetry={retry} focusRetry={hasRetried} />;
  else if (!catalog) page = path === "/" ? <HomeLoading /> : <CatalogLoading />;
  else if (seg.length === 0) page = <HomePage catalog={catalog} />;
  else if (path === "/marcas") page = <BrandsPage catalog={catalog} />;
  else if (seg[0] === "marca" && seg[1] && seg.length === 2) page = <BrandPage key={seg[1]} catalog={catalog} slug={seg[1]} />;
  else if (path === "/mas-vendidos") page = <TopPage catalog={catalog} />;
  else if (path === "/super-especiales") page = <SuperPage catalog={catalog} />;
  else if (path === "/especiales") page = <SpecialsPage catalog={catalog} />;
  else if (seg[0] === "buscar") page = <SearchPage key={(new URLSearchParams(window.location.search).get("q") ?? "").slice(0, 120)} catalog={catalog} query={new URLSearchParams(window.location.search).get("q") ?? ""} />;
  else if (seg.length === 1 && seg[0] === "ropa") page = <RopaPage catalog={catalog} />;
  else if ((AREAS as readonly string[]).includes(seg[0]!) && seg.length === 1) page = <CatalogPage key={seg[0]} catalog={catalog} area={seg[0] as Area} />;
  else if (seg[0] === "p" && seg[1]) page = <ProductPage key={seg[1]} catalog={catalog} slug={seg[1]} />;
  else if (seg[0] === "carrito") page = <CartPage catalog={catalog} />;
  else if (seg[0] === "cotizacion" && (AREAS as readonly string[]).includes(seg[1] ?? "")) page = <QuotePage key={seg[1]} group={seg[1] as Area} catalog={catalog} />;
  else page = <NotFoundPage />;
  return <Shell catalog={catalog} hideFooter={!catalog && path === "/"}>{stale && <p role="status" className="muted">No se pudo actualizar el inventario. Confirma disponibilidad y precio con tu asesora.</p>}{page}</Shell>;
}
