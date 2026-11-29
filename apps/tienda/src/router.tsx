import { useEffect, useState, type MouseEvent, type ReactNode } from "react";

export function usePath(): string {
  const [path, setPath] = useState(() => window.location.pathname);
  useEffect(() => {
    const h = () => setPath(window.location.pathname);
    window.addEventListener("tienda-nav", h);
    window.addEventListener("popstate", h);
    return () => {
      window.removeEventListener("tienda-nav", h);
      window.removeEventListener("popstate", h);
    };
  }, []);
  return path;
}

export function navigate(to: string) {
  window.history.pushState({}, "", to);
  window.dispatchEvent(new Event("tienda-nav"));
  window.scrollTo?.(0, 0);
}

export function Link({ to, children, className, ariaCurrent, ariaLabel }: { to: string; children: ReactNode; className?: string; ariaCurrent?: "page"; ariaLabel?: string }) {
  const onClick = (e: MouseEvent<HTMLAnchorElement>) => {
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
    e.preventDefault();
    navigate(to);
  };
  return <a href={to} onClick={onClick} className={className} aria-current={ariaCurrent} aria-label={ariaLabel}>{children}</a>;
}
