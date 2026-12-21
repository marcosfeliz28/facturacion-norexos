import { describe, expect, it } from "vitest";
import { productMetaDescription as clientDescription } from "../src/seo";
import { headFor, injectHead, productMetaDescription, sitemapPaths, sitemapXml } from "./seo-static.mjs";

const catalog = {
  items: [
    { slug: "labial-rojo-1", name: "Labial \"Rojo\" <Mate> & Brillo", brand: "Nexora", category: "Labiales", area: "maquillaje", imageUrl: "/products/fotos/labial.webp", variants: [{ price: 450 }] },
    { slug: "whey-2", name: "Whey", brand: "Dymatize", category: "Proteínas", area: "suplementos", imageUrl: null, variants: [{ price: 3200 }] },
  ],
};
const html = `<!doctype html><html><head><title>MACGEN</title>\n<meta name="description" content="Maquillaje, suplementos, fajas y tenis." />\n<meta name="robots" content="noindex,nofollow" />\n</head><body></body></html>`;

describe("sitemap con fichas", () => {
  it("incluye portada, áreas, especiales y cada ficha; nunca carrito, cotización ni búsqueda", () => {
    const paths = sitemapPaths(catalog);
    expect(paths).toEqual(["/", "/maquillaje", "/suplementos", "/fajas-tenis", "/ropa", "/especiales", "/marcas", "/marca/dymatize", "/p/labial-rojo-1", "/p/whey-2"]);
    const xml = sitemapXml(paths, undefined);
    expect(xml).toContain("<loc>https://macgen.store/p/whey-2</loc>");
    expect(xml).not.toMatch(/carrito|cotizacion|buscar|mi-espacio/);
  });
  it("usa VITE_SITE_URL si es válido y no repite fichas", () => {
    const paths = sitemapPaths({ items: [...catalog.items, catalog.items[0]] });
    expect(paths.filter(p => p === "/p/labial-rojo-1")).toHaveLength(1);
    expect(sitemapXml(paths, "https://prueba.test/")).toContain("<loc>https://prueba.test/</loc>");
  });
});

describe("head estático por ruta", () => {
  it("ficha: título, descripción sin precio, canonical y og:image absolutos, HTML escapado", () => {
    const out = injectHead(html, headFor("p/labial-rojo-1", catalog), undefined);
    expect(out).toContain("<title>Labial &quot;Rojo&quot; &lt;Mate&gt; &amp; Brillo | Maquillaje | MACGEN</title>");
    expect(out).toContain('<link rel="canonical" href="https://macgen.store/p/labial-rojo-1" />');
    expect(out).toContain('<meta property="og:image" content="https://macgen.store/products/fotos/labial.webp" />');
    expect(out).not.toMatch(/Nexora|450|RD\$/);
    expect(out).toContain('content="noindex,nofollow"');
    expect(out.match(/<meta name="description"/g)).toHaveLength(1);
  });
  it("ficha sin foto no lleva og:image; área y especiales tienen su head; carrito no", () => {
    expect(injectHead(html, headFor("p/whey-2", catalog))).not.toContain("og:image");
    expect(injectHead(html, headFor("suplementos", catalog))).toContain("<title>Suplementos | MACGEN</title>");
    expect(injectHead(html, headFor("especiales", catalog))).toContain("https://macgen.store/especiales");
    expect(headFor("carrito", catalog)).toBeNull();
    expect(headFor("p/no-existe", catalog)).toBeNull();
    expect(injectHead(html, null)).toBe(html);
  });
  it("falla fuerte si el index.html cambia de forma", () => {
    expect(() => injectHead("<html><head></head></html>", headFor("ropa", catalog))).toThrow();
  });
  it("la descripción es la misma que pone la app en el navegador", () => {
    for (const p of catalog.items) expect(productMetaDescription(p)).toBe(clientDescription(p));
  });
});
