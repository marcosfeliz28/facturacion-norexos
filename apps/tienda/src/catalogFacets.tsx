import type { Product, Variant } from "./types";
import type { CatalogFilters } from "./catalogView";
import "./catalogFacets.css";

const defaults = { marca: "", talla: "", stock: "", min: "", max: "" };
const keys = Object.keys(defaults) as (keyof typeof defaults)[];
export type Filters = CatalogFilters & typeof defaults;
export const shownBrand = (brand: string): string => /nexora/i.test(brand) ? "" : brand.trim();

function size(p: Product, v: Variant) {
  const explicit = Object.entries(v.attributes).find(([key]) => /^(talla|size)$/i.test(key.trim()));
  if (explicit) return explicit[1].trim().toUpperCase();
  if (p.area !== "fajas-tenis") return "";
  return /\b(?:talla|size)\s*[:#-]?\s*(\d+(?:[.,]\d+)?|[2-6]?X{0,4}[SML])\b/i.exec(p.name)?.[1]?.toUpperCase() ?? "";
}

export function options(items: Product[]) {
  const sorted = (values: string[]) => [...new Set(values.filter(Boolean))].sort((a,b) => a.localeCompare(b, "es", { numeric: true }));
  return {
    brands: sorted(items.map(p => shownBrand(p.brand))),
    sizes: sorted(items.flatMap(p => p.variants.map(v => size(p,v)))),
  };
}

export function readFacets(search: string, choices: ReturnType<typeof options>) {
  const params = new URLSearchParams(search);
  const read = (key: string) => params.get(key) ?? "";
  const amount = (key: string) => /^\d+(?:\.\d{1,2})?$/.test(read(key)) && Number.isFinite(Number(read(key))) ? read(key) : "";
  return {
    marca: choices.brands.includes(read("marca")) ? read("marca") : "",
    talla: choices.sizes.includes(read("talla")) ? read("talla") : "",
    stock: ["disponible","pocas","agotado"].includes(read("stock")) ? read("stock") : "",
    min: amount("min"), max: amount("max"),
  };
}

export function withFacets(search: string, f: Filters) {
  const params = new URLSearchParams(search);
  for (const key of keys) if (f[key]) params.set(key, f[key]);
  return params.toString() ? "?" + params.toString() : "";
}

export function refine(items: Product[], f: Filters) {
  return items.filter(p => {
    if (f.marca && shownBrand(p.brand) !== f.marca) return false;
    if (!f.talla && !f.min && !f.max && !f.stock) return true;
    return p.variants.some(v =>
      (!f.talla || size(p,v) === f.talla) &&
      (!f.min || v.price >= Number(f.min)) &&
      (!f.max || v.price <= Number(f.max)) &&
      (!f.stock || (f.stock === "disponible" ? v.availability !== "agotado" : v.availability === f.stock))
    );
  });
}

export function alternatives(p: Product, items: Product[]) {
  if (!p.category.trim()) return [];
  return items.filter(item => item.id !== p.id && item.category === p.category && item.area === p.area &&
    item.variants.some(v => v.availability !== "agotado")).slice(0,4);
}

export function Facets({ filters, choices, update }: {
  filters: Filters; choices: ReturnType<typeof options>; update: (f: Filters) => void;
}) {
  const active = keys.filter(key => filters[key]).length;
  const bind = (key: keyof typeof defaults) => ({
    value: filters[key],
    onChange: (e: { target: { value: string } }) => update({ ...filters, [key]: e.target.value }),
  });
  return <details className="catalog-facets">
    <summary>Más filtros{active ? " (" + active + ")" : ""}</summary>
    <div className="filters facet-grid">
      {!!choices.brands.length && <label>Marca<select {...bind("marca")}>
        <option value="">Todas</option>{choices.brands.map(b => <option key={b}>{b}</option>)}
      </select></label>}
      {!!choices.sizes.length && <label>Talla<select {...bind("talla")}>
        <option value="">Todas</option>{choices.sizes.map(s => <option key={s}>{s}</option>)}
      </select></label>}
      <label>Disponibilidad<select {...bind("stock")}>
        <option value="">Todas las opciones</option>
        <option value="disponible">En existencia</option>
        <option value="pocas">Pocas unidades</option>
        <option value="agotado">Con opción agotada</option>
      </select></label>
      <label>Precio mínimo (RD$)<input type="number" min="0" step="0.01" inputMode="decimal" {...bind("min")} /></label>
      <label>Precio máximo (RD$)<input type="number" min="0" step="0.01" inputMode="decimal" {...bind("max")} /></label>
      <button type="button" className="btn" onClick={() => update({ ...filters, ...defaults })}>Quitar filtros adicionales</button>
    </div>
    {filters.min && filters.max && Number(filters.min) > Number(filters.max) &&
      <p role="alert">El precio mínimo supera el máximo.</p>}
  </details>;
}
