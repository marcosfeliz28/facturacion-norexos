import { useEffect, useRef, useState, type CSSProperties, type MouseEvent } from "react";
import { removeProduct, setCarts, selectedLines, useCarts, MAX_SELECTION } from "./cart";
import { Link } from "./router";
import type { Catalog } from "./types";

function SelectionPhoto({ url, eager }: { url: string | null | undefined; eager: boolean }) {
  const [failedUrl, setFailedUrl] = useState<string>();
  return <div className="selection-product-photo">
    {url && url !== failedUrl
      ? <img key={url} src={url} alt="" loading={eager ? "eager" : "lazy"} decoding="async" onError={() => setFailedUrl(url)} />
      : <span>Sin foto</span>}
  </div>;
}

/** Escenario visual del Inicio; muestra exactamente las selecciones del carrito local. */
export function SelectionStage({ catalog, caja = false }: { catalog: Catalog; caja?: boolean }) {
  const explore = useRef<HTMLAnchorElement>(null);
  const carts = useCarts();
  const lines = selectedLines(carts);
  const products = [...new Map(lines.map((line) => [line.productId, line])).values()];
  const quantities = new Map(products.map((product) => [product.productId, lines.filter((line) => line.productId === product.productId).reduce((sum, line) => sum + line.qty, 0)]));
  const photos = new Map(catalog.items.map((product) => [product.id, product.imageUrl]));
  const density = products.length === 0 ? "empty" : products.length <= 3 ? "few" : products.length <= 10 ? "medium" : "many";
  // El foco se mueve después de pintar: al bajar de 11 a 10 la lista se cierra y su botón deja de verse.
  const section = useRef<HTMLElement>(null);
  const pendingFocus = useRef<string | null>(null);
  useEffect(() => {
    const id = pendingFocus.current;
    if (id === null) return;
    pendingFocus.current = null;
    const target = [...(section.current?.querySelectorAll<HTMLButtonElement>(`[data-product="${CSS.escape(id)}"] button`) ?? [])].find((button) => button.getClientRects().length > 0);
    (target ?? (caja ? document.querySelector<HTMLElement>(".cart-empty-explore") : explore.current))?.focus();
  });
  function removeFromSelection(event: MouseEvent<HTMLButtonElement>, productId: string) {
    const item = event.currentTarget.closest("li");
    const neighbor = (item?.nextElementSibling ?? item?.previousElementSibling) as HTMLElement | null;
    pendingFocus.current = neighbor?.dataset.product ?? "";
    setCarts(removeProduct(carts, productId));
  }

  return (
    <section ref={section} id="plataforma" tabIndex={-1} className={caja ? "macgen-hero caja-stage" : "macgen-hero"} aria-labelledby="mg-selection-title">
      <div className="macgen-copy">
        <p className="macgen-eyebrow">MACGEN · TU SELECCIÓN</p>
        <h2 id="mg-selection-title">Tu <span>selección.</span></h2>
        <p>{caja ? "Revisa tus productos, ajusta las cantidades o sigue eligiendo." : "Lo que vas eligiendo queda aquí, por área, hasta que pidas tu cotización."}</p>
        <a ref={explore} className="macgen-explore" href={caja ? "#seguir" : "#productos"}>Seguir explorando <span aria-hidden="true">→</span></a>
      </div>
      <div className={`selection-scene selection-scene--${density}`}>
        <div className="selection-scene-head">
          <p>SELECCIÓN EN PLATAFORMA <strong aria-live="polite">{products.length} de {MAX_SELECTION}</strong></p>
          {products.length === 0
            ? <button type="button" className="selection-checkout selection-checkout--disabled" disabled>Ir a Caja <span aria-hidden="true">→</span></button>
            : caja ? <a className="selection-checkout" href="#detalle">Ver selección completa ↓</a> : <Link to="/carrito" className="selection-checkout">Ir a Caja <span aria-hidden="true">→</span></Link>}
        </div>
        <div className="selection-platform" aria-hidden="true" />
        {products.length === 0 ? (
          <div className="selection-empty">
            <div className="selection-empty-medallion" aria-hidden="true"><strong>0</strong><span>seleccionados</span></div>
            <p>Tus productos aparecerán aquí</p>
            <span className="sr-only">Aún no has añadido productos. Puedes elegir hasta {MAX_SELECTION} productos distintos.</span>
          </div>
        ) : (
          <ul className="selection-products" aria-label="Productos seleccionados" style={{ "--cols": Math.min(products.length, 10), "--cols-mobile": Math.min(products.length, 5) } as CSSProperties}>
            {products.map((line, index) => (
              <li className="selection-product" key={line.productId} data-product={line.productId}>
                {caja && <span className="stage-index">{String(index + 1).padStart(2, "0")}</span>}
                <SelectionPhoto url={photos.get(line.productId)} eager={index < 3} />
                <span className="selection-product-name" title={line.name}>{line.name}</span>
                {quantities.get(line.productId)! > 1 && <span className="selection-qty" aria-label={`${quantities.get(line.productId)} unidades`}>×{quantities.get(line.productId)}</span>}
                <button type="button" className="selection-remove" aria-label={`Quitar todas las opciones de ${line.name} de la plataforma`} onClick={(event) => removeFromSelection(event, line.productId)}>×</button>
              </li>
            ))}
          </ul>
        )}
      </div>
      {!caja && products.length > 0 && <details className="selection-list" open={products.length > 10}>
        <summary>Ver selección completa ({products.length})</summary>
        <ul>
          {products.map((line) => <li key={line.productId} data-product={line.productId}>
            <span>{line.name} <strong>×{quantities.get(line.productId)}</strong></span>
            <button type="button" aria-label={`Quitar todas las opciones de ${line.name} de la lista`} onClick={(event) => removeFromSelection(event, line.productId)}>Quitar</button>
          </li>)}
        </ul>
        {products.length > 5 && <p className="selection-list-hint">Desliza la lista para ver los {products.length} productos.</p>}
      </details>}
    </section>
  );
}
