import { useMemo, useState } from "react";
import { add, MAX_SELECTION } from "./cart";
import { foldText } from "./catalogView";
import { formatRD } from "./format";
import { Photo, RopaSource } from "./pages";
import { Link } from "./router";
import { useHead } from "./seo";
import type { Catalog, Product } from "./types";

const sizes = ["XXS", "XS", "S", "M", "L", "XL", "XXL", "2XL", "3XL", "4XL"];
const kinds = ["Shorts", "Tops", "Bras", "Jumpsuits", "Leggings"];
const colors = [
  "azul marino",
  "rojo cereza",
  "rosa suave",
  "café oscuro",
  "negro",
  "rojo",
  "blanco",
  "lila",
  "beige",
  "gris",
  "coffee",
  "azul",
];

// Agrupar solo nombres iguales salvo la talla final. Cada talla conserva su producto.
export function garment(p: Product) {
  const name = p.name.trim();
  const size = name.split(/\s+/).at(-1)?.toUpperCase() ?? "";
  const hasSize = sizes.includes(size);
  const stem = hasSize ? name.slice(0, -size.length).trim() : name;
  const words = " " + foldText(stem).replace(/[^a-z0-9]+/g, " ") + " ";
  const kind =
    kinds.find((k) => [k, k.slice(0, -1)].some((w) => words.includes(" " + w.toLowerCase() + " "))) ?? "Otros";
  const color = colors.find((c) => words.includes(" " + foldText(c) + " ")) ?? "";
  return { p, kind, color, size: hasSize ? size : "", group: hasSize ? JSON.stringify([p.brand, stem]) : p.id };
}
export type Item = ReturnType<typeof garment>;

export function groupGarments(rows: Item[], filters: { kind: string; size: string; color: string }) {
  const groups = new Map<string, Item[]>();
  for (const row of rows) {
    if ((filters.kind !== "Todo" && filters.kind !== row.kind) || (filters.size && row.size !== filters.size) ||
      (filters.color && row.color !== filters.color)) continue;
    const group = groups.get(row.group) ?? [];
    group.push(row);
    groups.set(row.group, group);
  }
  return Array.from(groups, ([key, items]) => ({
    key,
    items: [...items].sort((a, b) => sizes.indexOf(a.size) - sizes.indexOf(b.size)),
  }));
}

function GarmentCard({ items, priority }: { items: Item[]; priority: boolean }) {
  const [id, select] = useState("");
  const [notice, setNotice] = useState("");
  const { p, size } = items.find((x) => x.p.id === id) ?? items[0]!;
  const variant = p.variants[0];
  const multiple = p.variants.length > 1;
  const sold = p.variants.every((v) => v.availability === "agotado");
  const price = variant && Math.min(...p.variants.map((v) => v.price));
  const path = "/p/" + p.slug;
  function choose() {
    if (!variant || multiple || sold) return;
    const result = add("ropa", p, variant.id);
    setNotice(
      result.ok
        ? "Añadido a tu selección"
        : result.reason === "limite"
          ? "Máximo de " + MAX_SELECTION + " productos"
          : "No se pudo añadir",
    );
  }
  return (
    <li className="garment">
      <Link to={path}>
        <Photo product={p} decorative responsive priority={priority} />
        <small>{p.name.match(/\bSQ\d+\b/i)?.[0] ?? p.category}</small>
        <h2>{p.name}</h2>
      </Link>
      <strong>
        {price == null ? "Sin precio" : (multiple ? "Desde " : "") + formatRD(price).replace(/\.00$/, "")}
      </strong>
      {variant?.availability === "pocas" && !multiple && <span>Pocas unidades</span>}
      <div className="garment-actions">
        {size &&
          items.map((x) => (
            <button
              key={x.p.id}
              aria-label={"Talla " + x.size}
              aria-pressed={x.p.id === p.id}
              onClick={() => {
                select(x.p.id);
                setNotice("");
              }}
            >
              {x.size}
            </button>
          ))}
        {multiple && !sold ? (
          <Link className="garment-add" to={path}>
            Ver opciones
          </Link>
        ) : (
          <button className="garment-add" disabled={sold} onClick={choose}>
            {!variant ? "Sin opciones" : sold ? "Agotado" : "Añadir"}
          </button>
        )}
      </div>
      <span role="status">{notice}</span>
    </li>
  );
}

export function RopaPage({ catalog }: { catalog: Catalog }) {
  useHead("Ropa deportiva | MACGEN", "Elige tu prenda por color y talla.");
  const [kind, setKind] = useState("Todo");
  const [size, setSize] = useState("");
  const [color, setColor] = useState("");
  const rows = useMemo(() => catalog.items.filter((p) => p.area === "ropa").map(garment), [catalog]);
  const groups = useMemo(() => groupGarments(rows, { kind, size, color }), [rows, kind, size, color]);
  const reset = () => {
    setKind("Todo");
    setSize("");
    setColor("");
  };
  return (
    <section className="ropa">
      <div className="ropa-heading">
        <div>
          <div className="mg-kicker">
            <Link to="/">Inicio</Link> / Ropa
          </div>
          <h1>
            Ropa <em>deportiva</em>
          </h1>
        </div>
        <p>Filtra por prenda, color o talla. Elige tu talla antes de añadir a tu selección.</p>
      </div>
      <RopaSource catalog={catalog} />
      {rows.length === 0 ? (
        <p role="status">
          Todavía no hay prendas en este catálogo. <Link to="/">Volver a Inicio</Link>
        </p>
      ) : (
        <>
          <div className="ropa-filters" role="group" aria-label="Filtrar ropa">
            {["Todo", ...kinds, "Otros"]
              .filter((k) => k === "Todo" || rows.some((r) => r.kind === k))
              .map((k) => (
                <button key={k} aria-pressed={kind === k} onClick={() => (k === "Todo" ? reset() : setKind(k))}>
                  {k}
                </button>
              ))}
            <select aria-label="Talla" value={size} onChange={(e) => setSize(e.target.value)}>
              <option value="">Talla</option>
              {sizes
                .filter((s) => rows.some((r) => r.size === s))
                .map((s) => (
                  <option key={s}>{s}</option>
                ))}
            </select>
            <select aria-label="Color" value={color} onChange={(e) => setColor(e.target.value)}>
              <option value="">Color</option>
              {colors
                .filter((c) => rows.some((r) => r.color === c))
                .map((c) => (
                  <option key={c} value={c}>
                    {c[0]!.toUpperCase() + c.slice(1)}
                  </option>
                ))}
            </select>
          </div>
          {groups.length ? (
            <ul className="ropa-grid">
              {groups.map(({ key, items }, index) => (
                <GarmentCard key={key} items={items} priority={index < 4} />
              ))}
            </ul>
          ) : (
            <p role="status">
              Sin coincidencias. <button onClick={reset}>Limpiar filtros</button>
            </p>
          )}
        </>
      )}
    </section>
  );
}
