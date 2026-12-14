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

## Medición «antes» (14-dic, build local `vite preview`)
Lighthouse no se pudo usar (descarga bloqueada en este entorno). Medido con Playwright: Moto G4, CPU ×4, red 1,6 Mbps / 150 ms, mediana de 3 cargas, LCP y CLS con PerformanceObserver.

| Página | LCP | FCP | CLS | Transferido |
|---|---|---|---|---|
| `/` | 1 692 ms | 1 052 ms | 0 | 709 KB |
| `/suplementos` | 2 292 ms | 1 028 ms | 0 | 356 KB |

El «después» se mide igual (`perf.cjs`, mismo método) para comparar.

## Lighthouse móvil (12.6.0, build local, mismas condiciones)
| Página | Rend. antes → después | Accesib. | Buenas prácticas | LCP antes → después | CLS |
|---|---|---|---|---|---|
| `/` | 91 → 92 (otra corrida: 84; varía) | 100 → 100 | 100 → 100 | 3,4 s → 3,2–4,4 s | 0 → 0,001 |
| `/suplementos` | 92 → 90 | 100 → 100 | 100 → 100 | 3,3 s → 3,5 s | 0 → 0 |

SEO 66 en ambos: la tienda está cerrada a Google a propósito (noindex), no es del rediseño.
Playwright (Moto G4, CPU ×4, 1,6 Mbps, mediana de 3): `/` LCP 1 692 → 1 856 ms, `/suplementos` 2 292 → 2 968 ms. Las fuentes suman ~50 KB.

## Verificación de compra (14-dic)
- `git diff origin/nexora-cloud` en los intocables (cart, whatsapp, orders, config, revalidate, format, api, catalog-live, public/, router, catalogView, seo, apps/api, apps/web): **vacío**.
- Flujo real con clics (ficha → Añadir → carrito → Pedir cotización → datos → WhatsApp), build con número de prueba, antes y después en 390 y 1440: **el enlace de WhatsApp sale idéntico** (mismo texto, totales y número; solo cambia la referencia del pedido).
- 236/236 pruebas, typecheck limpio. Revisión independiente: APTO.

## Pendiente para Marcos
- Selector de 4 colores: sigue (Latón, Salvia, Pizarra, Arcilla). Quitarlo = borrar `<ThemePicker />` en `App.tsx`.
- Fotos: Fajas sobre fondo liso, fachada y pasillo de Plaza Lope de Vega, video vertical opcional de 6–10 s. Con ellas se reemplaza el bloque tipográfico de Fajas (`INDEX_PHOTO` en `pages.tsx`).
- Reseñas reales: se agregan en `RESENAS` (`pages.tsx`); la sección aparece sola.

## Marca «Nexora» en el catálogo
291 productos (tenis) traen `brand: "Nexora"` en `catalog.json`. Ya se veía antes en las fichas. Ahora la vista la oculta (`shownBrand` en `pages.tsx`); el dato no cambia.
**Queda para Norexos 1:** el JSON-LD de `seo.ts` (intocable aquí) sigue publicando `brand: Nexora` en el código de la ficha. No se ve en pantalla, pero Google lo leería si se abre la tienda.
