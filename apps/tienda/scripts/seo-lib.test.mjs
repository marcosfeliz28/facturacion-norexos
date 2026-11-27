import { describe, expect, it } from "vitest";
import { isIndexable, robotsMeta, robotsTxt, sitemapXml } from "./seo-lib.mjs";

const catalog = {
  updatedAt: "2026-11-26T21:46:07.657Z",
  items: [
    { slug: "labial-rojo-1a", variants: [{ id: "v-secreto-1" }] },
    { slug: "whey-2b", variants: [{ id: "v-secreto-2" }] },
  ],
};

describe("sitemap", () => {
  it("con URL lista /, áreas y fichas con lastmod = updatedAt", () => {
    const x = sitemapXml(catalog, "https://tienda.test/");
    for (const p of ["/", "/maquillaje", "/suplementos", "/fajas-tenis", "/p/labial-rojo-1a", "/p/whey-2b"])
      expect(x).toContain(`<loc>https://tienda.test${p}</loc><lastmod>2026-11-26T21:46:07.657Z</lastmod>`);
    expect(x?.match(/<url>/g)).toHaveLength(6);
    expect(x).not.toMatch(/sku|v-secreto/i);
  });
  it("sin URL (o inválida) no genera sitemap", () => {
    expect(sitemapXml(catalog, undefined)).toBeNull();
    expect(sitemapXml(catalog, "")).toBeNull();
    expect(sitemapXml(catalog, "tienda.test")).toBeNull();
  });
});

describe("robots", () => {
  it("INDEXABLE=0 cierra todo", () => {
    expect(robotsTxt("0", "https://tienda.test")).toBe("User-agent: *\nDisallow: /\n");
    expect(robotsTxt(undefined, "https://tienda.test")).toContain("Disallow: /\n");
  });
  it("INDEXABLE=1 con URL permite y apunta al sitemap", () => {
    const r = robotsTxt("1", "https://tienda.test/");
    expect(r).toContain("Allow: /");
    expect(r).toContain("Sitemap: https://tienda.test/sitemap.xml");
  });
  it("INDEXABLE=1 sin URL sigue en Disallow", () => {
    expect(robotsTxt("1", undefined)).toBe("User-agent: *\nDisallow: /\n");
    expect(isIndexable("1", "")).toBe(false);
    expect(robotsMeta(false)).toContain("noindex");
    expect(robotsMeta(isIndexable("1", "https://t.test"))).toContain("index,follow");
  });
});
