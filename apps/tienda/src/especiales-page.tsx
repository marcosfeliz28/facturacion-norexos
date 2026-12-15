import "./especiales.css";
import { useEffect, useState } from "react";
import { ESPECIALES_URL, sanitizeEspeciales, especialesVisibles, type Especial } from "./especiales";
import { ProductCard } from "./pages";
import { Link } from "./router";
import { useHead } from "./seo";
import type { Catalog } from "./types";

const dayLabel = (iso: string) => iso.split("-").reverse().join("/");

function EspecialFoto({ src, alt }: { src: string; alt: string }) {
  const [failed, setFailed] = useState(false);
  if (failed) return null; // sin foto, la tarjeta sigue con título y productos
  return <img className="especial-foto" src={src} alt={alt} width={1200} height={675} loading="lazy" decoding="async" onError={() => setFailed(true)} />;
}

/**
 * Los precios y la disponibilidad salen del `catalog` recibido (por slug), nunca del JSON de especiales.
 * `especiales === null` significa «aún cargando». `now` se inyecta para las pruebas.
 */
export function EspecialesPage({ catalog, especiales, now = new Date() }: { catalog: Catalog; especiales: readonly Especial[] | null; now?: Date }) {
  useHead("Especiales | MACGEN", "Especiales de MACGEN: productos seleccionados con los precios del catálogo.");
  const visibles = especiales ? especialesVisibles(especiales, catalog, now) : [];
  return <div className="mg-specials">
    <h1>Especiales</h1>
    {especiales === null
      ? <p role="status" aria-live="polite" className="muted">Cargando especiales…</p>
      : visibles.length === 0
        ? <section className="especiales-vacio" aria-label="Sin especiales por ahora">
          <p>No hay especiales vigentes.</p>
          <p className="muted">Mientras tanto puedes explorar el catálogo completo. <Link to="/">Ir al inicio</Link></p>
        </section>
        : <div className="especiales">
          {visibles.map(({ especial, productos }) => <section key={especial.id} className="especial" aria-labelledby={`especial-${especial.id}`}>
            <EspecialFoto src={especial.foto} alt={especial.titulo} />
            <h2 id={`especial-${especial.id}`}>{especial.titulo}</h2>
            {especial.nota && <p className="especial-nota">{especial.nota}</p>}
            {especial.hasta && <p className="muted">Hasta el {dayLabel(especial.hasta)}</p>}
            <ul className="grid">{productos.map((p) => <ProductCard key={p.id} p={p} />)}</ul>
          </section>)}
        </div>}
  </div>;
}

export function SpecialsPage({ catalog }: { catalog: Catalog }) {
  const [list, setList] = useState<Especial[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, retry] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    let active = true;
    const timer = setTimeout(() => controller.abort(), 8000);
    fetch(ESPECIALES_URL, { credentials: "omit", signal: controller.signal, cache: "no-cache" })
      .then(async response => {
        if (!response.ok) throw new Error("No disponible");
        const raw = await response.json();
        if (!Array.isArray(raw?.especiales)) throw new Error("Formato incorrecto");
        if (active) setList(sanitizeEspeciales(raw));
      })
      .catch(() => { if (active) setFailed(true); })
      .finally(() => clearTimeout(timer));
    return () => { active = false; clearTimeout(timer); controller.abort(); };
  }, [attempt]);
  if (failed) return <div className="mg-specials"><h1>Especiales</h1>
    <section className="especiales-vacio"><p role="alert">No pudimos cargar los especiales.</p>
      <button type="button" onClick={() => { setFailed(false); retry(n => n + 1); }}>Reintentar</button>
    </section></div>;
  return <EspecialesPage catalog={catalog} especiales={list} />;
}
