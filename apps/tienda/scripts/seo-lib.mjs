// SEO técnico puro (sin red ni disco). Lo usan el build (scripts/prerender.mjs) y
// la app (src/seo.ts) para que el HTML prerenderizado y el JS nunca se contradigan.
// Solo salen datos del catálogo; nada de textos inventados.

export const SITE_NAME = "MACGEN";

export const AREA_LABEL = {
  maquillaje: "Maquillaje",
  suplementos: "Suplementos",
  "fajas-tenis": "Fajas y tenis",
};

// Marca interna del sistema, no una marca comercial real: no se publica como brand.
const PLACEHOLDER_BRANDS = new Set(["nexora"]);

const AVAILABILITY = {
  disponible: "InStock",
  pocas: "LimitedAvailability",
  agotado: "OutOfStock",
};

export const HOME_HEAD = {
  title: `${SITE_NAME} | Maquillaje, suplementos, fajas y tenis`,
  description: `Catálogo ${SITE_NAME} de maquillaje, suplementos, fajas y tenis. Pide tu cotización en línea.`,
};

/** Origen público sin barra final; undefined si falta o no es http(s). */
export function normalizeSiteUrl(value) {
  const v = String(value ?? "").trim().replace(/\/+$/, "");
  return /^https?:\/\/[^\s/?#]+$/i.test(v) ? v : undefined;
}

export function escapeHtml(value) {
  return String(value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/** JSON seguro para incrustar dentro de <script>: sin </script>, <!-- ni separadores de línea Unicode. */
export function safeJson(obj) {
  return JSON.stringify(obj)
    .replace(/</g, "\\u003c")
    .replace(/>/g, "\\u003e")
    .replace(/&/g, "\\u0026")
    .replace(new RegExp(String.fromCharCode(0x2028), "g"), "\\u2028")
    .replace(new RegExp(String.fromCharCode(0x2029), "g"), "\\u2029");
}

export const isSoldOut = (p) => p.variants.length === 0 || p.variants.every((v) => v.availability === "agotado");

const absolute = (base, path) => (base && path ? `${base}${path.startsWith("/") ? "" : "/"}${path}` : path || "");

export const productPath = (p) => `/p/${encodeURIComponent(p.slug)}`;

function clip(text, max) {
  if (text.length <= max) return text;
  return `${text.slice(0, max - 1).replace(/\s+\S*$/, "")}…`;
}

/** Título, descripción y URL canónica de un producto (solo datos del catálogo). */
export function productHead(p, base = "") {
  const label = AREA_LABEL[p.area] ?? "";
  const where = [p.category, label].filter(Boolean).filter((v, i, a) => a.findIndex((w) => w.toLowerCase() === v.toLowerCase()) === i);
  const description =
    p.description?.trim() ||
    clip(`${p.name}. ${where.length ? `${where.join(", ")} ` : ""}en ${SITE_NAME}. Pide tu cotización en línea.`, 160);
  return {
    title: label ? `${p.name} | ${label} | ${SITE_NAME}` : `${p.name} | ${SITE_NAME}`,
    description,
    canonical: base ? `${base}${productPath(p)}` : "",
    image: p.imageUrl ? absolute(base, p.imageUrl) : "",
  };
}

/** Product schema.org con Offer en DOP; solo campos del contrato. */
export function productJsonLd(p, base = "") {
  const head = productHead(p, base);
  const brand = p.brand?.trim();
  return {
    "@context": "https://schema.org",
    "@type": "Product",
    name: p.name,
    description: head.description,
    ...(brand && !PLACEHOLDER_BRANDS.has(brand.toLowerCase()) ? { brand: { "@type": "Brand", name: brand } } : {}),
    ...(p.category ? { category: p.category } : {}),
    ...(head.image ? { image: head.image } : {}),
    ...(head.canonical ? { url: head.canonical } : {}),
    offers: p.variants.map((v) => ({
      "@type": "Offer",
      name: v.label,
      price: v.price.toFixed(2),
      priceCurrency: "DOP",
      availability: `https://schema.org/${AVAILABILITY[v.availability] ?? "OutOfStock"}`,
      ...(head.canonical ? { url: head.canonical } : {}),
    })),
    ...(p.variants.length ? { sku: p.variants[0].id } : {}),
  };
}

const meta = (attr, key, content) => `<meta ${attr}="${key}" content="${escapeHtml(content)}" />`;

function ogTags({ title, description, type, url, image }) {
  return [
    meta("property", "og:site_name", SITE_NAME),
    meta("property", "og:locale", "es_DO"),
    meta("property", "og:type", type),
    meta("property", "og:title", title),
    meta("property", "og:description", description),
    ...(url ? [meta("property", "og:url", url)] : []),
    ...(image ? [meta("property", "og:image", image)] : []),
  ].join("\n    ");
}

function applyHead(template, { title, description, og, extra = "" }) {
  if (!/<title>[\s\S]*?<\/title>/.test(template) || !/<meta name="description"[^>]*>/.test(template) || !template.includes("</head>")) {
    throw new Error('index.html no tiene <title>, <meta name="description"> o </head>');
  }
  // Funciones de reemplazo: los nombres pueden traer "$&" y otros patrones de String.replace.
  return template
    .replace(/<title>[\s\S]*?<\/title>/, () => `<title>${escapeHtml(title)}</title>`)
    .replace(/<meta name="description"[^>]*>/, () => meta("name", "description", description))
    .replace(/\s*<meta property="og:[^>]*>/g, "")
    .replace(/\s*<link rel="canonical"[^>]*>/g, "")
    .replace(/\s*<script id="ld-json"[\s\S]*?<\/script>/g, "")
    .replace("</head>", () => `  ${og}${extra}\n  </head>`);
}

/** Home: título y descripción reales, sin canónica (esta plantilla también es el respaldo de rutas desconocidas). */
export function renderHomeHtml(template) {
  return applyHead(template, {
    ...HOME_HEAD,
    og: ogTags({ ...HOME_HEAD, type: "website" }),
  });
}

/** Página de producto a partir de la plantilla dist/index.html (conserva el meta robots que ya trae). */
export function renderProductHtml(template, p, base = "") {
  const head = productHead(p, base);
  return applyHead(template, {
    title: head.title,
    description: head.description,
    og: ogTags({ title: head.title, description: head.description, type: "product", url: head.canonical, image: head.image }),
    extra:
      (head.canonical ? `\n    <link rel="canonical" href="${escapeHtml(head.canonical)}" />` : "") +
      `\n    <script id="ld-json" type="application/ld+json">${safeJson(productJsonLd(p, base))}</script>`,
  });
}

/** sitemap.xml con home y productos que no estén agotados. Requiere un origen válido. */
export function buildSitemap(items, siteUrl, updatedAt) {
  const base = normalizeSiteUrl(siteUrl);
  if (!base) throw new Error("buildSitemap necesita un SITE_URL http(s) válido");
  const day = /^\d{4}-\d{2}-\d{2}/.exec(updatedAt ?? "")?.[0];
  const url = (loc, lastmod) =>
    `  <url><loc>${escapeHtml(loc)}</loc>${lastmod ? `<lastmod>${lastmod}</lastmod>` : ""}</url>`;
  const rows = [url(`${base}/`, day)];
  for (const p of items) {
    if (!p.slug || isSoldOut(p)) continue;
    rows.push(url(`${base}${productPath(p)}`, day));
  }
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${rows.join("\n")}\n</urlset>\n`;
}
