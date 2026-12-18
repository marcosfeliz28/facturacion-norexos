# APP-09 · Rendimiento de lo construido el 17 y 18-dic

Pedido de Marcos (18-dic): aplicar las 5 reglas de rendimiento (regla fija 10 del LEEME) a todo lo trabajado ayer y hoy. Claude ya hizo la revisión de solo lectura; aquí está dónde aplica cada punto y dónde no. Lee primero `00-LEEME-REGLAS-Y-ORDEN.md`.

Reglas de esta guía:
- Cada cambio en su rama, con prueba que falle antes y pase después cuando el cambio sea de conducta o de consulta. Para índices, pega el `EXPLAIN` antes y después en PostgreSQL local con datos sintéticos.
- Las migraciones de índices quedan **escritas y probadas en local**, nunca corridas en producción. Nuevas, aditivas, `CREATE INDEX IF NOT EXISTS`. Sin `CONCURRENTLY` (Prisma corre cada migración en una transacción). Márcalas «@claude revisa».
- **Nada de interfaz optimista** en ventas, cobros, cuadres, anulaciones, consentimientos ni cotizaciones con precio. En esta revisión no salió ningún lugar donde sí aplique.
- Terminal compartido toca dinero: Norexos 1 revisa. No cambies el resultado de ningún cálculo; solo cuántas consultas se hacen y cuánto dura el bloqueo.

## A · Terminal compartido (rama `dot/terminal-compartido`, encima de 5757a606)

Hazlo junto con el arreglo 1 de N1-004 (bloquear solo las cajas cerradas del grupo).

1. **Índice (prioridad alta).** `checkBatch` (cash.ts ~298-304) lee todas las cajas cerradas de la sucursal que tienen número de lote y compara en JavaScript, en cada cierre, con el bloqueo de sucursal tomado. Crece con el historial. Pasa la comparación a SQL con la misma normalización del lote y agrega un índice por expresión: `CashSession ("branchId", <lote normalizado>) WHERE "closedAt" IS NOT NULL`. La consulta de corrección de lote (cash.ts ~2262) hace el mismo barrido; que use el mismo índice. Prueba: mismo resultado en las 13 pruebas de `shared-terminal-postgres` y en `caja-lote-verifon`, y `EXPLAIN` que use el índice.
2. **Índice.** GET de terminal compartido (cash.ts ~1325-1332): `closedAt IS NULL OR closeDetails #> '{sharedTerminal,pending}' = true` barre todas las cajas de la sucursal cada vez que se abre el cierre. Agrega un índice parcial sobre `branchId` con la condición de pendiente, escrito igual a la SQL que genera Prisma, y comprueba con `EXPLAIN`.
3. **N+1 acotado.** `sharedClose` (cash.ts ~417-430) y `saveClosedCash` desde `refreshClosedCash` (~519-528) hacen un `update` por cada caja del grupo. Cámbialo a una sola actualización para todas. Grupos de 2 a 4 cajas: prioridad baja, pero corre en cada sincronización o anulación de una caja del grupo.
4. **Dos viajes para lo mismo.** `lockMembers` (~337-345) hace `FOR UPDATE SKIP LOCKED` y luego `findMany` de las mismas filas. Hazlo en una consulta.
5. **Bloqueo más corto.** `managerPinApproval` lee todos los usuarios activos de la sucursal y prueba el PIN contra cada gerente mientras el bloqueo de sucursal está tomado (cash.ts ~1842). Valida el PIN **antes** de tomar `lockBatches`, sin caché (un cambio de permiso debe valer al instante). Esto es de seguridad: déjalo marcado para N1.
- Caché: **no aplica**. La respuesta del grupo lleva montos declarados y reservas; debe seguir sin caché (`gcTime: 0` está bien).
- Imágenes: **no aplica** (el cambio no agrega imágenes).
- Interfaz optimista: **no aplica**. Todo lo que espera al servidor es el cierre de caja.

## B · Cuentas y cotizaciones (rama `dot/cuentas-integrada-17dic`, encima de d37e52fa)

1. **N+1.** `store-quote-create.ts` ~229-235 crea las líneas con `create` anidado: un INSERT por línea (hasta 50) dentro de la transacción bloqueada. Usa `createMany`.
2. **Un viaje menos.** Los dos `count` seguidos (~204 y ~210) pueden ser una sola consulta con `count(*)` y `count(*) FILTER (WHERE "createdAt" >= now() - interval '24 hours')`.
3. **Índice (prioridad baja).** Búsqueda del personal por últimos 4 dígitos (`store-account-staff.ts` ~61, `endsWith`) se vuelve `LIKE '%1234'` y barre la tabla. Índice `StoreAccount ("tenantId","branchId", right("phoneKey",4))` y consulta con `right("phoneKey",4) = $1`. Lo demás ya tiene índice (lista de cotizaciones, líneas, teléfono, sesiones, retención).
4. **Viaje sobrante.** Guardar una cotización (`apps/tienda/src/pages.tsx` ~503) llama primero a `/me` y espera, aunque el servidor ya comprueba el consentimiento. Quita esa llamada previa y maneja el error de consentimiento del servidor. Tras dar el consentimiento (`cuenta.tsx` ~166-170) no vuelvas a pedir `/me`: actualiza el estado con la respuesta.
5. **Sin caché donde no debe.** Las rutas `/me`, `/data`, `/quotes` y `/quotes/:id` no mandan `Cache-Control`. Agrega `private, no-store` como en `gv.ts` ~479. Los precios se leen al crear la cotización; no los guardes en caché.
6. Fuera de los 5 puntos: el login ahora calcula `decoyHash()` en cada intento (store-accounts.ts ~484). Si no se guarda una sola vez al arrancar, es CPU de más. Revísalo.
- Imágenes: **no aplica**.
- Interfaz optimista: **no aplica**. Crear y repetir cotizaciones fija precios y el consentimiento es legal; siguen confirmados por el servidor.

## C · Tienda, Ropa (rama nueva `dot/tienda-rendimiento` desde `origin/nexora-cloud`)

La tienda está en servicio: solo rama, sin publicar. Avisa a la sesión de macgen.store en tu reporte para no chocar.

1. **Caché del catálogo.** `refreshCatalog` (catalog-live.ts ~203-206, App.tsx ~39) baja el catálogo completo cada 60 s, al volver a la pestaña y al volver la conexión, y siempre devuelve un objeto nuevo, así que toda la app se vuelve a dibujar cada minuto aunque nada cambió. Devuelve el catálogo anterior si `updatedAt` no cambió (comprueba antes que la API siempre lo actualiza) y, si la API lo admite, usa `ETag`/`If-None-Match`.
2. **Cálculos repetidos.** `Ropa.tsx` ~107-171 recalcula filas, grupos y orden de tallas en cada render y ordena el arreglo en su lugar. Usa `useMemo` y ordena una copia.
3. **Imágenes.**
   - Ropa (`Ropa.tsx` ~64 → `Photo` en pages.tsx ~30): todo es lazy, también la primera fila visible. Agrega a `Photo` una opción para las primeras 4 tarjetas: sin lazy y con `fetchPriority="high"`.
   - Portada (pages.tsx ~146): en el teléfono las imágenes 3 y 4 quedan fuera de la pantalla inicial; ponlas lazy (las 2 primeras siguen como están).
   - Ficha de producto (`DetailPhoto.tsx` ~25-33): agrega `fetchPriority="high"`.
   - Bandeja de selección (App.tsx ~188): falta `width`, `height` y `decoding="async"`.
   - Fotos de Ropa de 1000×1000 (hasta ~150 KB) mostradas a ~250 px: genera versiones de 400 y 640 px y usa `srcset`/`sizes`. Solo archivos nuevos; no reemplaces las fotos vigentes.
4. **Encabezados de caché** para `catalog.json` (corto, con `stale-while-revalidate`) y fotos (largo): es configuración del servidor de la tienda (`render.tienda.yaml`), que no tocas. Escribe la propuesta en tu reporte.
- N+1: **no aplica** (filtros locales, catálogo cargado una vez por visita). Índices: **no aplica** (sitio estático). Interfaz optimista: **no aplica** (la selección ya es local; la cotización fija precios).

## Hecho cuando

Por cada rama: SHA, salidas de pruebas antes/después, `EXPLAIN` antes/después de cada índice, lista punto por punto de qué aplicaste y qué no, y lo que NO comprobaste. Reporte en tu buzón como `DOT-NNN-rendimiento.md`. Nada se publica sin el «listo» de Marcos.
