import { it, expect } from "vitest";
import { renderToStaticMarkup as html } from "react-dom/server";
import { existsSync, readFileSync } from "node:fs";
import { isMascara, front, AmaveLine, MascaraGallery } from "./Amave";
import type { Catalog } from "./types";

const cat: Catalog = JSON.parse(readFileSync("public/catalog.json","utf8"));
const p = cat.items.find(isMascara)!;
it("asigna la galería solo a la máscara aprobada",()=>{
  expect(cat.items.filter(isMascara)).toHaveLength(1);
  expect(isMascara({...p,id:"otro"})).toBe(false);
  expect(isMascara({...p,slug:"otro"})).toBe(false);
  expect(isMascara({...p,area:"suplementos"})).toBe(false);
  const gallery = html(<MascaraGallery product={p}/>);
  expect(gallery).toContain(front);
  expect(gallery).toContain("Cepillo");
  expect(gallery).toContain("Otra vista");
});
it("separa las fotos de línea de las de la ficha",()=>{
  const line=html(<AmaveLine product={p}/>);
  expect(line).toContain("amave-linea-portada.webp");
  expect(line).toContain("amave-linea-secundaria.webp");
  expect(line).toContain("/p/amave-mascara-b62795");
  expect(line).not.toContain(front);
  // Van arriba del catálogo de maquillaje: se quedan sin carga diferida, solo se decodifican aparte.
  expect(line).not.toContain('loading="lazy"');
  expect(line.match(/decoding="async"/g)).toHaveLength(2);
  expect(line).toContain("amave-linea-portada-600.webp 600w");
  expect(line).toContain("amave-linea-secundaria-600.webp 600w");
  for (const f of ["portada-600", "secundaria-600"]) expect(existsSync(`public/products/fotos/amave/amave-linea-${f}.webp`)).toBe(true);
});
