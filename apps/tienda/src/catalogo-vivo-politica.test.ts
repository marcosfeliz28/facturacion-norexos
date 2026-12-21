// N1-023: pruebas SINTÉTICAS de la política de fusión (ningún dato real).
import { describe, expect, it } from "vitest";
import { AVISO_ESTATICO, fusionar, type CatalogoV, type FichaV, type OpcionesVivo } from "./catalogo-vivo-politica";

type Ficha = FichaV & { name: string; variants: (FichaV["variants"][number] & { label: string })[] };
const ficha = (id: string, area: string, vs: [string, number, "disponible" | "pocas" | "agotado"][]): Ficha => ({
  id, slug: `ficha-${id}`, area, name: `Ficha ${id}`, imageUrl: `/fotos/${id}.webp`,
  variants: vs.map(([vid, price, availability]) => ({ id: vid, label: vid, price, availability })),
});
const estatico = (): CatalogoV<Ficha> => ({
  updatedAt: "2026-12-21T10:00:00.000Z",
  items: [
    ficha("a", "suplementos", [["a1", 1000, "disponible"], ["a2", 1200, "pocas"]]),
    ficha("b", "maquillaje", [["b1", 500, "disponible"]]),
    ficha("c", "fajas-tenis", [["c1", 3000, "disponible"]]),
    ficha("d", "suplementos", [["d1", 800, "agotado"]]),
    ficha("e", "suplementos", [["e1", 700, "disponible"]]),
    ficha("r", "ropa", [["r1", 1500, "disponible"]]),
  ],
});
const fv = (id: string, area: string, vs: [string, number, "disponible" | "agotado"][]) => ({
  id, slug: `ficha-${id}`, area, name: `Viva ${id}`, brand: "M", description: "d", category: "Cat",
  imageUrl: "https://otro.example/foto.jpg",
  variants: vs.map(([vid, price, availability]) => ({ id: vid, label: vid, attributes: {}, price, availability })),
});
// Feed que coincide con la estática salvo lo que cada prueba cambie.
const feedIgual = () => ({
  updatedAt: "2026-12-21T11:00:00.000Z",
  items: [
    fv("a", "suplementos", [["a1", 1000, "disponible"], ["a2", 1200, "disponible"]]),
    fv("b", "maquillaje", [["b1", 500, "disponible"]]),
    fv("c", "fajas-tenis", [["c1", 3000, "disponible"]]),
    fv("d", "suplementos", [["d1", 800, "agotado"]]),
    fv("e", "suplementos", [["e1", 700, "disponible"]]),
  ],
});
const SOLO_AGREGAR: OpcionesVivo = { aprobados: new Set(), precioEnVivo: false, disponibilidadEnVivo: false };
const VIVO: OpcionesVivo = { ...SOLO_AGREGAR, precioEnVivo: true, disponibilidadEnVivo: true };
const variante = (c: CatalogoV<Ficha>, id: string) => c.items.flatMap((p) => p.variants).find((v) => v.id === id)!;

describe("N1-023 · respaldo", () => {
  it("feed nulo, inválido, parcial-malo, viejo o con poca cobertura → estática con aviso", () => {
    const s = estatico();
    const malo = feedIgual();
    (malo.items[1].variants[0] as { price: unknown }).price = "500";
    const viejo = { ...feedIgual(), updatedAt: "2026-12-20T00:00:00.000Z" };
    const poco = { ...feedIgual(), items: feedIgual().items.slice(0, 2) };
    const conRopa = feedIgual();
    conRopa.items.push(fv("x", "ropa", [["x1", 10, "disponible"]]));
    for (const raw of [null, "x", { items: [] }, malo, viejo, poco, conRopa, { updatedAt: "2026-12-21T11:00:00Z", items: [] }]) {
      const r = fusionar(s, raw, { ...VIVO, anterior: "2026-12-21T10:30:00.000Z" });
      expect(r.origen).toBe("estatico");
      expect(r.aviso).toBe(AVISO_ESTATICO);
      expect(r.catalogo).toBe(s);
      expect(r.consultar.size).toBe(0);
    }
  });
});

describe("N1-023 · fichas existentes", () => {
  it("modo solo agregar: feed igual → nada cambia ni se marca", () => {
    const s = estatico();
    const r = fusionar(s, feedIgual(), SOLO_AGREGAR);
    expect(r.origen).toBe("vivo");
    expect(r.consultar.size).toBe(0);
    expect(r.catalogo.items).toEqual(s.items);
  });

  it("ausente en el API → sigue publicada y pasa a «consultar» (no desaparece)", () => {
    const feed = feedIgual();
    feed.items = feed.items.filter((p) => p.id !== "e");
    const r = fusionar(estatico(), feed, VIVO);
    expect(r.catalogo.items.map((p) => p.id)).toContain("e");
    expect([...r.consultar]).toEqual(["e1"]);
  });

  it("precio distinto con precio en vivo apagado → «consultar», precio estático intacto", () => {
    const feed = feedIgual();
    feed.items[0].variants[0].price = 1100;
    const r = fusionar(estatico(), feed, SOLO_AGREGAR);
    expect(r.consultar.has("a1")).toBe(true);
    expect(variante(r.catalogo, "a1").price).toBe(1000);
  });

  it("precio y disponibilidad en vivo encendidos → se actualizan; nombre, slug y foto no", () => {
    const feed = feedIgual();
    feed.items[0].variants[0].price = 1100;
    feed.items[0].variants[1].availability = "agotado";
    const r = fusionar(estatico(), feed, VIVO);
    expect(r.consultar.size).toBe(0);
    expect(variante(r.catalogo, "a1").price).toBe(1100);
    expect(variante(r.catalogo, "a2").availability).toBe("agotado");
    const a = r.catalogo.items.find((p) => p.id === "a")!;
    expect([a.name, a.slug, a.imageUrl]).toEqual(["Ficha a", "ficha-a", "/fotos/a.webp"]);
  });

  it("disponibilidad distinta con disponibilidad en vivo apagada → «consultar»", () => {
    const feed = feedIgual();
    feed.items[2].variants[0].availability = "agotado";
    const r = fusionar(estatico(), feed, { ...VIVO, disponibilidadEnVivo: false });
    expect([...r.consultar]).toEqual(["c1"]);
    expect(variante(r.catalogo, "c1").availability).toBe("disponible");
  });

  it("precio 0 en el API para una ficha publicada → «consultar», nunca 0", () => {
    const feed = feedIgual();
    feed.items[1].variants[0].price = 0;
    const r = fusionar(estatico(), feed, VIVO);
    expect(r.consultar.has("b1")).toBe(true);
    expect(variante(r.catalogo, "b1").price).toBe(500);
  });
});

describe("N1-023 · Ropa y altas", () => {
  it("Ropa queda idéntica (mismo objeto) aunque el feed choque con su id o slug", () => {
    const s = estatico();
    const ropa = s.items.find((p) => p.area === "ropa");
    const feed = feedIgual();
    feed.items.push({ ...fv("r", "suplementos", [["r9", 1, "disponible"]]) });
    const r = fusionar(s, feed, { ...VIVO, aprobados: new Set(["r"]) });
    expect(r.catalogo.items.find((p) => p.id === "r")).toBe(ropa);
    expect(r.catalogo.items.filter((p) => p.id === "r")).toHaveLength(1);
  });

  it("altas solo aprobadas, sin foto del API, sin campos extra, sin variantes a 0", () => {
    const feed = feedIgual();
    const nueva = fv("n", "suplementos", [["n1", 0, "disponible"], ["n2", 2000, "disponible"]]);
    Object.assign(nueva, { quantity: 7, cost: 1 });
    feed.items.push(nueva, fv("m", "suplementos", [["m1", 900, "disponible"]]), fv("z", "maquillaje", [["z1", 0, "disponible"]]));
    const r = fusionar(estatico(), feed, { ...SOLO_AGREGAR, aprobados: new Set(["n", "z"]) });
    const ids = r.catalogo.items.map((p) => p.id);
    expect(ids).toContain("n");
    expect(ids).not.toContain("m"); // no aprobada
    expect(ids).not.toContain("z"); // solo precio 0
    const n = r.catalogo.items.find((p) => p.id === "n")!;
    expect(n.imageUrl).toBeNull();
    expect(n.variants.map((v) => v.id)).toEqual(["n2"]);
    expect(Object.keys(n)).not.toContain("quantity");
    expect(Object.keys(n)).not.toContain("cost");
  });

  it("alta aprobada que choca en slug o variante no entra; variante nueva de ficha existente tampoco", () => {
    const feed = feedIgual();
    feed.items.push({ ...fv("s", "suplementos", [["s1", 10, "disponible"]]), slug: "ficha-a" });
    feed.items.push(fv("t", "suplementos", [["a1", 10, "disponible"]]));
    feed.items[0].variants.push({ id: "a3", label: "a3", attributes: {}, price: 99, availability: "disponible" });
    const r = fusionar(estatico(), feed, { ...VIVO, aprobados: new Set(["s", "t", "a"]) });
    const ids = r.catalogo.items.map((p) => p.id);
    expect(ids).not.toContain("s");
    expect(ids).not.toContain("t");
    expect(r.catalogo.items.find((p) => p.id === "a")!.variants.map((v) => v.id)).toEqual(["a1", "a2"]);
  });
});

describe("N1-023 · sincronización de una variante YA publicada (pedido de Dot)", () => {
  it("cambia precio y disponibilidad sin tocar identidad, foto, URL, variantes hermanas ni las 56 Ropa", () => {
    const ropa = Array.from({ length: 56 }, (_, i) => ficha(`ropa${i}`, "ropa", [[`ropa${i}-v`, 1000 + i, "disponible"]]));
    const s: CatalogoV<Ficha> = {
      updatedAt: "2026-12-21T10:00:00.000Z",
      items: [
        ficha("a", "suplementos", [["a1", 1000, "disponible"], ["a2", 1200, "pocas"], ["a3", 1300, "disponible"]]),
        ficha("b", "maquillaje", [["b1", 500, "disponible"]]),
        ...ropa,
      ],
    };
    const antes = structuredClone(s);
    const feed = {
      updatedAt: "2026-12-21T11:00:00.000Z",
      items: [
        // a1 sube de precio y a3 se agota; a2 sigue igual («pocas» = «disponible»).
        fv("a", "suplementos", [["a1", 1100, "disponible"], ["a2", 1200, "disponible"], ["a3", 1300, "agotado"]]),
        fv("b", "maquillaje", [["b1", 500, "disponible"]]),
      ],
    };
    const r = fusionar(s, feed, VIVO);
    expect(r.origen).toBe("vivo");
    expect(r.consultar.size).toBe(0);
    const a = r.catalogo.items.find((p) => p.id === "a")!;
    const a0 = s.items[0];
    // Identidad, foto y URL (/p/<slug>) intactas; el feed traía otro nombre y otra foto.
    expect({ id: a.id, slug: a.slug, name: a.name, imageUrl: a.imageUrl }).toEqual({ id: "a", slug: "ficha-a", name: "Ficha a", imageUrl: "/fotos/a.webp" });
    expect(a.variants.map((v) => v.id)).toEqual(["a1", "a2", "a3"]);
    expect(a.variants[0]).toEqual({ ...a0.variants[0], price: 1100 });
    expect(a.variants[1]).toBe(a0.variants[1]); // hermana intacta (mismo objeto, sigue «pocas»)
    expect(a.variants[2]).toEqual({ ...a0.variants[2], availability: "agotado" });
    expect(r.catalogo.items.find((p) => p.id === "b")).toBe(s.items[1]); // ficha sin cambios: mismo objeto
    const ropaDespues = r.catalogo.items.filter((p) => p.area === "ropa");
    expect(ropaDespues).toHaveLength(56);
    ropaDespues.forEach((p, i) => expect(p).toBe(ropa[i]));
    // La copia estática de entrada no se muta.
    expect(s).toEqual(antes);
  });
});
