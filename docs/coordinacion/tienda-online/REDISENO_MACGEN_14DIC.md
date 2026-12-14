# Rediseño visual MACGEN (orden de Marcos, 14-dic-2026)

Rama: `claude/macgen-rediseno` (desde `nexora-cloud`). Solo visual en `apps/tienda`. No se mezcla ni se despliega desde esta sesión.

## Intocables (lógica de compra, datos y rutas)
No se cambia ni una línea de estos archivos:
- `src/cart.ts` (carrito por área, cantidades, límites, totales, localStorage)
- `src/whatsapp.ts`, `src/orders.ts`, `src/config.ts` (mensaje, números y envío por WhatsApp)
- `src/revalidate.ts` (precio vigente, agotados) · `src/format.ts` (`formatRD`)
- `src/api.ts`, `src/catalog-live.ts`, `src/mock.ts`, `public/catalog.json`, `public/products/**` (catálogo y fotos)
- `src/router.tsx`, `src/catalogView.ts`, `src/seo.ts`, `public/sitemap.xml`, `scripts/**`, `vite.config.ts` (rutas, URLs, filtros, SEO)
- `src/types.ts`, `src/limits.ts`, `src/existencias.ts`, `src/avisos.ts`, `src/AvisoReposicion.tsx`, `src/accounts.ts`, `src/cuenta.tsx`, `src/mi-espacio.tsx`
- Todo `*.test.*`: deben seguir pasando sin cambios.

## Tocable solo en presentación
`src/styles.css`, `index.html` (fuentes), y el marcado (clases, orden, textos decorativos) de `App.tsx`, `pages.tsx`, `SelectionStage.tsx`, `DetailPhoto.tsx`.
En esos archivos NO se cambian: manejadores (`add`, `select`, `onAdd`, `send`, `changeQty`, `removeLine`, `clearAreaCart`, `removeFromSelection`), condiciones de agotado/opción, validación del formulario, destinos de enlaces (`/carrito`, `/cotizacion/<área>`, `/p/<slug>`, `/<área>`), ni textos que confirman el pedido.

## Notas
- `displayBrand`/`brandLine` no existen en `src/format.ts` de `nexora-cloud`; la marca visible ya es MACGEN en el código actual.
- No hay reseñas reales en el repo: la sección queda oculta hasta que Marcos las entregue.
- No hay fotos de campaña ni del local: lista de tomas en la propuesta.
