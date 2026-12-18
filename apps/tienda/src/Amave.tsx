import { useState } from "react";
import { Link } from "./router";
import type { Product } from "./types";
import "./amave.css";

const folder = "/products/fotos/amave/amave-";
export const front = folder + "mascara-frente.webp";
export const isMascara = (p: Product) => p.area === "maquillaje" &&
  p.id === "0120cd9e-b18f-44ae-86e0-d53623b62795" && p.slug === "amave-mascara-b62795";

// Se muestran a 240 px como mucho: la copia de 600 px basta en casi todas las pantallas (19 KB en vez de 150 KB).
const LINE_SIZES = "(min-width: 640px) 240px, 50vw";
const lineSet = (name: string) => `${folder}linea-${name}-600.webp 600w, ${folder}linea-${name}.webp 1800w`;

export function AmaveLine({ product }: { product: Product }) {
  return <section className="amave-line" aria-label="Línea AMAVÉ">
    <img src={folder + "linea-portada.webp"} srcSet={lineSet("portada")} sizes={LINE_SIZES} alt="Colección AMAVÉ" width="1800" height="1800" decoding="async" />
    <div><h2>AMAVÉ</h2>
      <Link to={"/p/" + product.slug}>Ver máscara <span aria-hidden="true">→</span></Link>
    </div>
    <img src={folder + "linea-secundaria.webp"} srcSet={lineSet("secundaria")} sizes={LINE_SIZES} alt="Otra vista de la línea AMAVÉ" width="1800" height="1800" decoding="async" />
  </section>;
}

export function MascaraGallery({ product }: { product: Product }) {
  const photos = [{url:front, label:"Frente"}, {url:folder+"mascara-cepillo.webp",label:"Cepillo"}];
  if (product.imageUrl && !photos.some(photo=>photo.url===product.imageUrl))
    photos.push({url:product.imageUrl, label:"Otra vista"});
  const [index, choose] = useState(0);
  const active = photos[index] ?? photos[0]!;
  return <section className="detail-photo-stage amave-gallery" aria-label="Fotos de Amave Mascara">
    <div className="detail-photo-top"><span>AMAVÉ</span><span aria-live="polite">{active.label} · {photos.indexOf(active)+1} / {photos.length}</span></div>
    <img className="amave-main" src={active.url} alt={product.name + " · " + active.label} width="960" height="1200" />
    <div className="amave-tabs">{photos.map((photo,i)=>
      <button key={photo.url} type="button" aria-pressed={photo===active} onClick={()=>choose(i)}>{photo.label}</button>
    )}</div>
  </section>;
}
