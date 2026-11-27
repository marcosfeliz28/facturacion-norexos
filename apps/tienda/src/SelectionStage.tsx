import type { CSSProperties } from "react";
import { removeProduct, setCarts, selectedLines, useCarts, MAX_SELECTION } from "./cart";
import { Link } from "./router";
import type { Catalog } from "./types";

/** Escenario visual del Inicio; muestra exactamente las selecciones del carrito local. */
export function SelectionStage({ catalog }: { catalog: Catalog }) {
  const carts = useCarts();
  const lines = selectedLines(carts);
  const products = [...new Map(lines.map((line) => [line.productId, line])).values()];
  const quantities = new Map(products.map((product) => [product.productId, lines.filter((line) => line.productId === product.productId).reduce((sum, line) => sum + line.qty, 0)]));
  const photos = new Map(catalog.items.map((product) => [product.id, product.imageUrl]));
  const density = products.length <= 3 ? "few" : products.length <= 10 ? "medium" : "many";

  return (
    <section className="macgen-hero" aria-labelledby="macgen-title">
      <div className="macgen-copy">
        <p className="macgen-eyebrow">MACGEN · CATÁLOGO ORIGINAL</p>
        <h1 id="macgen-title">Potencia tu <span>mejor versión.</span></h1>
        <p>Explora el catálogo y coloca tus productos en la plataforma.</p>
        <a className="macgen-explore" href="#productos">Explorar productos <span aria-hidden="true">→</span></a>
      </div>
      <div className={`selection-scene selection-scene--${density}`}>
        <div className="selection-scene-head">
          <p>SELECCIÓN EN PLATAFORMA <strong aria-live="polite">{products.length} de {MAX_SELECTION}</strong></p>
          <Link to="/carrito" className="selection-checkout">Ir a Caja <span aria-hidden="true">→</span></Link>
        </div>
        <div className="selection-platform" aria-hidden="true" />
        {products.length === 0 ? (
          <p className="selection-empty">Tus productos aparecerán aquí. Puedes elegir hasta {MAX_SELECTION}.</p>
        ) : (
          <ul className="selection-products" aria-label="Productos seleccionados" style={{ "--cols": Math.min(products.length, 10), "--cols-mobile": Math.min(products.length, 5) } as CSSProperties}>
            {products.map((line, index) => (
              <li className="selection-product" key={line.productId}>
                <div className="selection-product-photo">
                  {photos.get(line.productId) ? (
                    <img src={photos.get(line.productId)!} alt="" loading={index < 3 ? "eager" : "lazy"} decoding="async" />
                  ) : <span aria-hidden="true">MACGEN</span>}
                </div>
                <span className="selection-product-name" title={line.name}>{line.name}</span>
                {quantities.get(line.productId)! > 1 && <span className="selection-qty" aria-label={`${quantities.get(line.productId)} unidades`}>×{quantities.get(line.productId)}</span>}
                <button type="button" className="selection-remove" aria-label={`Quitar ${line.name} de la plataforma`} onClick={() => setCarts(removeProduct(carts, line.productId))}>×</button>
              </li>
            ))}
          </ul>
        )}
      </div>
      {products.length > 0 && <details className="selection-list">
        <summary>Ver selección completa ({products.length})</summary>
        <ul>
          {products.map((line) => <li key={line.productId}>
            <span>{line.name} <strong>×{quantities.get(line.productId)}</strong></span>
            <button type="button" onClick={() => setCarts(removeProduct(carts, line.productId))}>Quitar</button>
          </li>)}
        </ul>
        {products.length > 5 && <p className="selection-list-hint">Desliza la lista para ver los {products.length} productos.</p>}
      </details>}
    </section>
  );
}
