import { FEATURES, WHATSAPP_BY_AREA } from "./config";
import { Link } from "./router";
import { useHead } from "./seo";
import { AREAS, AREA_LABEL } from "./types";
import { digitsOf, isPlaceholderNumber } from "./whatsapp";
import "./info-pages.css";

const pages = [
  {
    path: "/contacto", title: "Contacto",
    intro: "Elige el área de tu producto para consultar disponibilidad, entrega o una compra anterior.",
    sections: [
      ["Antes de escribir", "Ten a mano el nombre del producto y la talla, el tono o la presentación. Si ya tienes una cotización, incluye su número para identificarla."],
      ["Antes de visitarnos", "Confirma el horario y la ubicación exacta del local con el equipo del área."],
    ],
  },
  {
    path: "/nosotros", title: "Nosotros",
    intro: "MACGEN reúne maquillaje, suplementos, fajas y tenis en Santo Domingo.",
    sections: [
      ["Una selección por área", "Explora el catálogo, elige la presentación que buscas y añade productos a tu selección. Puedes pasar de un área a otra y revisar cada una en Caja."],
      ["Atención por WhatsApp", "Cada área prepara su propia cotización. Desde Caja puedes revisar las cantidades y consultar los detalles con el equipo correspondiente."],
    ],
  },
  {
    path: "/privacidad", title: "Privacidad",
    intro: "Conoce qué información usas al preparar una cotización y qué compartes al abrir WhatsApp.",
    sections: [
      ["En tu dispositivo", "La tienda usa el almacenamiento del navegador para recordar tu selección y tus preferencias. Si borras los datos del sitio, puedes perder la selección guardada en ese navegador."],
      ["Al cotizar", "La tienda usa tu nombre, teléfono, nota opcional y productos para preparar la cotización. Al abrir el enlace, WhatsApp recibe el texto preparado. Tú decides si envías el mensaje al equipo."],
      ...(FEATURES.accounts ? [["Cuenta", "Si utilizas tu cuenta, tu correo sirve para identificarte y gestionar el acceso."]] : []),
      ...(FEATURES.avisos ? [["Avisos", "Si solicitas un aviso de reposición, se utiliza tu correo para avisarte cuando vuelva el producto."]] : []),
      ["Consultas sobre tus datos", "Contacta al equipo del área para consultar, corregir o solicitar la eliminación de tus datos. Evita compartir contraseñas y datos de tarjetas."],
    ],
  },
  {
    path: "/terminos", title: "Términos de uso",
    intro: "La tienda te permite preparar una cotización por área y revisarla antes de enviarla por WhatsApp.",
    sections: [
      ["Precios y disponibilidad", "Los precios se expresan en pesos dominicanos (RD$) e incluyen ITBIS. Revisa el precio de la variante que elegiste. La cotización está sujeta a disponibilidad."],
      ["Al pasar por Caja", "Verifica los productos y las cantidades. La cotización es una proforma sin valor fiscal. Enviarla por WhatsApp no genera un cobro ni confirma una compra."],
      ["Antes del pago", "Confirma con el equipo el importe total, la modalidad de entrega y la forma de pago."],
    ],
  },
  {
    path: "/envios", title: "Envíos",
    intro: "Consulta la cobertura y el costo de entrega antes de confirmar tu compra.",
    sections: [
      ["Indica tu zona", "Para consultar la cobertura, empieza por el municipio y el sector. Comparte la dirección completa solo cuando sea necesaria para coordinar la entrega."],
      ["Confirma los detalles", "Pregunta por las modalidades disponibles, el plazo estimado y el total con envío. Si tienes productos de varias áreas, consulta si pueden entregarse juntos."],
    ],
  },
  {
    path: "/devoluciones", title: "Devoluciones",
    intro: "Si recibiste un artículo distinto, incompleto o dañado, comunícate con el área donde lo compraste.",
    sections: [
      ["Identifica tu compra", "Indica el producto, la fecha de compra y qué ocurrió. Si tienes un comprobante o una foto del artículo, tenlos a mano y oculta los datos de pago."],
      ["Consulta los próximos pasos", "Antes de enviar el artículo, solicita las instrucciones, los plazos y las opciones de cambio o reembolso que correspondan a tu caso."],
    ],
  },
];

function findPage(path: string) {
  const clean = path.replace(/\/$/, "");
  return pages.find(page => page.path === (clean === "/pages/contacto" ? "/contacto" : clean));
}

export const isInfoPath = (path: string) => Boolean(findPage(path));

export function contactNumber(value: string): string | null {
  if (!/^\+?[\d ().-]+$/.test(value.trim()) || isPlaceholderNumber(value)) return null;
  const local = digitsOf(value).replace(/^1/, "");
  return /^(809|829|849)(?!555|[2-9]11)[2-9]\d{6}$/.test(local) ? "1" + local : null;
}

function ContactPanel() {
  const areas = AREAS.map(area => ({ area, phone: FEATURES.whatsapp && contactNumber(WHATSAPP_BY_AREA[area]) }));
  return <aside className="mg-info-panel" aria-label="Atención por área">
    <h2>MACGEN</h2>
    <address>Plaza Lope de Vega<br />Santo Domingo, República Dominicana</address>
    {areas.some(item => item.phone) ? <>
      <p>Consultar por WhatsApp</p>
      {areas.map(({ area, phone }) => phone && <a key={area} href={"https://wa.me/" + phone}
        target="_blank" rel="noopener noreferrer" aria-label={AREA_LABEL[area] + " por WhatsApp, abre otra pestaña"}>
        {AREA_LABEL[area]} <span aria-hidden="true">↗</span>
      </a>)}
    </> : <p>Los enlaces de WhatsApp no están disponibles en este momento.</p>}
  </aside>;
}

export function InfoPage({ path }: { path: string }) {
  const page = findPage(path);
  useHead((page?.title ?? "Información") + " | MACGEN", page?.intro ?? "");
  if (!page) return null;
  return <div className="mg-info">
    <article>
      <Link to="/">← Volver a la tienda</Link>
      <h1>{page.title}</h1>
      <p>{page.intro}</p>
      {page.sections.map(([heading, text]) => <section key={heading}><h2>{heading}</h2><p>{text}</p></section>)}
    </article>
    <ContactPanel />
  </div>;
}

export function InfoFooter() {
  return <nav className="mg-info-links" aria-label="Información de la tienda">
    {pages.map(page => <Link key={page.path} to={page.path}>{page.title}</Link>)}
  </nav>;
}
