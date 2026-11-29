# Confirmación V1.2 — contrato de adaptación al PR #24

Base: `fcbcf45fdfaedac3af03a035a2725ea5149505b3` (`dot/macgen-v3-8-integration`). Candidata aislada: `dot/macgen-confirmacion-v12`.

## Punto de entrada y significado

La maqueta V1.2 es una revisión **previa al envío**. El flujo web real llega a `/cotizacion/:area` desde el carrito de cada área. Ese es el punto reversible de integración: se dibuja solo la selección del área de la ruta, tomada de `useCarts()[group]`. No se presentan los cuatro productos estáticos ni las tres áreas de la maqueta como si se fueran a enviar juntas.

El estado «Selección preparada / Pendiente de enviar» existe solo antes de activar el formulario. La fuente `catalog.items` aporta la foto por `productId`; si no hay coincidencia o la foto falla, `Photo` muestra «Sin foto». Nombre, variante, cantidad y precio vienen de la línea real del carrito; el total sigue usando `groupTotal` y `formatRD` existentes. El formulario, validación, `submitQuote`, números de WhatsApp y banderas de canal conservan su comportamiento. El copy posterior evita «registrada» y no garantiza que `window.open` haya abierto una ventana: es solo un resumen preparado, sin venta confirmada.

No se altera el reinicio del carrito, API, pedidos, facturación, impuestos, pagos, disponibilidad, catálogo, fotos ni importes. El estado de espera por WhatsApp de prueba sigue impidiendo envío real.

## QA ejecutada

- `pnpm --filter @fitstore/tienda build`: pasó.
- `pnpm --filter @fitstore/tienda test`: 72/72.
- `pnpm exec eslint apps/tienda/src/pages.tsx apps/tienda/src/App.tsx`: pasó.
- `node qa/confirmacion-qa.mjs`: 51/51. Tres áreas × cuatro temas × 320/390/768/1440 con producto/foto de catálogo, variante, cantidad y precio exactos, área aislada, imagen decodificada, CTA ≥44 px, foco visible, importes sin quiebre a 320 px, sin desborde ni error JS; WhatsApp placeholder no abre ventana; 320/390 Enter en «Ver detalle» llega al primer producto y botón de envío aparece después del resumen en DOM.
- Capturas locales en `qa/confirmacion-{tema}-{area}-{390|1440}.png` (cuatro temas, tres áreas, móvil/escritorio) y `qa/viewport-{tema}-{320|390}-{hero|detalle|form}.png` para ergonomía y barra fija. La captura exacta de la adaptación previa al compacto se sobreescribió; se conservan la fuente visual V1.2 y las mediciones DOM. La geometría móvil a 390 pasó de hero 603 px y primer producto y1257 a hero 521 px y producto y1110; la plataforma mantiene relieve y sombra.

## Límites

- Este cambio no demuestra recepción de mensaje en WhatsApp ni registro en servidor. No hay compra o factura confirmada.
- La selección de QA se sembró en almacenamiento local con productos y variantes exactos del catálogo; no se tramitó una cotización real.
- La ruta del producto puede quedar sin foto si una línea persistida ya no coincide con el catálogo; se usa un marcador honesto.
- Las capturas de página completa incluyen la barra móvil fija a la altura del viewport inicial, artefacto normal de captura de elementos fixed.
- La correspondencia visual dudosa de algunas fotos del catálogo queda fuera de esta adaptación; no se reemplazaron ni alteraron archivos.
- Merge y despliegue no forman parte de esta candidata.
