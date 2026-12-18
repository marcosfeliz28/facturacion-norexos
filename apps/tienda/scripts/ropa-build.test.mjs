import { createHash } from "node:crypto";
import { gzipSync } from "node:zlib";
import { expect, it } from "vitest";
import photos from "../src/ropa-fotos.json" with { type: "json" };
import { applyRopa } from "./ropa-build.mjs";

const base = { updatedAt: "2026-01-01", items: [] };
const groups = { short: 15, top: 10, bra: 9, jumpsuit: 11, legging: 11 };
const items = Object.entries(groups).flatMap(([kind, count]) => {
  const files = photos.filter(url => url.includes("/" + kind + "-"));
  return Array.from({ length: count }, (_, i) => {
    const id = "test-" + kind + "-" + i;
    return { id, slug: id, category: "Ropa deportiva", area: "ropa", name: "Prueba " + i, brand: "", description: "",
      imageUrl: files[i % files.length], variants: [{ id: id + "-v", label: "S", attributes: {}, price: 10, availability: "pocas" }] };
  });
});
function env(rows = items) {
  const data = JSON.stringify({ exportDate: "2026-01-02", items: rows });
  return { MACGEN_ROPA_GZ: gzipSync(data).toString("base64"), MACGEN_ROPA_SHA256: createHash("sha256").update(data).digest("hex") };
}
it("sin activación conserva el catálogo de las otras áreas", () => {
  expect(applyRopa(base, {}, false)).toBe(base);
});
it("falla al faltar el paquete, sobrar configuración o no coincidir la huella", () => {
  expect(() => applyRopa(base, {}, true)).toThrow();
  expect(() => applyRopa(base, env(), false)).toThrow();
  expect(() => applyRopa(base, { ...env(), MACGEN_ROPA_SHA256: "0".repeat(64) }, true)).toThrow();
  expect(() => applyRopa(base, { MACGEN_ROPA_GZ: "abc" }, true)).toThrow();
});
it("rechaza filas de más, fotos retiradas, datos internos, colisiones y tallas repetidas por ID", () => {
  const bad = patch => [{ ...items[0], ...patch }, ...items.slice(1)];
  for (const rows of [[...items, items[0]], items.slice(1), bad({ imageUrl: "/products/fotos/fajas/jumpsuit-sq3003-negro.webp" }),
    bad({ slug: "../test" }), bad({ id: items[1].id }), bad({ variants: items[1].variants }),
    bad({ variants: [{ ...items[0].variants[0], quantity: 1 }] }), bad({ extra: true })])
    expect(() => applyRopa(base, env(rows), true)).toThrow();
});
it("publica en el artefacto solo campos públicos, sin exponer la configuración", () => {
  const out = applyRopa(base, env(), true);
  expect(out.items).toEqual(items);
  expect(out.ropaSelection.ids).toHaveLength(56);
  expect(new Set(out.items.map(p => p.imageUrl)).size).toBe(25);
  expect(JSON.stringify(out)).not.toContain(env().MACGEN_ROPA_SHA256);
  expect(base.items).toEqual([]);
});
