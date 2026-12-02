import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { AREA_LABEL as TYPES_LABEL } from "../src/types";
import { isIndexable, robotsMeta, robotsTxt } from "./robots";
import {
  AREA_LABEL, HOME_HEAD, buildSitemap, escapeHtml, normalizeSiteUrl, productJsonLd,
  renderHomeHtml, renderProductHtml, safeJson,
} from "./seo-lib.mjs";

const variant = (availability, price = 1500.5, id = "v1") => ({ id, label: "Único", attributes: {}, price, availability });
const prod = (over = {}) => ({
  id: "p1", slug: "labial-rojo-abc123", name: "Labial Rojo", brand: "Maybelline", description: "",
  area: "maquillaje", category: "Labiales", imageUrl: "/products/fotos/x.webp", variants: [variant("disponible")], ...over,
});
const template = `<!doctype html><html><head><title>MACGEN | x</title>
<meta name="description" content="x" />
<meta name="robots" content="noindex,nofollow" />
</head><body><div id="root"></div></body></html>`;

describe("JSON-LD de producto", () => {
  it("Product + Offer en DOP con disponibilidad según el catálogo", () => {
    const ld = productJsonLd(prod({ variants: [variant("disponible", 10, "a"), variant("pocas", 20, "b"), variant("agotado", 30, "c")] }), "https://t.test");
    expect(ld["@type"]).toBe("Product");
    expect(ld.offers.map((o) => o.availability)).toEqual([
      "https://schema.org/InStock", "https://schema.org/LimitedAvailability", "https://schema.org/OutOfStock",
    ]);
    expect(ld.offers.every((o) => o.priceCurrency === "DOP")).toBe(true);
    expect(ld.offers[0].price).toBe("10.00");
    expect(ld.url).toBe("https://t.test/p/labial-rojo-abc123");
    expect(ld.image).toBe("https://t.test/products/fotos/x.webp");
  });
  it("sin base no inventa dominio; sin marca real no publica brand", () => {
    const ld = productJsonLd(prod({ brand: "Nexora", imageUrl: null }));
    expect(ld.url).toBeUndefined();
    expect(ld.image).toBeUndefined();
    expect(ld.brand).toBeUndefined();
    expect(productJsonLd(prod({ brand: "" })).brand).toBeUndefined();
    expect(productJsonLd(prod()).brand).toEqual({ "@type": "Brand", name: "Maybelline" });
  });
  it("el HTML no trae frases prohibidas ni WhatsApp", () => {
    const html = renderProductHtml(template, prod(), "https://t.test");
    expect(html).not.toMatch(/original|envío seguro|compra segura|protección de datos|garantizad|whatsapp|wa\.me/i);
  });
  it("las etiquetas de área coinciden con la app", () => expect(AREA_LABEL).toEqual(TYPES_LABEL));
});

describe("escape de HTML", () => {
  it("nombres con comillas y < no rompen atributos, título ni JSON-LD", () => {
    const name = `Crema "Pro" <b>&</b> $& </script><script>alert(1)</script>`;
    const html = renderProductHtml(template, prod({ name }), "https://t.test");
    expect(html).not.toContain("<script>alert(1)");
    expect(html).not.toContain("</script><script>");
    expect(html).toContain("<title>Crema &quot;Pro&quot; &lt;b&gt;&amp;&lt;/b&gt; $&amp; &lt;/script&gt;");
    const m = /<script id="ld-json" type="application\/ld\+json">([\s\S]*?)<\/script>/.exec(html);
    expect(JSON.parse(m[1]).name).toBe(name);
    expect(html.match(/<meta name="description"/g)).toHaveLength(1);
    expect(html.match(/<link rel="canonical"/g)).toHaveLength(1);
    expect(html).toContain('<meta name="robots" content="noindex,nofollow" />');
  });
  it("escapeHtml y safeJson", () => {
    expect(escapeHtml(`<a href="x">'&`)).toBe("&lt;a href=&quot;x&quot;&gt;&#39;&amp;");
    expect(safeJson({ a: "</script>" + String.fromCharCode(0x2028) })).toBe(String.raw`{"a":"\u003c/script\u003e\u2028"}`);
  });
  it("sin SITE_URL no hay canónica ni og:url", () => {
    const html = renderProductHtml(template, prod(), "");
    expect(html).not.toContain("canonical");
    expect(html).not.toContain("og:url");
    expect(html).toContain('property="og:title"');
  });
  it("reemplaza og/canónica/ld-json previos sin duplicar", () => {
    const once = renderProductHtml(template, prod(), "https://t.test");
    const twice = renderProductHtml(once, prod(), "https://t.test");
    expect(twice.match(/id="ld-json"/g)).toHaveLength(1);
    expect(twice.match(/og:title/g)).toHaveLength(1);
  });
});

describe("home", () => {
  it("usa MACGEN y coincide con index.html fuente", () => {
    const html = renderHomeHtml(template);
    expect(html).toContain(`<title>${HOME_HEAD.title}</title>`);
    expect(html).not.toContain("canonical");
    const src = readFileSync(new URL("../index.html", import.meta.url), "utf8");
    expect(src).toContain(`<title>${HOME_HEAD.title}</title>`);
    expect(src).toContain(`content="${HOME_HEAD.description}"`);
    expect(HOME_HEAD.title).toContain("MACGEN");
  });
});

describe("sitemap", () => {
  const items = [
    prod(),
    prod({ slug: "agotado-1", variants: [variant("agotado")] }),
    prod({ slug: "sin-variantes", variants: [] }),
    prod({ slug: "pocas-1", variants: [variant("agotado"), variant("pocas")] }),
  ];
  it("incluye home y productos con existencia; excluye agotados; respeta SITE_URL", () => {
    const xml = buildSitemap(items, "https://t.test/", "2026-11-29T17:34:22.329Z");
    expect(xml).toContain("<loc>https://t.test/</loc>");
    expect(xml).toContain("<loc>https://t.test/p/labial-rojo-abc123</loc>");
    expect(xml).toContain("<loc>https://t.test/p/pocas-1</loc>");
    expect(xml).not.toContain("agotado-1");
    expect(xml).not.toContain("sin-variantes");
    expect(xml).toContain("<lastmod>2026-11-29</lastmod>");
    expect(xml.match(/<url>/g)).toHaveLength(3);
  });
  it("sin origen válido no genera nada", () => {
    expect(() => buildSitemap(items, "")).toThrow();
    expect(() => buildSitemap(items, "tienda.example.com")).toThrow();
    expect(normalizeSiteUrl("https://a.test///")).toBe("https://a.test");
    expect(normalizeSiteUrl(undefined)).toBeUndefined();
  });
});

describe("robots", () => {
  it("cerrado salvo VITE_INDEXABLE=1", () => {
    expect(isIndexable(undefined)).toBe(false);
    expect(isIndexable("0")).toBe(false);
    expect(isIndexable("1")).toBe(true);
    expect(robotsTxt(false, "https://t.test")).toBe("User-agent: *\nDisallow: /\n");
    expect(robotsMeta(false)).toContain("noindex");
  });
  it("abierto: permite todo y añade Sitemap solo con SITE_URL", () => {
    expect(robotsTxt(true, "https://t.test/")).toContain("Allow: /\n");
    expect(robotsTxt(true, "https://t.test/")).toContain("Sitemap: https://t.test/sitemap.xml\n");
    expect(robotsTxt(true)).not.toContain("Sitemap");
    expect(robotsTxt(true, "dominio-falso")).not.toContain("Sitemap");
  });
});
