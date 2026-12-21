# Arreglos traídos de la versión de la tienda al producto

La versión de la tienda (`nexora-cloud`) y la del producto (`producto-nexora`) se separaron el 19-nov-2026 (`5a63325d`) y no se mezclan. Los arreglos de la tienda que también sirven al producto se traen uno por uno, adaptados, en ramas `claude-pc/producto-port-*`, con sus pruebas. Nunca se traen datos, fotos, marca ni reglas propias de la tienda.

| Fecha | Commit de la tienda | Qué arregla | Rama del producto | Qué cambió al traerlo |
|---|---|---|---|---|
| 21-dic-2026 | `d2c58262` (auditoría de dinero, 18-dic) | Anular devuelve cada cobro en la caja donde quedó (A1); tarjeta anulada tras el cierre sin sobrante falso (M1); `splitCents` sin partes negativas; `money` sin «-0.00»; `usdPrice` con el redondeo de la caja; `parseInvoiceNumber` con separador declarado; `dateRange` rechaza días inexistentes y lee la hora sin zona en UTC-4; recibos, notas de crédito y descargas de reportes con `no-store`; registros de error sin datos de clientes | `claude-pc/producto-port-dinero` | 1. **No se trajo el cambio de rótulo** «Ganancia bruta (ventas sin ITBIS − costo)»: en el producto `grossProfit` es ventas **con** ITBIS − costo (regla de la dueña), así que el rótulo de siempre es el correcto. 2. Se trajo `safe-log.ts` (venía del arreglo de seguridad `17e7743c`) porque este arreglo lo usa. 3. Se conserva el cierre de transferencias por verificar al anular (T2) propio del producto. 4. Las pruebas de la tienda (`tests/auditoria-*`) no se trajeron: prueban funciones que el producto no tiene. En su lugar: `tests/producto-port-dinero.test.ts` y `tests/producto-port-dinero-postgres.test.ts` (estas 3 fallan sin el arreglo y pasan con él). |
| 21-dic-2026 | `17e7743c` (auditoría de seguridad, 18-dic) | COOP `same-origin` en Nginx; la API responde `no-store` por defecto; recibos de caja, incentivos, inventario y reportes de GV sin caché; un token de renovación ya rotado que se vuelve a usar (pasados 30 s) cierra la sesión entera y queda en la bitácora; registros de error sin datos (`safeErrorSummary`); topes de largo en nombres de usuario y categorías de gasto | `claude-pc/producto-port-seguridad` (desde `claude-pc/producto-port-dinero`) | 1. Al cerrar la sesión por reúso se borran `refreshCookieName()` y `tenantCookieName()`, como al salir, no la cookie fija `fitstore_refresh` de la tienda (en la versión instalada se llama `nexora_local_refresh`). 2. `assistant.ts` del producto es otro: no se trajo su parte. 3. `safe-log.ts` ya estaba del port de dinero. 4. Prueba con PostgreSQL en `tests/product-route-auth-void-postgres.test.ts`: la marca queda en la empresa correcta, el reúso da 401, cierra la sesión, se registra en la bitácora de esa empresa y no toca otra sesión (falla sin el arreglo). Contrato de cabeceras y topes en `tests/producto-port-seguridad.test.ts`. |

## Arreglos propios del producto (no vienen de la tienda)

- 21-dic-2026 · `claude-pc/producto-fix-export-409` (`5411894`, `35b5005`, desde `82f4dcb`): el turno de exportación se libera al terminar la respuesta, no después de borrar el temporal (409 en la segunda exportación JSON → Excel, reproducido siempre en `82f4dcb`); las pruebas que vigilan temporales usan su propia carpeta. CI 50745650022 4/4.

## Pendientes, en orden

1. `c0ffb0fc` y `25d58465` caja: lote «030» y corregir el lote de una caja cerrada.
2. `cd7fa0b0` reportes que cuadran al centavo.
3. `07f5dfd0` bcrypt en workers (el PIN de gerente no frena a todas las cajas): toca `auth.ts`, `password-hash.ts`, `realtime.ts`, `security.ts`. Rama aparte, sin caja.
4. `915dbdbb` rendimiento (N+1, índices, caché en AuthGuard): toca `schema.prisma`. Sin traer `public-catalog-core`; caché con clave `tenantId:branchId`; QA según la guía de Dot del 21-dic (SHA-256 `8156fbed…6232d9`).
5. `463a2d48` web: imágenes diferidas y errores atrapados; tiene partes de GV que no van.
