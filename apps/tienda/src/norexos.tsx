import { useEffect, useRef } from "react";
import { useHead } from "./seo";

/*
 * Página de venta y descarga de Norexos (software), ruta /norexos.
 * Todo texto sale de un documento del repo (docs/venta/HOJA_DE_PRECIOS.md,
 * docs/venta/LANDING_TEXTOS.md, docs/venta/PILOTO_PRIMER_CLIENTE.md,
 * docs/coordinacion/PRUEBA_INSTALADOR_82F4DCB1.md). Lo que no tiene
 * documento va marcado «POR CONFIRMAR». El diseño es el de la tienda
 * (tokens y clases existentes): lo decide Dot.
 */

const env = import.meta.env as Record<string, string | undefined>;

/** Contacto de ventas. Sin valor real, los botones quedan deshabilitados («POR CONFIRMAR»). */
export const NOREXOS_CONTACT = {
  whatsapp: env.VITE_NOREXOS_WHATSAPP ?? "",
  correo: env.VITE_NOREXOS_CORREO ?? "",
};

/** Hoy el instalador no se puede ofrecer; activarlo es decisión de Marcos. */
export const DOWNLOAD_ENABLED = false;

export const PILOT_MESSAGE = "Hola, quiero solicitar el piloto de 60 días de Norexos. Mi negocio se llama: ";

const digits = (phone: string) => phone.replace(/\D/g, "");
const validWhatsapp = (phone: string) => digits(phone).length >= 8 && !/^1?000/.test(digits(phone));
const validEmail = (email: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim());

export function pilotRequestLinks(contact: { whatsapp: string; correo: string }): { whatsapp: string | null; correo: string | null } {
  return {
    whatsapp: validWhatsapp(contact.whatsapp) ? `https://wa.me/${digits(contact.whatsapp)}?text=${encodeURIComponent(PILOT_MESSAGE)}` : null,
    correo: validEmail(contact.correo)
      ? `mailto:${contact.correo.trim()}?subject=${encodeURIComponent("Solicitud de piloto de Norexos")}&body=${encodeURIComponent(PILOT_MESSAGE)}`
      : null,
  };
}

/** Mueve el foco al título de la página al navegar (lectores de pantalla y teclado). */
export function focusHeading(el: { focus: (o?: { preventScroll?: boolean }) => void } | null) {
  el?.focus({ preventScroll: true });
}

function PilotButtons({ idSuffix }: { idSuffix: string }) {
  const links = pilotRequestLinks(NOREXOS_CONTACT);
  const noteId = `piloto-aviso-${idSuffix}`;
  const missing = !links.whatsapp || !links.correo;
  return (
    <div className="venta-actions">
      {links.whatsapp
        ? <a className="btn buy" href={links.whatsapp} target="_blank" rel="noopener noreferrer">Solicitar piloto por WhatsApp</a>
        : <button type="button" disabled aria-describedby={noteId}>Solicitar piloto por WhatsApp</button>}
      {links.correo
        ? <a className="btn" href={links.correo}>Solicitar piloto por correo</a>
        : <button type="button" disabled aria-describedby={noteId}>Solicitar piloto por correo</button>}
      {missing && <p id={noteId} className="muted venta-note">Contacto de ventas: POR CONFIRMAR (WhatsApp y correo pendientes). Mientras tanto no hay registro abierto: el piloto es por invitación.</p>}
    </div>
  );
}

function DownloadButton() {
  return (
    <div className="venta-actions">
      <button type="button" disabled={!DOWNLOAD_ENABLED} aria-describedby="descarga-aviso">Descargar instalador</button>
      <p id="descarga-aviso" className="notice venta-note" role="status">
        <strong>Disponible pronto.</strong> Estamos terminando las pruebas y la firma del instalador para Windows. Hasta entonces no se puede descargar.
      </p>
    </div>
  );
}

export function NorexosPage() {
  useHead(
    "Norexos: venta y descarga",
    "Norexos: punto de venta, caja ciega, inventario y créditos. Nube desde US$69 al mes o instalado por US$149 (ITBIS incluido). Piloto de 60 días sin costo.",
  );
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => { focusHeading(heading.current); }, []);

  return (
    <article className="venta">
      <header className="venta-hero">
        <p className="muted venta-kicker">Norexos · software para tu negocio</p>
        <h1 ref={heading} tabIndex={-1} id="venta-titulo">Norexos: tu negocio, en movimiento</h1>
        <p>Punto de venta, cierre de caja ciego, inventario y créditos pensados para la tienda dominicana. Se ofrece en la nube con mensualidad o instalado en tu laptop con pago único.</p>
        <PilotButtons idSuffix="hero" />
      </header>

      <section aria-labelledby="que-es">
        <h2 id="que-es">Qué es Norexos</h2>
        <p>Norexos reúne la caja, el inventario, los clientes y los comprobantes en un solo lugar, para que vendas más y cuadres sin dolor de cabeza.</p>
        <ul className="venta-list">
          <li><strong>Cobra como lo hace tu negocio.</strong> Efectivo, tarjeta, transferencia o crédito, y puedes combinar formas de pago en una misma venta.</li>
          <li><strong>Caja ciega y tranquila.</strong> El sistema nunca completa un monto por ti: cuadras lo que de verdad entró y salió, con justificación cuando hay diferencia.</li>
          <li><strong>Inventario que no te miente.</strong> Cada venta descuenta existencias, con alertas de stock bajo y de vencimiento.</li>
          <li><strong>Créditos bajo control.</strong> Deja pendiente lo que el cliente debe y cobra los abonos cuando lleguen.</li>
        </ul>
        <p className="notice"><strong>Importante:</strong> Norexos no emite NCF ni e-CF. Los recibos son documento no fiscal; tus comprobantes fiscales los sigues emitiendo por tu medio actual.</p>
      </section>

      <section aria-labelledby="precios">
        <h2 id="precios">Dos formas de comprar</h2>
        <p className="muted">Precios de introducción en US$, ITBIS incluido. Pueden cambiar para clientes nuevos.</p>
        <div className="venta-plans">
          <section className="card venta-plan" aria-labelledby="plan-medio">
            <h3 id="plan-medio">Nube Medio</h3>
            <p className="price venta-price">US$69 <span className="muted">al mes</span></p>
            <ul className="venta-list">
              <li>1 sucursal y 5 cajas.</li>
              <li>Hosting dedicado.</li>
            </ul>
          </section>
          <section className="card venta-plan" aria-labelledby="plan-completo">
            <h3 id="plan-completo">Nube Completo</h3>
            <p className="price venta-price">US$119 <span className="muted">al mes</span></p>
            <ul className="venta-list">
              <li>3 sucursales y 10 cajas.</li>
              <li>Hosting dedicado.</li>
            </ul>
          </section>
          <section className="card venta-plan" aria-labelledby="plan-instalado">
            <h3 id="plan-instalado">Instalado</h3>
            <p className="price venta-price">US$149 <span className="muted">pago único</span></p>
            <ul className="venta-list">
              <li>1 sucursal y hasta 3 cajas, en tu laptop.</li>
              <li>Incluye el instalador, el primer año de actualizaciones y soporte por WhatsApp o correo. Sin mensualidad.</li>
              <li>Renovación opcional desde el segundo año: US$39 al año (actualizaciones y soporte).</li>
              <li>Instalación y carga de inventario (opcional): US$75, una persona, medio día.</li>
            </ul>
          </section>
        </div>
        <ul className="venta-list muted">
          <li>No hay plan de nube más barato que Medio por ahora.</li>
          <li>Soporte solo en español.</li>
          <li>En el instalado, el respaldo en la misma laptop no te protege si se daña o se pierde; la copia en USB es responsabilidad del cliente.</li>
        </ul>
      </section>

      <section aria-labelledby="piloto">
        <h2 id="piloto">Piloto de 60 días sin costo</h2>
        <p>Para los primeros clientes, a cambio de comentarios y permiso para citarlos. Después del piloto aplican los precios de arriba.</p>
        <p>El registro público está cerrado a propósito: el piloto se entra por invitación. Pídelo por WhatsApp o por correo y te contactamos.</p>
        <PilotButtons idSuffix="piloto" />
      </section>

      <section aria-labelledby="descarga">
        <h2 id="descarga">Descargar el instalador</h2>
        <p>El instalado incluye una prueba de 7 días. Cuándo y cómo se activa la prueba: POR CONFIRMAR.</p>
        <DownloadButton />
      </section>

      <section aria-labelledby="faq">
        <h2 id="faq">Preguntas frecuentes</h2>
        <dl className="venta-faq">
          <dt>¿Emite comprobantes NCF?</dt>
          <dd>No. Norexos no emite NCF ni e-CF; sus recibos son documento no fiscal.</dd>
          <dt>¿Cuánto cuesta?</dt>
          <dd>Nube Medio US$69 al mes, nube Completo US$119 al mes, o instalado US$149 por una sola vez (1 sucursal y hasta 3 cajas), con renovación opcional de US$39 al año. ITBIS incluido.</dd>
          <dt>¿Cómo pido el piloto?</dt>
          <dd>Por WhatsApp o por correo con los botones «Solicitar piloto». No hay registro abierto: te invitamos nosotros.</dd>
          <dt>¿Qué incluye el piloto?</dt>
          <dd>60 días sin costo para los primeros clientes, a cambio de comentarios y permiso para citarlos. Lleva un acuerdo corto por escrito; su texto final está POR CONFIRMAR (revisión del abogado).</dd>
          <dt>¿Puedo descargar el instalador ya?</dt>
          <dd>Todavía no. El botón está deshabilitado hasta que el instalador esté firmado y probado. Disponible pronto.</dd>
          <dt>¿Tiene prueba el instalado?</dt>
          <dd>Sí, de 7 días. El detalle de cómo se activa está POR CONFIRMAR.</dd>
          <dt>¿Con qué versiones de Windows funciona el instalado?</dt>
          <dd>POR CONFIRMAR: falta la prueba en Windows 10 y 11 limpios.</dd>
          <dt>¿Funciona sin internet?</dt>
          <dd>POR CONFIRMAR: no lo prometemos hasta probarlo de punta a punta.</dd>
          <dt>¿Incluye inteligencia artificial?</dt>
          <dd>No está incluida. Es opcional, se cobra aparte y hoy está apagada; su precio está POR CONFIRMAR.</dd>
          <dt>¿En qué idioma es el soporte?</dt>
          <dd>Solo en español, por WhatsApp o correo.</dd>
          <dt>¿Qué pasa con mis datos si me doy de baja?</dt>
          <dd>Los datos del negocio son del negocio y puedes pedir una copia completa. Los términos y la política de privacidad están POR CONFIRMAR (revisión del abogado).</dd>
        </dl>
      </section>

      <p className="foot venta-foot">Precios en US$, ITBIS incluido. Norexos no emite NCF ni e-CF. Soporte solo en español.</p>
    </article>
  );
}
