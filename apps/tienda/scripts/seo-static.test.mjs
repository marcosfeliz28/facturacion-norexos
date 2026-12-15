import { it, expect } from "vitest";
import { isIndexable } from "./robots";

it("permite la tienda pública y protege validación y previews", () => {
  expect(isIndexable("0", "macgen-tienda")).toBe(true);
  expect(isIndexable("1", "macgen-validacion")).toBe(false);
  expect(isIndexable("1", "macgen-tienda", "true")).toBe(false);
  expect(isIndexable("1")).toBe(true);
  expect(isIndexable("0")).toBe(false);
});

import { pagesFor, pageHtml, sitemap } from "./create-spa-fallbacks.mjs";
import { readFileSync } from "node:fs";
import { robotsMeta } from "./robots";

const item = {name: "Base <rosa> & sol", area:"maquillaje", slug:"base-rosa-888", description:'Color "claro"'};
const pages = pagesFor([item]);
const template = readFileSync(new URL("../index.html", import.meta.url), "utf8");
const render = (path, open = true) => pageHtml(template.replace("<!--ROBOTS-->",robotsMeta(open)), path, pages.get(path),open);

it("genera enlaces y metadatos sin inyectar etiquetas del catálogo", () => {
  expect(render("maquillaje")).toContain('<a href="/p/base-rosa-888">Base &lt;rosa&gt; &amp; sol</a>');
  expect(render("p/base-rosa-888")).toContain('content="Color &quot;claro&quot;"');
  expect(render("p/base-rosa-888")).toContain('rel="canonical" href="https://macgen.store/p/base-rosa-888"');
  expect(() => pagesFor([{...item,slug:"../escape"}])).toThrow();
  expect(() => pagesFor([item,item])).toThrow();
});

it("mantiene las rutas privadas y los alias fuera del sitemap", () => {
  const map = sitemap(pages,true);
  for (const path of ["cart","carrito","mi-espacio","cotizacion/maquillaje","buscar","pages/contacto"]) {
    expect(render(path)).toContain('data-public="1" content="noindex,nofollow"');
    expect(map).not.toContain("/"+path+"</loc>");
  }
  for (const path of ["", "contacto","nosotros","privacidad","terminos","envios","devoluciones","p/base-rosa-888"]) {
    expect(map).toContain("<loc>https://macgen.store/"+path+"</loc>");
    expect(render(path,false)).toContain('data-public="0" content="noindex,nofollow"');
    expect(render(path,false)).not.toContain('rel="canonical"');
  }
  expect(sitemap(pages,false)).not.toContain("<loc>");
});
