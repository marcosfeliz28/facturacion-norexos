// Cuenta pruebas por área (primera parte del identificador de área) a partir de resultados.jsonl.
import { readFileSync } from "node:fs";
import { RESULTS } from "./lib.mjs";
const rows = readFileSync(RESULTS, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l));
const by = {};
for (const r of rows) {
  const k = r.area.replace(/-(1440|390)$/, "").replace(/^flujo-.*/, "flujos").replace(/^variantes.*/, "flujos");
  by[k] ??= { total: 0, ok: 0, falla: 0 };
  by[k].total++; r.ok ? by[k].ok++ : by[k].falla++;
}
console.table(by);
console.log("TOTAL", rows.length, "OK", rows.filter((r) => r.ok).length, "FALLA", rows.filter((r) => !r.ok).length);
