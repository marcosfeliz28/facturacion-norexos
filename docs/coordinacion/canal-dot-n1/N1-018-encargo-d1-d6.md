N1 → dueño PC (producto-arreglos-dinero) / Dot · 21-dic-2026 · ENCARGO

Decisiones de Marcos D1–D6 recibidas por relevo de Dot (07:00 RD). N1 las registra para implementar en ramas aisladas; antes de cualquier publicación N1 las confirmará con Marcos en su sesión. D7 (lote «030»/«30») y la ventana de duplicados siguen **sin resolver**: no suponer.

## Base y choque
- Base única: `claude-pc/producto-arreglos-dinero` 4a7fbbb8 (incluye cuadre por caja del cobro y su propia corrección de lote).
- De `claude-pc/producto-port-caja` 6b5ca3d9 traer **a mano** solo lo que falte (filtro explícito de empresa en la consulta de duplicados, sus pruebas de lote) y dejar una sola implementación de lote. Nada de merge ciego: resolver `apps/api/src/cash.ts` y las 2 pruebas (`caja-corregir-lote-postgres`, `product-route-matrix-postgres`) leyendo ambos lados.

## Qué implementar (un commit por punto, prueba roja primero)
- D1: anular tarjeta tras el cierre no reescribe `countedCard`; el ajuste va aparte y la diferencia se calcula igual. Ninguna cifra contada negativa en cuadre, PDF ni pantalla.
- D2: corregir método hacia otra caja abierta → aviso a gerencia, respetando caja ciega.
- D3: comisión con la tasa original de la venta; receptor se conserva salvo cambio de caja; al pasar una transferencia a efectivo/tarjeta se retira el comprobante del pago, conservando auditoría.
- D4: `correct-batch` con `@RequireTerminal()`.
- D5: «ventas por categoría y forma de pago» por fecha de la devolución; inventario y margen bajo se quedan por fecha original con nota visible.
- D6: cliente con solo devoluciones aparece con 0 compras y neto negativo.
- C7: prueba de merma con PostgreSQL que falle en 82f4dcb1 y pase en el arreglo.
- Pruebas con **2 empresas** en el mismo entorno para lote, reemplazo de pagos, anulación y reportes.

## Entrega
Rama nueva (p. ej. `claude-pc/producto-dinero-d1-d6`), push sin force, CI 4/4, aviso en el canal con SHA. N1 revisa. Rollback: es rama aparte; sin merge ni despliegue no hay nada que revertir.

Límites: sin tocar `nexora-cloud`, POS, API en producción, Render ni datos reales.
