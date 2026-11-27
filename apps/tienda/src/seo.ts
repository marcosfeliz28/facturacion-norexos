import { useEffect } from "react";
import { formatRD } from "./format";
import { AREA_LABEL, type Area, type Product } from "./types";

export interface HeadSpec {
  title: string;
  description: string;
  /** Ruta de la página (p. ej. "/p/slug"); con VITE_SITE_URL produce canonical y og:url. */
  path?: string;
  /** Ruta o URL de la foto del producto para og:image. */
  image?: string | null;
  jsonLd?: object;
}

/** Base del sitio sin barra final; "" si falta o no es http(s). */
export const siteBase = (v: string | undefined) => {
  const b = (v ?? "").trim().replace(/\/+$/, "");
  return /^https?:\/\/[^\s/]+/.test(b) ? b : "";
};

const SITE = siteBase((import.meta.env as Record<string, string | undefined>).VITE_SITE_URL);
const abs = (base: string, p: string) => (/^https?:\/\//.test(p) ? p : base + (p.startsWith("/") ? p : `/${p}`));

const fromPrice = (p: Product): number | null => (p.variants.length ? Math.min(...p.variants.map((v) => v.price)) : null);
const clip = (s: string, n = 155) => (s.length > n ? `${s.slice(0, n - 1).trimEnd()}…` : s);

export const homeHead = (): HeadSpec => ({
  title: "Tienda | Maquillaje, suplementos, fajas y tenis",
  description: "Compra maquillaje, suplementos, fajas y tenis. Pide tu cotización en línea.",
  path: "/",
});

export const areaHead = (area: Area): HeadSpec => ({
  title: `${AREA_LABEL[area]} | Tienda`,
  description: `Catálogo de ${AREA_LABEL[area].toLowerCase()}: precios en RD$ y disponibilidad. Pide tu cotización en línea.`,
  path: `/${area}`,
});

export function productHead(p: Product, base = SITE): HeadSpec {
  const min = fromPrice(p);
  const lead = `${p.name}, ${p.brand}.${min !== null ? ` Desde ${formatRD(min)}.` : ""}`;
  return {
    title: `${p.name} | ${p.brand} | ${AREA_LABEL[p.area]}`,
    description: clip(p.description.trim() ? `${lead} ${p.description.trim()}` : lead),
    path: `/p/${encodeURIComponent(p.slug)}`,
    image: p.imageUrl,
    jsonLd: productJsonLd(p, base),
  };
}

const AV = { disponible: "InStock", pocas: "LimitedAvailability", agotado: "OutOfStock" } as const;

/** Product schema.org solo con campos del contrato público: sin SKU, sin rating, sin description vacía. */
export function productJsonLd(p: Product, base = SITE) {
  const desc = p.description.trim();
  return {
    "@context": "https://schema.org",
    "@type": "Product",
    name: p.name,
    ...(desc ? { description: desc } : {}),
    brand: { "@type": "Brand", name: p.brand },
    category: p.category,
    ...(p.imageUrl ? { image: base ? abs(base, p.imageUrl) : p.imageUrl } : {}),
    offers: p.variants.map((v) => ({
      "@type": "Offer",
      name: v.label,
      price: v.price.toFixed(2),
      priceCurrency: "DOP",
      availability: `https://schema.org/${AV[v.availability]}`,
    })),
  };
}

function setTag(sel: string, make: () => HTMLElement, attr: string, value: string | undefined) {
  let el = document.head.querySelector<HTMLElement>(sel);
  if (value === undefined) return void el?.remove();
  if (!el) {
    el = make();
    document.head.appendChild(el);
  }
  el.setAttribute(attr, value);
}
const meta = (key: "name" | "property", name: string, content: string | undefined) =>
  setTag(`meta[${key}="${name}"]`, () => { const m = document.createElement("meta"); m.setAttribute(key, name); return m; }, "content", content);

export function useHead(h: HeadSpec) {
  const { title, description, path, image, jsonLd } = h;
  useEffect(() => {
    document.title = title;
    const url = SITE && path ? abs(SITE, path) : undefined;
    meta("name", "description", description);
    setTag('link[rel="canonical"]', () => { const l = document.createElement("link"); l.rel = "canonical"; return l; }, "href", url);
    meta("property", "og:type", jsonLd ? "product" : "website");
    meta("property", "og:title", title);
    meta("property", "og:description", description);
    meta("property", "og:url", url);
    meta("property", "og:image", image && SITE ? abs(SITE, image) : undefined);
    document.getElementById("ld-json")?.remove();
    if (jsonLd) {
      const s = document.createElement("script");
      s.id = "ld-json";
      s.type = "application/ld+json";
      s.text = JSON.stringify(jsonLd);
      document.head.appendChild(s);
    }
    return () => document.getElementById("ld-json")?.remove();
  }, [title, description, path, image, jsonLd]);
}
