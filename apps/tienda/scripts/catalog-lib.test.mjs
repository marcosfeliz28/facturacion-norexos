import { describe, expect, it } from "vitest";
import { assertWhitelist, availabilityOf, buildCatalog, isInternalText, mergePhotoOverrides, mergeWebFiles, parsePhotoOverrides, parseSkuList, slugOf } from "./catalog-lib.mjs";

const variant = (o = {}) => ({
  id: "v-1", sku: "SKU-1", barcode: "7501", attributes: {}, costAvg: "50", price: "120.5",
  wholesalePrice: "90", stock: "10", active: true, branchId: "b", lots: [{ qty: "1" }],
  physicalStock: "10", expiredStock: "0", ...o,
});
const product = (o = {}) => ({
  id: "11111111-2222-3333-4444-555555555555", name: "Base Mate", brand: "Maybelline", sku: "INV-1",
  description: "Cobertura media.", imageUrl: "/products/fotos/INV-1.webp", active: true, isKit: false,
  category: { name: "Maquillaje" }, minStock: "2", maxStock: "9", supplierId: "s", branchId: "b",
  variants: [variant()], ...o,
});

describe("filtro de textos internos", () => {
  it.each([
    "PENDIENTE de contar", "Ojo: revisar con la dueña", "dueña dijo", "Por confirmar", "por identificar",
    "costo 50", "CBU 123", "proveedor Juan", "en bodega", "ubicación A3", "NO VENDER", "revisar precio",
    "llamar 809-555-0100", "cédula 001-1234567-8", "cuenta 1234567890", "a@b.com",
    "Código anterior 2840 · cargado del Excel", "importado", "sku 12", "Creado 16-oct por cotización C001889. Falta precio de venta.", "Creado del conteo",
  ])("detecta %s", (t) => expect(isInternalText(t)).toBe(true));
  it.each(["Costa Rica", "Rojo intenso", "Ojos de gato", "Cobertura media", "Fajas postparto"])("no marca %s", (t) =>
    expect(isInternalText(t)).toBe(false));
  it("no confunde costa/ojos/rojo", () => {
    for (const t of ["costa", "ojos", "rojo", "subtítulo", "Omega 3 1000 mg"]) expect(isInternalText(t)).toBe(false);
  });
});

describe("construcción del catálogo", () => {
  it("área: excluye cursos, servicios y categorías sin mapa", () => {
    const { catalog, stats } = buildCatalog([
      product(),
      product({ id: "a2", category: { name: "GV Cursos" } }),
      product({ id: "a3", category: { name: "GV Servicios" } }),
      product({ id: "a4", category: { name: "GV Productos" } }),
      product({ id: "a5", category: { name: "Tenis" } }),
      product({ id: "a6", category: { name: "Fajas" } }),
      product({ id: "a7", category: { name: "Suplementos" } }),
    ]);
    expect(catalog.items.map((i) => i.area).sort()).toEqual(["fajas-tenis", "fajas-tenis", "maquillaje", "suplementos"]);
    expect(stats.excluded.sinMapaDeArea).toBe(3);
  });
  it("excluye inactivos, kits y variantes inactivas; nombre/marca internos", () => {
    const { catalog, stats } = buildCatalog([
      product({ id: "b1", active: false }),
      product({ id: "b2", isKit: true }),
      product({ id: "b3", variants: [variant({ active: false })] }),
      product({ id: "b4", name: "Labial por confirmar" }),
      product({ id: "b5", brand: "proveedor X" }),
      product({ id: "b6", variants: [variant({ price: "0" })] }),
      product({ id: "b7" }),
    ]);
    expect(catalog.items).toHaveLength(1);
    expect(stats.excluded).toMatchObject({ inactive: 1, kit: 1, sinVariantesActivas: 2, nombreOMarcaInterno: 2 });
  });
  it("descripción interna: producto sí, descripción vacía; atributo interno se omite", () => {
    const { catalog, stats } = buildCatalog([
      product({ description: "OJO revisar costo", variants: [variant({ attributes: { tono: "Beige", nota: "pendiente" } })] }),
    ]);
    expect(catalog.items[0].description).toBe("");
    expect(catalog.items[0].variants[0].attributes).toEqual({ tono: "Beige" });
    expect(catalog.items[0].variants[0].label).toBe("Beige");
    expect(stats.descriptionsHidden).toBe(1);
    expect(stats.attrsOmitted).toBe(1);
  });
  it("precio tal cual (sin recalcular) y variantes ordenadas", () => {
    const { catalog } = buildCatalog([product({ variants: [variant({ id: "x", price: "300" }), variant({ id: "y", price: "99.999" })] })]);
    expect(catalog.items[0].variants.map((v) => v.price)).toEqual([100, 300]);
  });
  it("imagen: solo rutas propias seguras", () => {
    const { catalog } = buildCatalog([
      product({ id: "c1" }),
      product({ id: "c2", imageUrl: "https://otro.com/x.jpg" }),
      product({ id: "c3", imageUrl: "/products/../etc/passwd.png" }),
    ]);
    expect(catalog.items.map((i) => i.imageUrl).filter(Boolean)).toEqual(["/products/fotos/INV-1.webp"]);
    expect(catalog.items).toHaveLength(3);
  });
  it("slug estable, sin SKU y único", () => {
    expect(slugOf("Base Mate ñ", "11111111-2222-3333-4444-555555555555")).toBe("base-mate-n-555555");
    const { catalog } = buildCatalog([product({ id: "d1-aaaaaa" }), product({ id: "d2-aaaaaa" })]);
    expect(new Set(catalog.items.map((i) => i.slug)).size).toBe(2);
    expect(catalog.items[0].slug).not.toMatch(/inv-1/);
  });
});

describe("disponibilidad", () => {
  it.each([[-2, "agotado"], [0, "agotado"], [1, "pocas"], [3, "pocas"], [4, "disponible"], [50, "disponible"]])("%s -> %s", (n, a) =>
    expect(availabilityOf(n)).toBe(a));
  it("usa el stock vendible y no lo publica", () => {
    const { catalog } = buildCatalog([product({ variants: [variant({ stock: "2" })] })]);
    expect(catalog.items[0].variants[0].availability).toBe("pocas");
    expect(JSON.stringify(catalog)).not.toMatch(/"stock"/);
  });
});

describe("lista blanca", () => {
  it("el catálogo generado desde un fixture lleno de datos internos no contiene claves prohibidas", () => {
    const { catalog } = buildCatalog([product()]);
    expect(assertWhitelist(catalog)).toBe(true);
    const text = JSON.stringify(catalog);
    for (const k of ["costAvg", "wholesalePrice", "supplierId", "minStock", "maxStock", "branchId", "barcode", "sku", "lots", "stock"])
      expect(text).not.toContain(`"${k}"`);
    expect(text).not.toContain("SKU-1");
    expect(text).not.toContain("7501");
  });
  it("falla si aparece una clave prohibida", () => {
    const { catalog } = buildCatalog([product()]);
    catalog.items[0].variants[0].costAvg = 50;
    expect(() => assertWhitelist(catalog)).toThrow(/Lista blanca/);
    const c2 = buildCatalog([product()]).catalog;
    c2.items[0].sku = "X";
    expect(() => assertWhitelist(c2)).toThrow(/Lista blanca/);
  });
});

describe("respaldo estático sin cantidades (decisión de Marcos, 30-nov)", () => {
  it("el catálogo generado no trae `quantity` aunque el POS tenga existencias", () => {
    const { catalog } = buildCatalog([product({ variants: [variant({ stock: "10" })] })]);
    expect(JSON.stringify(catalog)).not.toContain("quantity");
    expect(Object.keys(catalog.items[0].variants[0]).sort()).toEqual(["attributes", "availability", "id", "label", "price"]);
  });
  it("assertWhitelist rechaza `quantity` (en variante o en item) con un mensaje claro", () => {
    const c1 = buildCatalog([product()]).catalog;
    c1.items[0].variants[0].quantity = 10;
    expect(() => assertWhitelist(c1)).toThrow(/cantidades solo salen de la API en vivo/);
    const c2 = buildCatalog([product()]).catalog;
    c2.items[0].quantity = 10;
    expect(() => assertWhitelist(c2)).toThrow(/cantidades solo salen de la API en vivo/);
  });
});

describe("excepciones de foto por SKU", () => {
  const ov = parsePhotoOverrides("sku,imageUrl\nINV-1,/products/fotos/INV-2001.webp\nINV-9,/products/fotos/x.webp\nINV-8,https://malo.com/x.jpg\nINV-7,/products/fotos/INV-7.webp");
  it("aplica la foto local solo al SKU indicado y el SKU no sale", () => {
    const { catalog, stats } = buildCatalog([
      product({ id: "e1", sku: "INV-1" }),
      product({ id: "e2", sku: "INV-2", imageUrl: "/products/fotos/otra.webp" }),
    ], new Date(), ov);
    expect(catalog.items.find((i) => i.id === "e1").imageUrl).toBe("/products/fotos/INV-2001.webp");
    expect(catalog.items.find((i) => i.id === "e2").imageUrl).toBe("/products/fotos/otra.webp");
    expect(stats.photoOverrides.applied).toBe(1);
    expect(assertWhitelist(catalog)).toBe(true);
    expect(JSON.stringify(catalog)).not.toContain("INV-1\"");
  });
  it("SKU de producto no publicado: no se fuerza y se reporta", () => {
    const { catalog, stats } = buildCatalog([product({ id: "f1", sku: "INV-9", variants: [variant({ price: "0" })] })], new Date(), ov);
    expect(catalog.items).toHaveLength(0);
    expect(stats.photoOverrides.unpublished).toEqual(["INV-9"]);
    expect(stats.photoOverrides.absent).toEqual(["INV-1", "INV-7"]);
  });
  it("SKU ausente del sistema: se reporta y nada cambia; rutas inseguras se ignoran", () => {
    const { catalog, stats } = buildCatalog([product({ id: "g1", sku: "OTRO" })], new Date(), ov);
    expect(catalog.items[0].imageUrl).toBe("/products/fotos/INV-1.webp");
    expect(stats.photoOverrides.applied).toBe(0);
    expect(stats.photoOverrides.absent).toEqual(["INV-1", "INV-9", "INV-7"]);
    expect(ov.has("INV-8")).toBe(false);
  });
  it("sin tabla de excepciones el comportamiento es el de siempre", () => {
    expect(buildCatalog([product()]).catalog.items[0].imageUrl).toBe("/products/fotos/INV-1.webp");
  });
});

describe("foto web, prioridad y quitar", () => {
  const base = parsePhotoOverrides("sku,imageUrl\nINV-1,/products/fotos/base.webp");
  const web = parsePhotoOverrides("sku,imageUrl,fuente_url,coincidencia\nINV-1,/products/fotos/web-x.webp,https://a.com/x,exacta\nINV-2,/products/fotos/web-y.webp,https://a.com/y,exacta");
  it("el CSV web (columnas extra) aplica y la primera tabla gana en conflicto", () => {
    const ov = mergePhotoOverrides(base, web);
    const { catalog } = buildCatalog([product({ id: "h1", sku: "INV-1" }), product({ id: "h2", sku: "INV-2" })], new Date(), ov);
    expect(catalog.items.find((i) => i.id === "h1").imageUrl).toBe("/products/fotos/base.webp");
    expect(catalog.items.find((i) => i.id === "h2").imageUrl).toBe("/products/fotos/web-y.webp");
  });
  it("tres tablas: base > web > real", () => {
    const real = parsePhotoOverrides("sku,imageUrl\nINV-1,/products/fotos/real-1.webp\nINV-2,/products/fotos/real-2.webp\nINV-3,/products/fotos/real-3.webp");
    const ov = mergePhotoOverrides(base, web, real);
    const { catalog } = buildCatalog([product({ id: "h1", sku: "INV-1" }), product({ id: "h2", sku: "INV-2" }), product({ id: "h3", sku: "INV-3" })], new Date(), ov);
    const f = (id) => catalog.items.find((i) => i.id === id).imageUrl;
    expect(f("h1")).toBe("/products/fotos/base.webp");
    expect(f("h2")).toBe("/products/fotos/web-y.webp");
    expect(f("h3")).toBe("/products/fotos/real-3.webp");
  });
  it("quitar: imageUrl null solo del SKU indicado, sin SKU en el JSON", () => {
    const q = parseSkuList("sku\nINV-1\nINV-5\nINV-6\n");
    const { catalog, stats } = buildCatalog([
      product({ id: "q1", sku: "INV-1" }),
      product({ id: "q2", sku: "INV-2" }),
      product({ id: "q6", sku: "INV-6", variants: [variant({ price: "0" })] }),
    ], new Date(), new Map(), q);
    expect(catalog.items.find((i) => i.id === "q1").imageUrl).toBeNull();
    expect(catalog.items.find((i) => i.id === "q2").imageUrl).not.toBeNull();
    expect(stats.photoRemoved.applied).toBe(1);
    expect(stats.photoRemoved.unpublished).toEqual(["INV-6"]);
    expect(stats.photoRemoved.absent).toEqual(["INV-5"]);
    expect(assertWhitelist(catalog)).toBe(true);
    expect(JSON.stringify(catalog)).not.toContain("INV-1\"");
  });
});

describe("mergeWebFiles", () => {
  it("gana el primer archivo y reporta conflicto solo si la foto difiere", () => {
    const a = new Map([["S1", "/a.webp"], ["S2", "/x.webp"]]);
    const b = new Map([["S1", "/b.webp"], ["S2", "/x.webp"], ["S3", "/c.webp"]]);
    const { map, conflicts } = mergeWebFiles([["a.csv", a], ["b.csv", b]]);
    expect(map.get("S1")).toBe("/a.webp");
    expect(map.get("S3")).toBe("/c.webp");
    expect(conflicts).toEqual([{ sku: "S1", kept: "a.csv", other: "b.csv" }]);
  });
});

it("mapea Ropa deportiva sin publicar el SKU ni rellenar fotos ausentes", () => {
  const category = { name: "Ropa deportiva" };
  const { catalog, stats } = buildCatalog([product({ category, name:"Short S", imageUrl:null })]);
  expect(stats.byArea.ropa).toBe(1);
  expect(catalog.items[0]).toMatchObject({ area:"ropa", imageUrl:null });
  expect(JSON.stringify(catalog)).not.toContain("SKU-1");
});

it("filtra las rutas de Ropa también al construir el catálogo", () => {
  const photo = file => buildCatalog([product({ category: { name: "Ropa deportiva" },
    imageUrl: "/products/fotos/fajas/" + file + ".webp" })]).catalog.items[0].imageUrl;
  expect(photo("jumpsuit-corto-sq3003-azul")).toContain("jumpsuit-corto");
  expect(photo("legging-sq3003-rojo")).toContain("legging");
  expect(photo("jumpsuit-sq3003-negro")).toBeNull();
});
