import { useEffect } from "react";
import type { Product } from "./types";

const DEFAULT_SITE = "https://macgen.store";
/** Dominio público: VITE_SITE_URL o macgen.store, sin barra final. */
export function siteBase(raw: string | undefined = import.meta.env?.VITE_SITE_URL): string {
  const v = (raw ?? "").trim().replace(/\/+$/, "");
  return /^https?:\/\//.test(v) ? v : DEFAULT_SITE;
}
export const canonicalUrl = (path: string, base = siteBase()) => `${base}/${path.replace(/^\/+/, "")}`;

/** Descripción de la ficha desde nombre, marca y categoría: nunca precios ni stock. */
export function productMetaDescription(p: Pick<Product, "name" | "brand" | "category">): string {
  const brand = p.brand && !/nexora/i.test(p.brand) ? ` de ${p.brand}` : "";
  return `${p.name}${brand}. ${p.category} en MACGEN.`.slice(0, 160);
}

export function useHead(title: string, description: string, jsonLd?: object, canonicalPath?: string) {
  useEffect(() => {
    document.title = title;
    document.querySelector('link[rel="canonical"]')?.remove();
    if (canonicalPath) {
      const l = document.createElement("link");
      l.rel = "canonical";
      l.href = canonicalUrl(canonicalPath);
      document.head.appendChild(l);
    }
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
    return () => {
      document.getElementById("ld-json")?.remove();
      document.querySelector('link[rel="canonical"]')?.remove();
    };
  }, [title, description, jsonLd, canonicalPath]);
}

const AV = { disponible: "InStock", pocas: "LimitedAvailability", agotado: "OutOfStock" } as const;

/** Product schema.org solo con campos del contrato. */
export function productJsonLd(p: Product) {
  const prices = p.variants.map((v) => v.price);
  return {
    "@context": "https://schema.org",
    "@type": "Product",
    name: p.name,
    description: p.description,
    // La marca interna «Nexora» no se publica (igual que en la vista).
    ...(p.brand && !/nexora/i.test(p.brand) ? { brand: { "@type": "Brand", name: p.brand } } : {}),
    category: p.category,
    ...(p.imageUrl ? { image: p.imageUrl } : {}),
    offers: p.variants.map((v) => ({
      "@type": "Offer",
      name: v.label,
      price: v.price.toFixed(2),
      priceCurrency: "DOP",
      availability: `https://schema.org/${AV[v.availability]}`,
    })),
    ...(prices.length ? { sku: p.variants[0]!.id } : {}),
  };
}
