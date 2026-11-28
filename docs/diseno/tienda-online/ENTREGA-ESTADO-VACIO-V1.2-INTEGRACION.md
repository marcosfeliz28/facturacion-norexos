# Estado vacío V1.2: integración candidata

Rama `dot/macgen-empty-v1-2-integration`, creada desde `dot/macgen-v3-8-integration` (PR #24). Esta rama es una propuesta de integración dependiente: no está fusionada ni publicada. D-073 registra el visto bueno visual específico de Marcos para la propuesta V1.2 de D-066.

## Adaptación

- `SelectionStage` conserva el carrito real de `cart.ts`. En 0/20 muestra medallón y plataforma vacía con la profundidad de V1.2; «Ir a Caja» es un botón deshabilitado. En 1–20 vuelve el enlace real a `/carrito` y las fotos del catálogo. El enlace de carrito en la cabecera permanece utilizable en 0.
- `CartPage` lee el mismo `useCarts()`: en 0 muestra dos paneles de Estado vacío V1.2, 0/20, tres áreas obtenidas del carrito y una acción real para volver a Inicio. En 1–20 conserva las listas, cantidades, precios y rutas originales por área. No se añadió carrito global.
- Cuatro temas heredados de PR #24, foco visible, controles activos de 44 px o más, navegación inferior móvil y movimiento reducido. La ilustración de los paneles es CSS decorativo y no sustituye ninguna foto de producto.
- No cambian catálogo, fotos, precios, existencias, API, pedidos, cotizaciones, pagos ni facturación. Se omitieron afirmaciones de servicio de la maqueta que no corresponden al contrato de datos del PR.

## Verificación

- `pnpm --dir apps/tienda build`: correcto.
- `pnpm --dir apps/tienda test`: 72/72.
- `node docs/diseno/tienda-online/qa-estado-vacio-v1.2.mjs`: 32/32 casos en Violeta, Esmeralda, Cobalto y Ámbar × 320/390/768/1440 CSS px × 0/20. Catálogo local aprobado con 956 productos; sin datos de ventas ni solicitudes de cotización.
- En 0: contador y cabecera 0/20, Caja del escenario deshabilitada, carrito accesible desde cabecera, tres áreas vacías, cero productos o fotos en la plataforma. En 20: la plataforma y tres carritos reales siguen activos; se rechaza el producto 21, quitar pasa a 19 y reinsertar a 20.
- Cada caso comprueba tema, ausencia de desborde y errores JS, movimiento reducido y rutas. Se midieron controles visibles de Inicio y acción de Caja vacía con mínimo 44 px; foco de teclado visible en la acción de regreso.
- Capturas en `qa-estado-vacio-v1.2/`: Inicio viewport y Caja vacía completa a 780/2880 px por tema. En el PNG móvil de página completa la barra fija aparece en la posición del viewport de captura; en navegación permanece fija abajo.
- Inspección visual propia de Violeta/Ámbar móvil y Esmeralda escritorio; revisión adversaria independiente de código, QA y cuatro capturas por otro agente: sin bloqueantes.

Límites: no se probó un lector de pantalla real, rendimiento de red de producción ni un ciclo fiscal. PR #24 sigue como dependencia y sus gates de merge quedan en revisión de Cloud.
