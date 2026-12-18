import { useState } from "react";
import { ropaImageSources } from "./responsive-images";
import type { Product } from "./types";

type PhotoState = "loading" | "ready" | "missing";

/** The public catalog has one imageUrl. Never imply a gallery or an existing photo before it loads. */
export function DetailPhoto({ product }: { product: Product }) {
  const url = product.imageUrl?.trim() || null;
  const sources = ropaImageSources(product);
  const [state, setState] = useState<PhotoState>(url ? "loading" : "missing");
  const status: PhotoState = url ? state : "missing";
  const isReady = status === "ready";
  const statusText = status === "ready"
    ? "Imagen del producto cargada"
    : status === "loading" ? "Cargando imagen del producto" : "Imagen del producto no disponible";

  return (
    <section className="detail-photo-stage" aria-label={statusText}>
      <span className="sr-only" role="status" aria-live="polite">{statusText}</span>
      <div className="detail-photo-top">
        <span>MACGEN / FICHA DE PRODUCTO</span>
        <span>{isReady ? "01 / 01" : status === "loading" ? "Cargando imagen" : "Sin imagen"}</span>
      </div>
      <div className="detail-photo-frame">
        {url && status !== "missing" && (
          <img
            className={`detail-photo-image${isReady ? " is-ready" : ""}`}
            src={url}
            srcSet={sources?.srcSet}
            sizes={sources ? "(max-width: 767px) calc(100vw - 32px), 640px" : undefined}
            alt={isReady ? product.name : ""}
            aria-hidden={!isReady}
            width={640}
            height={640}
            loading="eager"
            fetchPriority="high"
            decoding="async"
            onLoad={() => setState("ready")}
            onError={() => setState("missing")}
          />
        )}
        {!isReady && (
          <div className="detail-photo-placeholder" aria-hidden="true">
            <strong>MG</strong>
            <span>{status === "loading" ? "Cargando imagen" : "Imagen no disponible"}</span>
          </div>
        )}
      </div>
      <div className="detail-photo-bottom">
        {isReady ? "Foto del producto" : status === "loading" ? "Vista previa en carga" : "Vista previa sin imagen"}
      </div>
    </section>
  );
}
