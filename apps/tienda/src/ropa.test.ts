import { mergeImages } from "./catalog-live";
import { expect, it } from "vitest";
import { addToCart, removeProduct, sanitizeCarts, groupTotal } from "./cart";
import { whatsappFor } from "./whatsapp";
import { buildProformaPdf } from "./proforma-pdf";
import { AREAS, type Product } from "./types";
import { sitemapXml } from "../scripts/robots";

it("conserva ambas tallas al migrar tres carritos, quitar otra área y recargar", () => {
  expect(AREAS).toContain("ropa");
  expect(sitemapXml()).toContain("/ropa</loc>");
  const old = { productId: "old", variantId: "old-v", name: "Prueba", slug: "old", label: "S", qty: 1, price: 20 };
  let carts = sanitizeCarts({ maquillaje: [old], suplementos: [], "fajas-tenis": [] });
  expect(carts.maquillaje).toHaveLength(1);
  for (const [id, qty] of [
    ["S", 2],
    ["M", 3],
  ] as const) {
    const p: Product = {
      id,
      slug: id,
      name: "Prueba " + id,
      area: "ropa",
      category: "Ropa deportiva",
      imageUrl: null,
      brand: "",
      description: "",
      variants: [{ id: "v" + id, label: id, price: 10, availability: "disponible", attributes: {} }],
    };
    const r = addToCart(carts, "ropa", p, "v" + id, qty);
    if (!r.ok) throw Error(r.reason);
    carts = r.carts;
  }
  const saved = sanitizeCarts(JSON.parse(JSON.stringify(removeProduct(carts, "old"))));
  expect(saved.maquillaje).toEqual([]);
  expect(saved.ropa.map((l) => [l.productId, l.qty])).toEqual([
    ["S", 2],
    ["M", 3],
  ]);
  expect(groupTotal(saved.ropa)).toBe(50);
  const numbers = { ropa: "", maquillaje: "", suplementos: "", "fajas-tenis": "" };
  const client = { name: "Prueba", phone: "", note: "" };
  expect(whatsappFor("ropa", saved.ropa, client, "QA", "ropa", numbers)).toEqual({ pending: true });
  const link = whatsappFor("ropa", saved.ropa, client, "QA", "ropa", { ...numbers, ropa: "+1 809 555 0104" });
  if (!("url" in link)) throw Error("sin URL");
  const text = new URL(link.url).searchParams.get("text");
  const pdf = new TextDecoder("latin1").decode(
    buildProformaPdf({ orderNumber: "QA", date: new Date(), area: "Ropa", lines: saved.ropa }),
  );
  for (const amount of ["RD$ 20.00", "RD$ 30.00", "RD$ 50.00"]) {
    expect(text).toContain(amount);
    expect(pdf).toContain(amount);
  }
  for (const name of ["Prueba S", "Prueba M"]) {
    expect(text).toContain(name);
    expect(pdf).toContain(name);
  }
});

it("admite la foto interna verificada sin sumar productos ausentes del catálogo vivo", () => {
  const p: Product = {
    id: "r",
    name: "Short rojo S",
    slug: "r",
    area: "ropa",
    category: "Ropa deportiva",
    brand: "",
    description: "",
    variants: [],
    imageUrl: "/products/fotos/fajas/short-sq3003-rojo.webp",
  };
  const snapshot = { updatedAt: "", items: [p] };
  expect(mergeImages(snapshot, null).items[0]?.imageUrl).toBe(p.imageUrl);
  expect(mergeImages({ ...snapshot, items: [] }, snapshot).items).toHaveLength(0);
  expect(
    mergeImages({ ...snapshot, items: [{ ...p, imageUrl: "/products/fotos/fajas/sin-foto.webp" }] }, null).items[0]
      ?.imageUrl,
  ).toBeNull();
});
