import { groupCount, selectionCount, useCarts, MAX_SELECTION, type Carts } from "./cart";
import { Link, closeSpace } from "./router";
import { useHead } from "./seo";
import { AREAS, AREA_LABEL } from "./types";
import { FEATURES } from "./config";
import { AccountPanel } from "./cuenta";

/** Vista de Mi espacio (#81): solo local, sin sesión. Cuenta, correo y puntos son conceptos «Próximamente». */
export function MySpaceView({ carts, accounts = FEATURES.accounts }: { carts: Carts; accounts?: boolean }) {
  const distinct = selectionCount(carts);
  return (
    <section className="my-space" aria-labelledby="my-space-title">
      <h1 id="my-space-title">Mi espacio</h1>
      <p className="muted">Tu selección y el color de la pantalla se guardan solo en este dispositivo. Puedes comprar como visitante, sin cuenta.</p>
      <p className="price">Productos distintos en tu plataforma: {distinct} / {MAX_SELECTION}</p>
      <h2 id="accesos">Tus accesos</h2>
      <ul className="my-space-list">
        {AREAS.map((a) => {
          const qty = groupCount(carts[a]);
          return <li key={a} className="cart-group">
            <h3>{AREA_LABEL[a]}</h3>
            <p className="muted">{qty === 0 ? "Sin productos" : `${qty} ${qty === 1 ? "unidad" : "unidades"}`}</p>
            <Link to={`/carrito#h-${a}`} className="btn" ariaLabel={`Ver carrito de ${AREA_LABEL[a]}`}>Ver carrito</Link>
            <Link to={`/cotizacion/${a}`} className="btn" ariaLabel={`Pedir cotización de ${AREA_LABEL[a]}`}>Pedir cotización</Link>
          </li>;
        })}
      </ul>
      {accounts ? <AccountPanel /> : <>
        <h2>Cuenta</h2>
        <p className="notice">Estas funciones aún no existen: no hay cuenta, saldo ni sincronización entre dispositivos.</p>
        <div className="my-space-soon">
          <button type="button" disabled>Crear mi cuenta · Próximamente</button>
          <button type="button" disabled>Entrar con correo · Próximamente</button>
          <button type="button" disabled>Mis puntos · Próximamente</button>
        </div>
      </>}
      <p><button type="button" onClick={closeSpace}>Cerrar Mi espacio</button></p>
    </section>
  );
}

export function MySpacePage() {
  useHead("Mi espacio | MACGEN", "Tus carritos por área, guardados en este dispositivo.");
  return <MySpaceView carts={useCarts()} />;
}
