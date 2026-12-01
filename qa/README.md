# Carga/Error V1.2 — QA de integración privada

Base exacta: PR #24 `fcbcf45fdfaedac3af03a035a2725ea5149505b3`. Rama aislada: `dot/macgen-carga-error-v12`.

## Alcance
- `HomeLoading` V3.8 conserva su marcado y CSS. No se alteran catálogo, imágenes, variantes, precios, inventario, carrito, API, pedidos, facturación ni pagos.
- Las rutas internas muestran seis esqueletos abstractos, sin datos de producto antes del GET.
- Fallo del GET muestra un único panel global y un único reintento real por `fetchCatalog()`. La caché rechazada se libera en `api.ts` preexistente. Se impide doble reintento simultáneo con `retrying`.
- El texto del error no atribuye el fallo a internet ni promete abrir el carrito durante el fallo global. El estado del carrito y la preferencia de tema se conservan al reintentar.

## Pruebas ejecutadas
- `pnpm --filter @fitstore/tienda build`: pasó.
- `pnpm --filter @fitstore/tienda test`: 72/72 pasaron.
- `pnpm exec eslint apps/tienda/src/App.tsx`: pasó.
- `node qa/browser-qa.mjs`: 20 escenarios pasaron; 4 temas × 320/390/768/1440 en GET 500→200, foco visible, objetivo táctil ≥44 px, sin desborde; 500→500→200 en dos rutas, doble clic produce un único GET, reintento por Enter, foco recuperado en el botón tras un segundo 500 sin robar foco en el primer fallo, un solo botón con nombre accesible, esqueleto de ruta interna durante carga.
- `node qa/cls-qa.mjs`: 8 escenarios pasaron; 320/390/768/1440 × respuesta 200/500 demorada 800 ms, CLS observado 0 y sin desborde horizontal.
- Se inspeccionaron visualmente PNG de error en 320, 390, 768 y 1440. Las 16 capturas quedan locales en `qa/error-{tema}-{ancho}.png`.

## Límites
- El test de red intercepta `/catalog.json` en un preview local de producción. No cubre una caída real de CDN o proxy.
- El carrito sembrado en prueba es un dato artificial de QA para verificar persistencia; no se modificó el catálogo.
- El control global de error se presenta también en `/carrito` mientras falla el catálogo. Por eso el mensaje no promete acceso al carrito en ese estado.
- El header y búsqueda de PR #24 tienen un truncamiento visible a 320 px; se mantiene fuera de este cambio.
- No se hizo merge ni despliegue.
