import { useEffect, useState, type MouseEvent, type ReactNode } from "react";

/** Cada cambio de ruta incrementa `seq`: así el foco se mueve una sola vez por navegación. */
export type NavKind = "inicial" | "push" | "pop";
/** `forceReturn`: el regreso al disparador viene de cerrar Mi espacio y gana al #ancla de la página destino. */
export interface RouteState { path: string; hash: string; seq: number; kind: NavKind; returnFocus?: string; forceReturn?: boolean }

export const ACCOUNT_TRIGGER = "#account-link";
export const SPACE_PATH = "/mi-espacio";

let route: RouteState = { path: "/", hash: "", seq: 0, kind: "inicial" };
let pendingReturn: string | undefined;
let catalogFocusSequence = -1;
const sync = (kind: NavKind, returnFocus?: string, forceReturn = false) => {
  route = { path: window.location.pathname, hash: window.location.hash, seq: route.seq + 1, kind, returnFocus, forceReturn };
};
if (typeof window !== "undefined") {
  if (/^\/cart\/?$/.test(window.location.pathname)) {
    window.history.replaceState(window.history.state, "", "/carrito" + window.location.search + window.location.hash);
  }
  route = { path: window.location.pathname, hash: window.location.hash, seq: 0, kind: "inicial" };
  // Se registra al importar: corre antes que los oyentes de React.
  window.addEventListener("popstate", () => {
    const leavingSpace = route.path === SPACE_PATH && window.location.pathname !== SPACE_PATH;
    sync("pop", pendingReturn ?? (leavingSpace ? ACCOUNT_TRIGGER : undefined), !!pendingReturn);
    pendingReturn = undefined;
  });
  // Cambio de #ancla escrito en la barra de direcciones o por un enlace nativo (no dispara popstate nuevo).
  window.addEventListener("hashchange", () => {
    if (route.hash === window.location.hash) return;
    sync("pop");
    window.dispatchEvent(new Event("tienda-nav"));
  });
}

export function useRoute(): RouteState {
  const [, setTick] = useState(0);
  useEffect(() => {
    const h = () => setTick((n) => n + 1);
    window.addEventListener("tienda-nav", h);
    window.addEventListener("popstate", h);
    return () => {
      window.removeEventListener("tienda-nav", h);
      window.removeEventListener("popstate", h);
    };
  }, []);
  return route;
}

export function usePath(): string {
  return useRoute().path;
}

export function navigate(to: string, options: { returnFocus?: string } = {}) {
  window.history.pushState({ tienda: true, from: window.location.pathname }, "", to);
  sync("push", options.returnFocus, !!options.returnFocus);
  window.dispatchEvent(new Event("tienda-nav"));
  window.scrollTo?.(0, 0);
}

/** Cierra Mi espacio: vuelve a la página anterior de la tienda, o al inicio si se entró directo. */
export function closeSpace() {
  const state = window.history.state as { tienda?: boolean } | null;
  if (state?.tienda) {
    pendingReturn = ACCOUNT_TRIGGER;
    window.history.back();
  } else navigate("/", { returnFocus: ACCOUNT_TRIGGER });
}

function anchorTarget(hash: string, doc: Document): HTMLElement | null {
  if (hash.length <= 1) return null;
  let id = hash.slice(1);
  try { id = decodeURIComponent(id); } catch { /* se usa el texto tal cual */ }
  return doc.getElementById(id);
}

/** La tarjeta montada reclama el retorno antes del efecto de foco genérico. */
export function claimCatalogReturnFocus(): boolean {
  if (route.kind !== "pop" || route.returnFocus || catalogFocusSequence === route.seq || anchorTarget(route.hash, document)) return false;
  catalogFocusSequence = route.seq;
  return true;
}

/**
 * Mueve el foco cuando el contenido de la ruta ya está montado.
 * El retorno forzado de Mi espacio precede al ancla. Si el catálogo reclamó
 * la navegación, conserva el foco de su tarjeta. El H1 solo es el respaldo.
 * Carga inicial sin ancla: no se roba el foco.
 */
export function focusAfterNavigation(state: RouteState, doc: Document = document): boolean {
  let target: HTMLElement | null = null;
  let scroll = false;
  const returnTarget = state.returnFocus ? doc.querySelector<HTMLElement>(state.returnFocus) : null;
  if (state.forceReturn && returnTarget) target = returnTarget;
  if (!target) {
    target = anchorTarget(state.hash, doc);
    scroll = !!target;
  }
  if (!target && state.kind !== "inicial") target = returnTarget ?? doc.querySelector<HTMLElement>("main h1") ?? doc.getElementById("main");
  if (!target) return false;
  if (!target.hasAttribute("tabindex") && !/^(A|BUTTON|INPUT|SELECT|TEXTAREA)$/.test(target.tagName)) target.setAttribute("tabindex", "-1");
  target.focus({ preventScroll: true });
  if (scroll) scrollBelowHeader(target, doc);
  return true;
}

/**
 * Deja el elemento justo bajo la cabecera fija, cualquiera sea su altura (a 768 px puede pasar de 250 px).
 * Se repite tras pintar: al cargar por URL el navegador aplica su propio desplazamiento al #ancla
 * (con scroll-margin) después de montar la página; cada ajuste mide de nuevo, así que es idempotente.
 */
function scrollBelowHeader(target: HTMLElement, doc: Document) {
  const win = doc.defaultView;
  if (!win || typeof target.getBoundingClientRect !== "function") { target.scrollIntoView({ block: "start" }); return; }
  const sequence = route.seq;
  const adjust = () => {
    if (route.seq !== sequence || target.isConnected === false) return;
    let header = 0;
    doc.querySelectorAll<HTMLElement>(".top, .mobile-search, .selected-tray").forEach((el) => {
      if (win.getComputedStyle(el).display !== "none") header = Math.max(header, el.getBoundingClientRect().bottom);
    });
    const delta = target.getBoundingClientRect().top - header - 16;
    if (Math.abs(delta) > 1) win.scrollBy(0, delta);
  };
  adjust();
  if (typeof win.requestAnimationFrame === "function") win.requestAnimationFrame(() => { adjust(); win.setTimeout(adjust, 150); });
}

/** `ready` evita actuar mientras el catálogo aún se carga de forma asíncrona. */
export function useRouteFocus(ready: boolean) {
  const state = useRoute();
  const [done, setDone] = useState(-1);
  useEffect(() => {
    if (!ready || done === state.seq || route.seq !== state.seq) return;
    if (catalogFocusSequence !== state.seq) focusAfterNavigation(state);
    setDone(state.seq);
  }, [ready, done, state]);
}

export function Link({ to, children, className, ariaCurrent, ariaLabel, id }: { to: string; children: ReactNode; className?: string; ariaCurrent?: "page"; ariaLabel?: string; id?: string }) {
  const onClick = (e: MouseEvent<HTMLAnchorElement>) => {
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
    e.preventDefault();
    navigate(to);
  };
  return <a id={id} href={to} onClick={onClick} className={className} aria-current={ariaCurrent} aria-label={ariaLabel}>{children}</a>;
}

export function readSiteQuery(path: string, search: string): string {
  return path === "/buscar" ? (new URLSearchParams(search).get("q") ?? "").slice(0, 120) : "";
}
