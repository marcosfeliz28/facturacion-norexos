import { createHash } from "node:crypto";
import { gunzipSync } from "node:zlib";
import photos from "../src/ropa-fotos.json" with { type: "json" };
import { assertWhitelist } from "./catalog-lib.mjs";

const counts = { short: 15, top: 10, bra: 9, jumpsuit: 11, legging: 11 };
const text = v => typeof v === "string" && !!v.trim();

function check(ok) {
  if (!ok) throw new Error("Ropa: configuración o paquete no válido");
}

// Solo en Node, después de Vite. Nunca copiar al navegador el paquete ni sus variables.
export function applyRopa(base, env, active) {
  const { MACGEN_ROPA_GZ: encoded, MACGEN_ROPA_SHA256: hash } = env;
  if (!active) {
    check(encoded === undefined && hash === undefined);
    return base;
  }
  check(text(encoded) && encoded.length <= 65536 && /^[a-f0-9]{64}$/i.test(hash));
  const gz = Buffer.from(encoded, "base64");
  check(gz.toString("base64") === encoded);
  const bytes = gunzipSync(gz, { maxOutputLength: 1024 * 1024 });
  check(createHash("sha256").update(bytes).digest("hex") === hash.toLowerCase());
  let pack;
  try {
    pack = JSON.parse(bytes.toString("utf8"));
  } catch {
    throw new Error("Ropa: JSON no válido");
  }
  const { items, exportDate } = pack;
  check(Array.isArray(items) && items.length === 56 && !base.items.some(p => p.area === "ropa"));
  check(/^\d{4}-\d\d-\d\d$/.test(exportDate) && Number.isFinite(Date.parse(exportDate)) &&
    new Date(exportDate).toISOString().startsWith(exportDate));
  assertWhitelist({ updatedAt: exportDate, items });
  const ids = new Set(base.items.map(p => p.id));
  const slugs = new Set(base.items.map(p => p.slug));
  const variants = new Set(base.items.flatMap(p => p.variants.map(v => v.id)));
  const remaining = { ...counts };
  const seen = new Set();
  for (const p of items) {
    check(p.area === "ropa" && p.category === "Ropa deportiva" && text(p.id) && !ids.has(p.id));
    check(text(p.name) && typeof p.brand === "string" && typeof p.description === "string");
    check(text(p.slug) && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(p.slug) && !slugs.has(p.slug));
    check(photos.includes(p.imageUrl));
    const kind = p.imageUrl.split("/").at(-1).split("-")[0];
    check(--remaining[kind] >= 0);
    seen.add(p.imageUrl);
    ids.add(p.id);
    slugs.add(p.slug);
    check(Array.isArray(p.variants) && p.variants.length === 1);
    const v = p.variants[0];
    check(text(v.id) && !variants.has(v.id) && text(v.label) && Number.isFinite(v.price) && v.price > 0);
    check(["disponible", "pocas", "agotado"].includes(v.availability));
    check(v.attributes && typeof v.attributes === "object" && !Array.isArray(v.attributes) &&
      Object.entries(v.attributes).every(([k, value]) => /^(color|talla|size)$/i.test(k) && text(value)));
    variants.add(v.id);
  }
  check(seen.size === 25 && Object.values(remaining).every(n => n === 0));
  return { ...base, items: [...base.items, ...items],
    ropaSelection: { source: "build", exportDate, ids: items.map(p => p.id) } };
}
