import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  csvSinFoto,
  estadoFotos,
  informe,
  listarFotos,
  // @ts-expect-error script .mjs sin tipos
} from "../scripts/fotos-estado.mjs";

const p = (sku: string, name: string, cat: string, imageUrl?: string) => ({
  sku,
  name,
  imageUrl: imageUrl ?? null,
  category: { name: cat },
});

describe("fotos-estado", () => {
  const estado = estadoFotos({
    productos: [
      p("INV-1", "Whey, Vainilla", "Suplementos", "/products/fotos/INV-1.webp"),
      p("INV-2", "Creatina", "Suplementos"),
      p("INV-3", "Faja", "Fajas", "/products/fotos/INV-3.webp"),
      p("INV-4", "Labial", "Maquillaje", "https://cdn.example/x.webp"),
    ],
    archivos: ["INV-1.webp", "INV-9.webp"],
  });

  it("cuenta por categoría y lista lo que falta", () => {
    expect(estado.porCategoria).toEqual([
      { categoria: "Suplementos", total: 2, conFoto: 1 },
      { categoria: "Fajas", total: 1, conFoto: 1 },
      { categoria: "Maquillaje", total: 1, conFoto: 1 },
    ]);
    expect(estado.sinFoto).toEqual([
      { sku: "INV-2", nombre: "Creatina", categoria: "Suplementos" },
    ]);
  });

  it("avisa de fotos asignadas sin archivo y de archivos sin usar (solo las de la web)", () => {
    expect(estado.sinArchivo.map((f: { sku: string }) => f.sku)).toEqual([
      "INV-3",
    ]);
    expect(estado.sinUsar).toEqual(["INV-9.webp"]);
  });

  it("lee las fotos de las subcarpetas con su ruta relativa", () => {
    const dir = mkdtempSync(join(tmpdir(), "fotos-"));
    mkdirSync(join(dir, "fajas"));
    writeFileSync(join(dir, "INV-1.webp"), "");
    writeFileSync(join(dir, "fajas", "broche.webp"), "");
    writeFileSync(join(dir, "LEEME.txt"), "");
    expect(listarFotos(dir).sort()).toEqual([
      "INV-1.webp",
      "fajas/broche.webp",
    ]);
  });

  it("escribe el CSV con comillas cuando hace falta y el informe con totales", () => {
    const solo = estadoFotos({
      productos: [p("INV-5", 'Whey, "Gold"', "Suplementos")],
      archivos: [],
    });
    expect(csvSinFoto(solo)).toBe(
      'categoria,sku,nombre\nSuplementos,INV-5,"Whey, ""Gold"""\n',
    );
    expect(informe(estado, "2026-11-24 15:00")).toContain(
      "**3 de 4 productos activos tienen foto.**",
    );
  });
});
