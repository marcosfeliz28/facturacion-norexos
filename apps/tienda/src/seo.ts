import { useEffect } from "react";
import type { Product } from "./types";

export function useHead(title: string, description: string, jsonLd?: object) {
  useEffect(() => {
    document.title = title;
    const robots = document.querySelector<HTMLMetaElement>('meta[name="robots"]');
    const path = window.location.pathname.replace(/\/$/, "") || "/";
    const index = robots?.dataset.public === "1" && !/no encontrad[oa]/i.test(title)
      && /^\/(?:maquillaje|suplementos|fajas-tenis|especiales|contacto|nosotros|privacidad|terminos|envios|devoluciones|p\/[a-z0-9-]+)?$/.test(path);
    if (robots) robots.content = index ? "index,follow" : "noindex,nofollow";
    document.querySelector('link[rel="canonical"]')?.remove();
    if (index) {
      const canonical = document.createElement("link");
      canonical.rel = "canonical";
      canonical.href = "https://macgen.store" + path;
      document.head.appendChild(canonical);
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
    return () => document.getElementById("ld-json")?.remove();
  }, [title, description, jsonLd]);
}

const AV = { disponible: "InStock", pocas: "LimitedAvailability", agotado: "OutOfStock" } as const;

/** Product schema.org solo con campos del contrato. */
export function productJsonLd(p: Product) {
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
  };
}
