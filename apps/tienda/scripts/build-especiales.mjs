#!/usr/bin/env node
// Genera public/especiales/*.webp y public/especiales/especiales.json desde la carpeta `incoming/`.
//   node scripts/build-especiales.mjs [--incoming DIR] [--out DIR] [--catalog FILE] [--quitar ID]... [--dry-run]
// Ver scripts/ESPECIALES.md. No escribe nada si algo no valida.
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { construirEspeciales } from "./especiales-lib.mjs";

const aqui = dirname(fileURLToPath(import.meta.url));
const raiz = join(aqui, "..");
const args = process.argv.slice(2);
const valor = (flag) => (args.includes(flag) ? args[args.indexOf(flag) + 1] : undefined);
const quitar = args.flatMap((a, i) => (a === "--quitar" && args[i + 1] ? [args[i + 1]] : []));

const r = await construirEspeciales({
  incoming: resolve(valor("--incoming") ?? join(raiz, "incoming")),
  out: resolve(valor("--out") ?? join(raiz, "public", "especiales")),
  catalogPath: resolve(valor("--catalog") ?? join(raiz, "public", "catalog.json")),
  quitar,
  dryRun: args.includes("--dry-run"),
});

for (const a of r.avisos) console.warn(`AVISO ${a}`);
if (!r.ok) {
  for (const e of r.errores) console.error(`ERROR ${e}`);
  console.error(`\nNo se escribió nada (${r.errores.length} problema${r.errores.length === 1 ? "" : "s"}). Corrige y vuelve a correr.`);
  process.exit(1);
}
console.log(args.includes("--dry-run") ? "Todo valida (simulacro, no se escribió nada)." : `Listo: ${r.escritos.join(", ") || "sin cambios"}.`);
console.log(`Especiales publicados: ${r.especiales.length}.`);
