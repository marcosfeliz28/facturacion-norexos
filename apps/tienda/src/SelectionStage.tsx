import type { CSSProperties } from "react";
import { setCarts, setQty, selectedLines, useCarts, MAX_SELECTION } from "./cart";
import { Link } from "./router";
import type { Catalog } from "./types";

/** Escenario visual del Inicio; muestra exactamente las selecciones del carrito local. */
export function SelectionStage({ catalog }: { catalog: Catalog }) {
  const carts = useCarts();
  const lines = selectedLines(carts);
  const photos = new Map(catalog.items.map((product) => [product.id, product.imageUrl]));
  const density = lines.length <= 3 ? "few" : lines.length <= 10 ? "medium" : "many";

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
          <p>SELECCIÓN EN PLATAFORMA <strong aria-live="polite">{lines.length} de {MAX_SELECTION}</strong></p>
          <Link to="/carrito" className="selection-checkout">Ir a Caja <span aria-hidden="true">→</span></Link>
        </div>
        <div className="selection-platform" aria-hidden="true" />
        {lines.length === 0 ? (
          <p className="selection-empty">Tus productos aparecerán aquí. Puedes elegir hasta {MAX_SELECTION}.</p>
        ) : (
          <ul className="selection-products" aria-label="Productos seleccionados" style={{ "--cols": Math.min(lines.length, 10), "--cols-mobile": Math.min(lines.length, 5) } as CSSProperties}>
            {lines.map((line, index) => (
              <li className="selection-product" key={`${line.productId}:${line.variantId}`}>
                <div className="selection-product-photo">
                  {photos.get(line.productId) ? (
                    <img src={photos.get(line.productId)!} alt="" loading={index < 3 ? "eager" : "lazy"} decoding="async" />
                  ) : <span aria-hidden="true">MACGEN</span>}
                </div>
                <span className="selection-product-name" title={line.name}>{line.name}</span>
                <button type="button" className="selection-remove" aria-label={`Quitar ${line.name}, ${line.label}`} onClick={() => {
                  const area = (Object.keys(carts) as (keyof typeof carts)[]).find((key) => carts[key].includes(line));
                  if (area) setCarts(setQty(carts, area, line.variantId, 0));
                }}>×</button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}
