#!/usr/bin/env node
// Levantamiento de fotos de productos (solo lectura).
//
// Cruza los productos activos del sistema con los archivos de
// apps/web/public/products/fotos y escribe docs/fotos/ESTADO.md y
// docs/fotos/sin_foto.csv. Solo hace GET: no cambia nada en el sistema.
//
// Uso: python3 docs/coordinacion/claude-nube/entrar.py   (deja el token en /tmp/nexora_tok)
//      node scripts/fotos-estado.mjs
// NEXORA_API cambia el servidor (por defecto el de la tienda).
import { readFileSync, readdirSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const raiz = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const CARPETA = "apps/web/public/products/fotos";
const PREFIJO = "/products/fotos/";

/** Imágenes de la carpeta y sus subcarpetas, con ruta relativa («fajas/x.webp»). */
export function listarFotos(carpeta) {
  return readdirSync(carpeta, { recursive: true })
    .map((a) => String(a).replaceAll("\\", "/"))
    .filter((a) => /\.(webp|jpe?g|png)$/i.test(a));
}

/** Cruza productos activos con los archivos de foto del repositorio. */
export function estadoFotos({ productos, archivos }) {
  const hay = new Set(archivos);
  const categorias = new Map();
  const sinFoto = [];
  const sinArchivo = [];
  const usados = new Set();
  for (const p of productos) {
    const categoria = p.category?.name ?? "(sin categoría)";
    const c = categorias.get(categoria) ?? { categoria, total: 0, conFoto: 0 };
    categorias.set(categoria, c);
    c.total++;
    const fila = { sku: p.sku ?? "", nombre: p.name ?? "", categoria };
    if (!p.imageUrl) {
      sinFoto.push(fila);
      continue;
    }
    c.conFoto++;
    // Solo se comprueban las fotos servidas por la propia web.
    if (p.imageUrl.startsWith(PREFIJO)) {
      const archivo = p.imageUrl.slice(PREFIJO.length);
      usados.add(archivo);
      if (!hay.has(archivo)) sinArchivo.push({ ...fila, imageUrl: p.imageUrl });
    }
  }
  const orden = (a, b) =>
    a.categoria.localeCompare(b.categoria, "es") ||
    a.nombre.localeCompare(b.nombre, "es");
  return {
    porCategoria: [...categorias.values()].sort((a, b) => b.total - a.total),
    sinFoto: sinFoto.sort(orden),
    sinArchivo: sinArchivo.sort(orden),
    sinUsar: archivos.filter((a) => !usados.has(a)).sort(),
  };
}

const celda = (v) => (/[",\n]/.test(v) ? `"${v.replaceAll('"', '""')}"` : v);

export function csvSinFoto(estado) {
  return (
    [
      "categoria,sku,nombre",
      ...estado.sinFoto.map((f) =>
        [f.categoria, f.sku, f.nombre].map(celda).join(","),
      ),
    ].join("\n") + "\n"
  );
}

export function informe(estado, fechaUtc) {
  const total = estado.porCategoria.reduce((s, c) => s + c.total, 0);
  const conFoto = estado.porCategoria.reduce((s, c) => s + c.conFoto, 0);
  const lineas = [
    "# Estado de las fotos de productos",
    "",
    `Generado por \`node scripts/fotos-estado.mjs\` (solo lectura) el ${fechaUtc} UTC. No editar a mano: se vuelve a generar.`,
    "",
    `**${conFoto} de ${total} productos activos tienen foto.** Lista de los que faltan: \`sin_foto.csv\`.`,
    "",
    "| Categoría | Con foto | Activos | Faltan |",
    "|---|---|---|---|",
    ...estado.porCategoria.map(
      (c) =>
        `| ${c.categoria} | ${c.conFoto} | ${c.total} | ${c.total - c.conFoto} |`,
    ),
    `| **Total** | **${conFoto}** | **${total}** | **${total - conFoto}** |`,
    "",
    "## Foto asignada sin archivo en el repositorio",
    "",
    estado.sinArchivo.length
      ? estado.sinArchivo
          .map((f) => `- ${f.sku} ${f.nombre} → \`${f.imageUrl}\``)
          .join("\n")
      : "Ninguna.",
    "",
    `## Archivos sin usar en \`${CARPETA}\` (${estado.sinUsar.length})`,
    "",
    "Versiones viejas o retenidas; no se muestran en la tienda.",
    "",
    estado.sinUsar.length
      ? estado.sinUsar.map((a) => `\`${a}\``).join(" ")
      : "Ninguno.",
    "",
  ];
  return lineas.join("\n");
}

async function leerProductos(api, token) {
  const productos = [];
  for (let page = 1; ; page++) {
    const r = await fetch(`${api}/products?limit=200&page=${page}`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (!r.ok)
      throw new Error(
        `GET /products: ${r.status} (¿token vencido? corre entrar.py)`,
      );
    const j = await r.json();
    productos.push(...j.items);
    if (!j.items.length || productos.length >= j.total) return productos;
  }
}

async function main() {
  const api =
    process.env.NEXORA_API || "https://nexora-pos-web.onrender.com/api";
  const token = readFileSync("/tmp/nexora_tok", "utf8").trim();
  const productos = await leerProductos(api, token);
  const archivos = listarFotos(join(raiz, CARPETA));
  const estado = estadoFotos({ productos, archivos });
  const fecha = new Date().toISOString().slice(0, 16).replace("T", " ");
  writeFileSync(join(raiz, "docs/fotos/ESTADO.md"), informe(estado, fecha));
  writeFileSync(join(raiz, "docs/fotos/sin_foto.csv"), csvSinFoto(estado));
  for (const c of estado.porCategoria)
    console.log(`${c.categoria}: ${c.conFoto}/${c.total}`);
  console.log(
    `Sin archivo: ${estado.sinArchivo.length} · sin usar: ${estado.sinUsar.length}`,
  );
}

if (
  process.argv[1] &&
  resolve(process.argv[1]) === fileURLToPath(import.meta.url)
)
  await main();
