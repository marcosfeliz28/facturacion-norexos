import { existsSync, readFileSync } from "node:fs";
import { renderToStaticMarkup as html } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { DetailPhoto } from "./DetailPhoto";
import { groupGarments, garment, RopaPage } from "./Ropa";
import { HomePage, Photo, SelectionTrayPhoto } from "./pages";
import ropaPhotos from "./ropa-fotos.json";
import type { Catalog, Product } from "./types";

const makeRopa = (id: string, name: string, imageUrl = `/products/fotos/fajas/${id}.webp`): Product => ({
  id, slug: id, name, brand: "MACGEN", description: "", area: "ropa", category: "Ropa deportiva", imageUrl,
  variants: [{ id: `v-${id}`, label: "Única", attributes: {}, price: 100, availability: "disponible" }],
});

describe("APP-09: cálculos de Ropa", () => {
  it("ordena una copia sin mutar las filas de entrada", () => {
    const rows = [garment(makeRopa("m", "Top SQ3003 Negro M")), garment(makeRopa("s", "Top SQ3003 Negro S"))];
    const before = rows.map((row) => row.p.id);
    const grouped = groupGarments(rows, { kind: "Todo", size: "", color: "" });
    expect(grouped).toHaveLength(1);
    expect(grouped[0]!.items.map((row) => row.size)).toEqual(["S", "M"]);
    expect(rows.map((row) => row.p.id)).toEqual(before);
  });

  it("aplica los tres filtros sin alterar el catálogo", () => {
    const rows = [
      garment(makeRopa("top-s", "Top SQ3003 Negro S")),
      garment(makeRopa("short-m", "Short SQ3003 Rojo M")),
    ];
    expect(groupGarments(rows, { kind: "Tops", size: "S", color: "negro" })[0]!.items[0]!.p.id).toBe("top-s");
    expect(groupGarments(rows, { kind: "Tops", size: "M", color: "" })).toEqual([]);
  });
});

describe("APP-09: prioridad y dimensiones de imágenes", () => {
  const approved = "/products/fotos/fajas/top-sq3003-negro.webp";
  const product = makeRopa("top-sq3003-negro", "Top SQ3003 Negro S", approved);

  it("usa derivados responsivos y solo prioriza las primeras cuatro tarjetas", () => {
    const catalog: Catalog = { updatedAt: "2026-11-19", items: Array.from({ length: 5 }, (_, i) => makeRopa(`ropa-${i}`, `Top Modelo ${i} Negro` , approved)) };
    const markup = html(<RopaPage catalog={catalog} />);
    expect(markup.match(/<img[^>]*fetchPriority="high"/g)).toHaveLength(4);
    expect(markup.match(/loading="eager"/g)).toHaveLength(4);
    expect(markup.match(/loading="lazy"/g)).toHaveLength(1);
    expect(markup).toContain("top-sq3003-negro-400.webp 400w");
    expect(markup).toContain("top-sq3003-negro-640.webp 640w");
  });

  it("mantiene lazy fuera del primer grupo y no inventa derivados para otras áreas", () => {
    expect(html(<Photo product={product} responsive />)).toContain('loading="lazy"');
    const other = { ...product, area: "maquillaje" as const };
    expect(html(<Photo product={other} responsive />)).not.toContain("srcSet");
  });

  it("prioriza la imagen principal de ficha y dimensiona la bandeja", () => {
    const detail = html(<DetailPhoto product={product} />);
    expect(detail).toContain('fetchPriority="high"');
    expect(detail).toContain("top-sq3003-negro-400.webp 400w");
    expect(detail).toContain("top-sq3003-negro-640.webp 640w");
    const tray = html(<SelectionTrayPhoto src={approved} />);
    expect(tray).toContain('width="34"');
    expect(tray).toContain('height="34"');
    expect(tray).toContain('decoding="async"');
  });

  it("no difiere ninguna de las cuatro fotos del hero 2x2 de escritorio", () => {
    const catalog: Catalog = JSON.parse(readFileSync(new URL("../public/catalog.json", import.meta.url), "utf8"));
    const markup = html(<HomePage catalog={catalog} />);
    const heroIndex = markup.match(/<nav class="mg-index"[\s\S]*?<\/nav>/)?.[0] ?? "";
    expect(heroIndex.match(/<img/g)).toHaveLength(4);
    expect(heroIndex).not.toContain('loading="lazy"');
  });

  it("conserva cada original aprobado y añade sus dos derivados", () => {
    expect(ropaPhotos).toHaveLength(25);
    for (const url of ropaPhotos) {
      const original = new URL(`../public${url}`, import.meta.url);
      expect(existsSync(original), url).toBe(true);
      expect(existsSync(new URL(original.pathname.replace(/\.webp$/, "-400.webp"), original)), `${url} 400w`).toBe(true);
      expect(existsSync(new URL(original.pathname.replace(/\.webp$/, "-640.webp"), original)), `${url} 640w`).toBe(true);
    }
  });
});
