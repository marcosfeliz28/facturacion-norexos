// API falsa del catálogo público para pruebas de red. Uso: node fake-api.mjs  (puerto QA_API_PORT, por defecto 4180)
// Control: GET /__mode/<ok|503|429|500|slow|hang|corrupt|empty|obj|html|badshape|big>  y GET /__hits
// Sirve el catalog.json real + 4 productos sintéticos con varias variantes (el catálogo real no trae ninguno).
import http from "node:http";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
const here = dirname(fileURLToPath(import.meta.url));
const real = JSON.parse(readFileSync(join(here, "../../public/catalog.json"), "utf8"));
const mk = (id, slug, name, area, category, variants) => ({ id, slug, name, brand: "QA", description: "Producto sintético de QA", area, category, imageUrl: null, variants });
const v = (id, label, price, availability = "disponible", attributes = {}) => ({ id, label, price, availability, attributes });
export const SENTINEL_PRICE = 123456.78;
const synthetic = [
  mk("qa-multi-1", "qa-multi-maquillaje-aaaaaa", "QA Labial multitono", "maquillaje", "Maquillaje", [v("qa-m1a", "Rojo", SENTINEL_PRICE, "disponible", { tono: "Rojo" }), v("qa-m1b", "Nude", 500, "pocas", { tono: "Nude" }), v("qa-m1c", "Negro", 700, "agotado")]),
  mk("qa-multi-2", "qa-multi-suplementos-bbbbbb", "QA Proteína sabores", "suplementos", "Suplementos", [v("qa-s1a", "Vainilla", 2500), v("qa-s1b", "Chocolate", 2600)]),
  mk("qa-multi-3", "qa-multi-tenis-cccccc", "QA Tenis tallas", "fajas-tenis", "Tenis", [v("qa-t1a", "Talla 8", 4000), v("qa-t1b", "Talla 9", 4100, "pocas")]),
  mk("qa-multi-4", "qa-multi-faja-dddddd", "QA Faja tallas", "fajas-tenis", "Fajas", [v("qa-f1a", "M", 1500), v("qa-f1b", "L", 1500)]),
];
const live = { updatedAt: new Date().toISOString(), items: [...synthetic, ...real.items] };
let mode = "ok"; let hits = 0;
const cors = { "access-control-allow-origin": "*", "access-control-allow-headers": "*" };
http.createServer((req, res) => {
  const u = new URL(req.url, "http://x");
  if (u.pathname.startsWith("/__mode/")) { mode = u.pathname.split("/")[2]; hits = 0; res.writeHead(200, cors); return res.end(mode); }
  if (u.pathname === "/__hits") { res.writeHead(200, cors); return res.end(String(hits)); }
  if (req.method === "OPTIONS") { res.writeHead(204, cors); return res.end(); }
  if (u.pathname !== "/api/public/catalog") { res.writeHead(404, cors); return res.end("no"); }
  hits++;
  const json = { ...cors, "content-type": "application/json" };
  switch (mode) {
    case "503": res.writeHead(503, { ...json, "retry-after": "30" }); return res.end('{"error":"mantenimiento"}');
    case "429": res.writeHead(429, { ...json, "retry-after": "60" }); return res.end('{"error":"demasiadas"}');
    case "500": res.writeHead(500, json); return res.end("boom");
    case "slow": return setTimeout(() => { res.writeHead(200, json); res.end(JSON.stringify(live)); }, 6000);
    case "hang": return; // nunca responde
    case "corrupt": res.writeHead(200, json); return res.end('{"updatedAt":"2026-11-30T00:00:00Z","items":[{"id":"x"');
    case "empty": res.writeHead(200, json); return res.end("");
    case "obj": res.writeHead(200, json); return res.end("{}");
    case "html": res.writeHead(200, { ...cors, "content-type": "text/html" }); return res.end("<html><body>Bad gateway</body></html>");
    case "badshape": res.writeHead(200, json); return res.end(JSON.stringify({ updatedAt: "ayer", items: [{ id: 1, slug: "X Y", variants: "no" }, null, 5] }));
    case "big": res.writeHead(200, json); return res.end(JSON.stringify({ updatedAt: live.updatedAt, items: [...live.items, ...live.items.map((p) => ({ ...p, id: p.id + "-c", slug: p.slug + "-c" }))] }));
    default: res.writeHead(200, json); return res.end(JSON.stringify(live));
  }
}).listen(Number(process.env.QA_API_PORT || 4180), () => console.log("fake-api listo"));
