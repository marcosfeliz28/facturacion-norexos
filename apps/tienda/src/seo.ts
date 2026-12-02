import { useEffect } from "react";
import type { Product } from "./types";
import { HOME_HEAD, productHead as libProductHead, productJsonLd as libProductJsonLd } from "../scripts/seo-lib.mjs";

export function useHead(title: string, description: string, jsonLd?: object) {
  useEffect(() => {
    document.title = title;
    let m = document.querySelector<HTMLMetaElement>('meta[name="description"]');
    if (!m) {
      m = document.createElement("meta");
      m.name = "description";
      document.head.appendChild(m);
    }
    m.content = description;
    document.getElementById("ld-json")?.remove();
    if (jsonLd) {
      const s = document.createElement("script");
      s.id = "ld-json";
      s.type = "application/ld+json";
      s.text = JSON.stringify(jsonLd);
      document.head.appendChild(s);
    }
    return () => document.getElementById("ld-json")?.remove();
  }, [title, description, jsonLd]);
}

/** Origen real de la página en el navegador; en el build lo da SITE_URL (scripts/prerender.mjs). */
const pageBase = () => (typeof location !== "undefined" && /^https?:/.test(location.origin) ? location.origin : "");

/** Título, descripción y JSON-LD del producto: misma función pura que usa el prerender. */
export const productHead = (p: Product) => libProductHead(p, pageBase());
export const productJsonLd = (p: Product) => libProductJsonLd(p, pageBase());
export { HOME_HEAD };
