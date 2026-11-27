# SEO: qué activar el día del lanzamiento

Hoy la tienda está cerrada a Google: `VITE_INDEXABLE=0`, `robots.txt` con `Disallow: /`, `<meta robots>` noindex y sin `sitemap.xml`.
Todo se enciende solo con variables de entorno del build (Render, `render.tienda.yaml`). No hay que tocar código.

## Pasos

1. Tener el dominio final de la tienda (lo decide Marcos).
2. En Render, servicio `norexos-tienda`, definir:
   - `VITE_SITE_URL` = `https://<dominio-final>` (sin barra final). Sin esta variable NO se abre nada aunque `VITE_INDEXABLE=1`.
   - `VITE_INDEXABLE` = `1`.
3. Redeploy. El build (`npm run build` termina con `scripts/generate-seo.mjs`) genera:
   - `robots.txt`: `Allow: /`, `Disallow: /carrito`, `Disallow: /cotizacion/` y `Sitemap: <VITE_SITE_URL>/sitemap.xml`.
   - `sitemap.xml`: `/`, `/maquillaje`, `/suplementos`, `/fajas-tenis` y cada `/p/<slug>` del catálogo, con `lastmod` = `updatedAt` de `catalog.json`.
   - `<meta robots>` index,follow, y por página: title, description, canonical, Open Graph y JSON-LD Product/Offer (DOP) en las fichas.
4. Verificar en producción: `/robots.txt`, `/sitemap.xml`, y una ficha (ver canonical, og:image y el bloque `application/ld+json`).
5. Search Console: añadir la propiedad del dominio, verificarla (DNS o etiqueta), y enviar `https://<dominio>/sitemap.xml`.
6. Opcional: probar una ficha con la prueba de resultados enriquecidos de Google.

## Notas

- Cuando cambie el catálogo, el sitemap se regenera en cada build (no hay sitemap manual).
- Productos sin foto no llevan `og:image`/`image`; sin descripción no llevan `description` en JSON-LD. No se inventa nada, ni rating ni SKU.
- CSP actual (`script-src 'self'`): el JSON-LD (`<script type="application/ld+json">`) es un bloque de datos, no se ejecuta y no lo restringe `script-src`. No hace falta cambiar `render.tienda.yaml`.
- Para volver a cerrar: `VITE_INDEXABLE=0` (o quitar `VITE_SITE_URL`) y redeploy.
