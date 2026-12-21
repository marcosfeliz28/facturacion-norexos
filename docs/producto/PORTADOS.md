# Arreglos traídos de la versión de la tienda al producto

La versión de la tienda (`nexora-cloud`) y la del producto (`producto-nexora`) se separaron el 19-nov-2026 (`5a63325d`) y no se mezclan. Los arreglos de la tienda que también sirven al producto se traen uno por uno, adaptados, en ramas `claude-pc/producto-port-*`, con sus pruebas. Nunca se traen datos, fotos, marca ni reglas propias de la tienda.

| Fecha | Commit de la tienda | Qué arregla | Rama del producto | Qué cambió al traerlo |
|---|---|---|---|---|
| 21-dic-2026 | `d2c58262` (auditoría de dinero, 18-dic) | Anular devuelve cada cobro en la caja donde quedó (A1); tarjeta anulada tras el cierre sin sobrante falso (M1); `splitCents` sin partes negativas; `money` sin «-0.00»; `usdPrice` con el redondeo de la caja; `parseInvoiceNumber` con separador declarado; `dateRange` rechaza días inexistentes y lee la hora sin zona en UTC-4; recibos, notas de crédito y descargas de reportes con `no-store`; registros de error sin datos de clientes | `claude-pc/producto-port-dinero` | 1. **No se trajo el cambio de rótulo** «Ganancia bruta (ventas sin ITBIS − costo)»: en el producto `grossProfit` es ventas **con** ITBIS − costo (regla de la dueña), así que el rótulo de siempre es el correcto. 2. Se trajo `safe-log.ts` (venía del arreglo de seguridad `17e7743c`) porque este arreglo lo usa. 3. Se conserva el cierre de transferencias por verificar al anular (T2) propio del producto. 4. Las pruebas de la tienda (`tests/auditoria-*`) no se trajeron: prueban funciones que el producto no tiene. En su lugar: `tests/producto-port-dinero.test.ts` y `tests/producto-port-dinero-postgres.test.ts` (estas 3 fallan sin el arreglo y pasan con él). |

## Pendientes, en orden

1. `17e7743c` seguridad (COOP, no-store en la API, reúso de token): 3 conflictos.
2. `c0ffb0fc` y `25d58465` caja: lote «030» y corregir el lote de una caja cerrada.
3. `cd7fa0b0` reportes que cuadran al centavo.
4. `915dbdbb` rendimiento (N+1, índices, caché en AuthGuard): toca `schema.prisma`.
5. `463a2d48` web: imágenes diferidas y errores atrapados; tiene partes de GV que no van.
