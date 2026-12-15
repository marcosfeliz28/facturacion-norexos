import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const entry = fileURLToPath(import.meta.url);
const origin = "https://macgen.store";
const areas = {maquillaje: "Maquillaje", suplementos: "Suplementos", "fajas-tenis": "Fajas y tenis"};
const info = {
  especiales: "Especiales", contacto: "Contacto", nosotros: "Quiénes somos",
  privacidad: "Privacidad", terminos: "Condiciones de uso", envios: "Envíos", devoluciones: "Devoluciones",
};
const escape = value => String(value).replaceAll("&", "&amp;").replaceAll("<", "&lt;")
  .replaceAll(">", "&gt;").replaceAll('"', "&quot;").replaceAll("'", "&#39;");
const link = (route, label) => `<a href="/${route}">${escape(label)}</a>`;
const areaNav = Object.entries(areas).map(([route,title])=>link(route,title)).join(" · ");
const nav = `<nav>${link("", "Inicio")} · ${areaNav} · ${link("contacto","Contacto")} · ${link("carrito","Caja")}</nav>`;
const store = "Plaza Lope de Vega, Santo Domingo. Consulta con MACGEN la disponibilidad, el importe y la entrega antes de confirmar.";
const fallback = (title, description, extra) =>
  `<noscript><main class="mg-section">${nav}<h1>${escape(title)}</h1><p>${escape(description)}</p>${extra}<p>Activa JavaScript para elegir variantes, consultar disponibilidad y preparar tu cotización por WhatsApp.</p></main></noscript>`;

export function pagesFor(items) {
  const pages = new Map();
  const add = (route, title, description = store, extra = "", visible = true) =>
    pages.set(route, {title, description, extra, visible});
  add("", "MACGEN en Santo Domingo", "Maquillaje, suplementos, fajas y tenis en Plaza Lope de Vega. Explora los productos y solicita tu cotización por WhatsApp.",
    Object.entries(info).map(([route,title])=>link(route,title)).join(" · "));
  for (const [route,label] of Object.entries(info)) add(route, label, label + " de MACGEN. " + store);
  for (const [route,label] of Object.entries(areas)) {
    const links = items.filter(p=>p.area === route).map(p=>`<li>${link("p/"+p.slug,p.name)}</li>`);
    add(route, label + " en Santo Domingo", "Explora el catálogo de " + label.toLowerCase() + " de MACGEN y solicita una cotización por WhatsApp.", "<ul>"+links.join("")+"</ul>");
    add("cotizacion/"+route,"Cotización de "+label,store,"",false);
  }
  for (const item of items) {
    if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(item.slug) || typeof item.slug !== "string" || pages.has("p/"+item.slug))
      throw new Error("Ruta de producto no válida o duplicada");
    const description = item.description?.trim() || item.name + " en MACGEN. Consulta precios y disponibilidad en Santo Domingo.";
    add("p/"+item.slug, item.name, description,
      Object.hasOwn(areas,item.area) ? link(item.area,areas[item.area]) : "");
  }
  for (const [route,label] of Object.entries({carrito:"Caja",cart:"Caja",buscar:"Buscar","mi-espacio":"Mi espacio","pages/contacto":"Contacto"}))
    add(route,label,store,route === "cart" ? link("carrito","Ir a Caja") : "",false);
  return pages;
}

export function pageHtml(index, path, page, indexable) {
  const allow = page.visible && indexable;
  const canonical = allow ? `<link rel="canonical" href="${origin}/${path}" />` : "";
  return index
    .replace(/<title>.*?<\/title>/, () => `<title>${escape(page.title)} | MACGEN</title>`)
    .replace(/<meta name="description"[^>]*>/, () => `<meta name="description" content="${escape(page.description)}" />`)
    .replace(/<meta name="robots"[^>]*>/, () => `<meta name="robots" data-public="${Number(indexable)}" content="${allow ? "index,follow" : "noindex,nofollow"}" />${canonical}`)
    .replace(/<noscript>[\s\S]*?<\/noscript>/, () => fallback(page.title,page.description,page.extra));
}

export function sitemap(pages,indexable) {
  const entries = [...pages].filter(([,page])=>page.visible && indexable)
    .map(([path])=>`  <url><loc>${origin}/${path}</loc></url>`).join("\n");
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${entries}\n</urlset>\n`;
}

if (process.argv[1] && resolve(process.argv[1]) === entry) {
  const dist = join(dirname(entry), "..", "dist");
  const index = await readFile(join(dist,"index.html"),"utf8");
  const indexable = index.includes('name="robots" content="index,follow"');
  const catalog = JSON.parse(await readFile(join(dist,"catalog.json"),"utf8"));
  const pages = pagesFor(catalog.items);
  for (const [path,page] of pages) {
    const dir = join(dist,path);
    await mkdir(dir,{recursive:true});
    await writeFile(join(dir,"index.html"),pageHtml(index,path,page,indexable));
  }
  await writeFile(join(dist,"sitemap.xml"),sitemap(pages,indexable));
  await writeFile(join(dist,"404.html"),`<!doctype html><html lang="es"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex,nofollow"><title>Página no encontrada | MACGEN</title><style>body{font:1rem/1.7 system-ui;background:#f7f4ef;color:#261735;margin:10vh auto;width:min(88%,42rem)}a{display:inline-block;padding:12px 4px;color:#55209c}</style><main><b>MACGEN · 404</b><h1>Página no encontrada</h1><p>Comprueba el enlace o vuelve a explorar nuestro catálogo.</p>${nav}</main></html>`);
  console.log(`Generated ${pages.size} static SPA entry points. Indexable: ${indexable}`);
}
