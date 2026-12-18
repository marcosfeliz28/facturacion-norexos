import { expect, it } from "vitest";
import { existsSync } from "node:fs";
import { loadCatalog, refreshCatalog, sanitizeCatalog } from "./catalog-live";
import { garment } from "./Ropa";

// Distribución sintética para comprobar el contrato, no representa inventario.
const families = [
  ["Shorts", "Short", "short-sq3003", 15, ["rojo", "negro", "rosa-suave", "cafe-oscuro", "beige"]],
  ["Tops", "Top", "top-sq3003", 10, ["rojo", "negro", "rosa-suave", "cafe-oscuro", "beige"]],
  ["Bras", "Bra", "bra-sq333", 9, ["azul", "azul-marino", "blanco", "lila", "negro"]],
  ["Jumpsuits", "Jumpsuit manga larga corto", "jumpsuit-corto-sq3003", 11, ["negro", "azul", "gris", "coffee", "blanco", "rojo-cereza"]],
  ["Leggings", "Legging", "legging-sq3003", 11, ["cafe-oscuro", "rojo", "beige", "rosa-suave"]],
] as const;
const folder = "/products/fotos/fajas/";
const items = families.flatMap(([, name, prefix, count, colors]) =>
  Array.from({ length: count }, (_, n) => {
    const color = colors[n % colors.length]!;
    const label = ["S", "M", "XS"][Math.floor(n / colors.length)]!;
    const id = "test-" + prefix + "-" + n;
    return {
      id, slug: id, name: name + " " + color.replaceAll("-", " ") + " " + label,
      category: "Ropa deportiva", area: "ropa", brand: "", description: "",
      imageUrl: folder + prefix + "-" + color + ".webp",
      variants: [{ id: id + "-v", price: 10, label, attributes: {}, availability: "disponible" }],
    };
  }),
);
const invalid = ["jumpsuit-sq3003-negro", "pantalon-sq3016-azul", "jumpsuit-largo-sq7448-azul", "bra-sq333-coffee"]
  .map((file, i) => ({ ...items[0]!, id: "out-" + i, slug: "out-" + i, imageUrl: folder + file + ".webp" }));
const apiUrl = "/api/public/catalog";
const updatedAt = "2026-01-01";
const snapshot = { items: [...items, ...invalid], updatedAt, ropaSelection: { apiUrl, ids: items.map(p => p.id) } };
const live = { updatedAt, items: [{ ...items[0]!, area: "maquillaje", id: "other", slug: "other", variants: [{ ...items[0]!.variants[0]!, id: "other-v" }] }] };
const fetchImpl: typeof fetch = async url => Response.json(url === apiUrl ? live : snapshot);

it("conserva 56 fichas y 25 fotos en la carga y el refresco, sin inferir tallas", async () => {
  const first = await loadCatalog({ apiUrl, staticUrl: "/catalog.json", fetchImpl });
  for (const c of [first, await refreshCatalog(first, apiUrl, fetchImpl)]) {
    const rows = c!.items.filter(p => p.area === "ropa");
    expect(rows.map(p => p.id)).toEqual(items.map(p => p.id));
    expect(new Set(rows.map(p => p.imageUrl)).size).toBe(25);
    for (const [kind, , , count] of families)
      expect(rows.filter(p => garment(p).kind === kind)).toHaveLength(count);
    for (const p of rows) {
      expect(garment(p).size).toBe(p.variants[0]!.label);
      expect(existsSync(new URL("../public" + p.imageUrl, import.meta.url))).toBe(true);
    }
  }
});

it("rechaza imágenes fuera del lote y rutas de terceros", () => {
  for (const url of [...invalid.map(p => p.imageUrl), "https://example.invalid" + items[0]!.imageUrl, items[0]!.imageUrl + "?test"]) {
    const c = sanitizeCatalog({ updatedAt, items: [{ ...items[0], imageUrl: url }] });
    expect(c?.items[0]?.imageUrl).toBeNull();
  }
});
