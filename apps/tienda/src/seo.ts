import { useEffect } from "react";
import type { Product } from "./types";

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
