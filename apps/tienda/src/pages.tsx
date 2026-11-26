import { useMemo, useState, type FormEvent } from "react";
import { add, clearGroup, groupCount, groupTotal, setCarts, setQty, useCarts } from "./cart";
import { formatRD } from "./format";
import { submitQuote, validateCustomer, type Channel, type Customer, type FieldErrors } from "./orders";
import { Link } from "./router";
import { productJsonLd, useHead } from "./seo";
import { AREAS, AREA_LABEL, AVAILABILITY_LABEL, type Area, type Catalog, type Product } from "./types";

export const fromPrice = (p: Product): number | null => (p.variants.length ? Math.min(...p.variants.map((v) => v.price)) : null);
const allSoldOut = (p: Product) => p.variants.every((v) => v.availability === "agotado");
const productAvailability = (p: Product) => allSoldOut(p) ? "agotado" : p.variants.some((v) => v.availability === "pocas") ? "pocas" : "disponible";

const areaDescription: Record<Area, string> = {
  maquillaje: "Colores, acabados y básicos para tu rutina.",
  suplementos: "Encuentra tu fórmula, sabor y presentación.",
  "fajas-tenis": "Compara estilos y encuentra tu talla.",
};

export function Photo({ product }: { product: Product }) {
  const [failedUrl, setFailedUrl] = useState<string>();
  // Tamaño fijo (width/height + aspect-ratio en CSS) para no saltar el diseño.
  const url = product.imageUrl;
  return url && failedUrl !== url ? (
    <img className="photo" src={url} alt={product.name} width={320} height={320} loading="lazy" decoding="async"
      onError={() => setFailedUrl(url)} />
  ) : (
    <div className="photo photo-empty" data-area={product.area} role="img" aria-label={`${product.name}, sin foto`}>
      <span className="photo-placeholder" aria-hidden="true"><b>◇</b><small>Sin foto</small></span>
    </div>
  );
}

export function ProductCard({ p }: { p: Product }) {
  const from = fromPrice(p);
  const availability = productAvailability(p);
  return (
    <li className="card" data-area={p.area} data-availability={availability}>
      <Link to={`/p/${p.slug}`}>
        <Photo product={p} />
        <div className="card-copy">
          <p className="muted card-category">{[p.brand, p.category].filter(Boolean).join(" · ")}</p>
          <h3>{p.name}</h3>
          <p className="price">{from === null ? "Sin precio" : `Desde ${formatRD(from)}`}</p>
          <span className={`badge badge-${availability}`}>{AVAILABILITY_LABEL[availability]}</span>
        </div>
      </Link>
    </li>
  );
}

export function HomePage({ catalog }: { catalog: Catalog }) {
  useHead("Tienda | Maquillaje, suplementos, fajas y tenis", "Compra maquillaje, suplementos, fajas y tenis. Pide tu cotización en línea.");
  return (
    <>
      <div className="store-hero">
        <p className="eyebrow">Tienda online</p>
        <h1>Encuentra lo que buscas</h1>
        <p>Explora maquillaje, suplementos, fajas y tenis. Elige tus productos y solicita una cotización por área.</p>
        <a className="hero-link" href="#areas">Explorar categorías <span aria-hidden="true">↓</span></a>
        <div className="hero-art" aria-hidden="true"><span /><span /><span /></div>
      </div>
      <section id="areas" aria-labelledby="areas-title" className="store-section">
        <h2 id="areas-title">Compra por área</h2>
        <div className="areas">
          {AREAS.map((a) => (
            <Link key={a} to={`/${a}`} className="area-tile" data-area={a}>
              <span className="area-name">{AREA_LABEL[a]} <span aria-hidden="true">↗</span></span>
              <span className="area-description">{areaDescription[a]}</span>
            </Link>
          ))}
        </div>
      </section>
      <h2>Explora el catálogo</h2>
      <ul className="grid">{catalog.items.slice(0, 8).map((p) => <ProductCard key={p.id} p={p} />)}</ul>
    </>
  );
}

export function CatalogPage({ catalog, area }: { catalog: Catalog; area: Area }) {
  const [q, setQ] = useState("");
  const [cat, setCat] = useState("");
  useHead(`${AREA_LABEL[area]} | Tienda`, `Catálogo de ${AREA_LABEL[area].toLowerCase()}.`);
  const inArea = useMemo(() => catalog.items.filter((p) => p.area === area), [catalog, area]);
  const cats = useMemo(() => [...new Set(inArea.map((p) => p.category))].sort(), [inArea]);
  const shown = inArea.filter(
    (p) => (!cat || p.category === cat) && (`${p.name} ${p.brand}`.toLowerCase().includes(q.trim().toLowerCase())),
  );
  return (
    <>
      <header className="catalog-intro" data-area={area}>
        <Link to="/">Inicio</Link>
        <h1>{AREA_LABEL[area]}</h1>
        <p>{areaDescription[area]}</p>
      </header>
      <div className="filters">
        <label>Buscar
          <input type="search" placeholder="Nombre o marca" value={q} onChange={(e) => setQ(e.target.value)} />
        </label>
        <label>Categoría
          <select value={cat} onChange={(e) => setCat(e.target.value)}>
            <option value="">Todas</option>
            {cats.map((c) => <option key={c}>{c}</option>)}
          </select>
        </label>
      </div>
      <p className="muted" role="status">{shown.length === 1 ? "1 producto" : `${shown.length} productos`}</p>
      {shown.length === 0 ? <p className="empty-results">No hay productos con ese filtro.</p> : <ul className="grid">{shown.map((p) => <ProductCard key={p.id} p={p} />)}</ul>}
    </>
  );
}

export function ProductPage({ catalog, slug }: { catalog: Catalog; slug: string }) {
  const p = catalog.items.find((x) => x.slug === slug);
  const [variantId, setVariantId] = useState<string>(() => (p?.variants.find((v) => v.availability !== "agotado") ?? p?.variants[0])?.id ?? "");
  const [msg, setMsg] = useState("");
  const ld = useMemo(() => (p ? productJsonLd(p) : undefined), [p]);
  useHead(p ? `${p.name} | ${AREA_LABEL[p.area]}` : "Producto no encontrado", p?.description ?? "", ld);
  if (!p) return <p>Producto no encontrado. <Link to="/">Ir al inicio</Link></p>;
  const variant = p.variants.find((v) => v.id === variantId);
  const soldOut = !variant || variant.availability === "agotado";
  const onAdd = () => {
    const r = add(p.area, p, variantId);
    setMsg(r.ok ? "Añadido al carrito." : r.reason === "agotado" ? "Agotado: no se puede añadir." : "No se pudo añadir.");
  };
  return (
    <article className="product-detail" data-area={p.area}>
      <Photo product={p} />
      <div className="product-copy">
      <Link to={`/${p.area}`}>{AREA_LABEL[p.area]}</Link>
      <h1>{p.name}</h1>
      <p className="muted">{p.brand} · {p.category}</p>
      <p>{p.description}</p>
      <fieldset>
        <legend>Opción</legend>
        {p.variants.map((v) => (
          <label key={v.id} className="variant">
            <input type="radio" name="variant" value={v.id} checked={v.id === variantId} onChange={() => setVariantId(v.id)} />
            {v.label} · {formatRD(v.price)} · <span className={`badge badge-${v.availability}`}>{AVAILABILITY_LABEL[v.availability]}</span>
          </label>
        ))}
      </fieldset>
      {variant && (
        <div className="variant-selection" key={variant.id} aria-live="polite">
          <p className="muted">Opción seleccionada</p>
          <p><strong>{variant.label}</strong> <span className={`badge badge-${variant.availability}`}>{AVAILABILITY_LABEL[variant.availability]}</span></p>
          <p className="price">{formatRD(variant.price)} <span className="muted">ITBIS incluido</span></p>
        </div>
      )}
      <button className="buy" type="button" disabled={soldOut} onClick={onAdd}>
        {soldOut ? "Agotado" : "Añadir al carrito"}
      </button>
      <p role="status">{msg}</p>
      </div>
    </article>
  );
}

export function CartPage() {
  const carts = useCarts();
  const any = AREAS.some((a) => carts[a].length);
  useHead("Carrito | Tienda", "Tus carritos por área.");
  return (
    <>
      <h1>Carrito</h1>
      {!any && (
        <section className="state-panel empty-cart" aria-labelledby="empty-cart-title">
          <span className="state-icon" aria-hidden="true">◇</span>
          <div><h2 id="empty-cart-title">Tu carrito está vacío</h2><p>Explora un área para elegir tu primera opción.</p><Link to="/">Ver el catálogo</Link></div>
        </section>
      )}
      {AREAS.filter((a) => carts[a].length).map((a) => (
        <section key={a} aria-labelledby={`h-${a}`} className="cart-group">
          <h2 id={`h-${a}`}>{AREA_LABEL[a]} ({groupCount(carts[a])})</h2>
          <ul className="order-lines">
            {carts[a].map((l) => (
              <li key={l.variantId}>
                <Link to={`/p/${l.slug}`}>{l.name}</Link> · {l.label} · {formatRD(l.price)} ×
                <input aria-label={`Cantidad de ${l.name} ${l.label}`} type="number" min={0} max={99} value={l.qty}
                  onChange={(e) => setCarts(setQty(carts, a, l.variantId, Number(e.target.value) || 0))} />
              </li>
            ))}
          </ul>
          <p className="price">Total {AREA_LABEL[a]}: {formatRD(groupTotal(carts[a]))} <span className="muted">ITBIS incluido</span></p>
          <Link to={`/cotizacion/${a}`} className="btn">Pedir cotización</Link>
          <button type="button" onClick={() => setCarts(clearGroup(carts, a))}>Vaciar</button>
        </section>
      ))}
    </>
  );
}

export function QuotePage({ group }: { group: Area }) {
  const lines = useCarts()[group];
  const [c, setC] = useState<Customer>({ name: "", phone: "", note: "" });
  const [errors, setErrors] = useState<FieldErrors>({});
  const [done, setDone] = useState("");
  useHead(`Cotización ${AREA_LABEL[group]} | Tienda`, "Resumen de tu cotización.");
  const send = async (e: FormEvent, channel: Channel) => {
    e.preventDefault();
    const er = validateCustomer(c);
    setErrors(er);
    if (Object.keys(er).length || !lines.length) return;
    const r = await submitQuote(group, lines, c, channel);
    setDone(r.orderNumber);
  };
  if (done) return (
    <section className="state-panel confirmation" role="status" aria-labelledby="confirmation-title">
      <span className="state-icon" aria-hidden="true">✓</span>
      <div><p className="eyebrow">Demostración completada</p><h1 id="confirmation-title">Cotización registrada</h1><p>Número {done}. La vendedora te contactará.</p><p className="muted">Esta demostración no envía información.</p><Link to="/">Volver al catálogo</Link></div>
    </section>
  );
  if (!lines.length) return <p>No hay productos en este carrito. <Link to="/carrito">Volver al carrito</Link></p>;
  return (
    <section className="quote-page">
      <h1>Cotización · {AREA_LABEL[group]}</h1>
      <p className="notice" role="note">Cotización / Proforma, no fiscal. Sujeta a disponibilidad. ITBIS incluido.</p>
      <ul className="order-lines">
        {lines.map((l) => <li key={l.variantId}>{l.name} · {l.label} × {l.qty} = {formatRD(l.price * l.qty)}</li>)}
      </ul>
      <p className="price">Total: {formatRD(groupTotal(lines))}</p>
      <form noValidate onSubmit={(e) => e.preventDefault()}>
        <label>Nombre
          <input value={c.name} onChange={(e) => setC({ ...c, name: e.target.value })} aria-invalid={!!errors.name} aria-describedby={errors.name ? "quote-name-error" : undefined} autoComplete="name" required />
        </label>
        {errors.name && <p id="quote-name-error" role="alert" className="error">{errors.name}</p>}
        <label>Teléfono
          <input type="tel" value={c.phone} onChange={(e) => setC({ ...c, phone: e.target.value })} aria-invalid={!!errors.phone} aria-describedby={errors.phone ? "quote-phone-error" : undefined} autoComplete="tel" required />
        </label>
        {errors.phone && <p id="quote-phone-error" role="alert" className="error">{errors.phone}</p>}
        <label>Nota (opcional)
          <textarea value={c.note} maxLength={500} onChange={(e) => setC({ ...c, note: e.target.value })} aria-invalid={!!errors.note} aria-describedby={errors.note ? "quote-note-error" : undefined} />
        </label>
        {errors.note && <p id="quote-note-error" role="alert" className="error">{errors.note}</p>}
        <button type="button" className="buy" onClick={(e) => send(e, "transferencia")}>Pagar por transferencia</button>
        <button type="button" className="buy" onClick={(e) => send(e, "whatsapp")}>Enviar a la vendedora por WhatsApp</button>
      </form>
    </section>
  );
}
