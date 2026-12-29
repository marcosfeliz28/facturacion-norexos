# QA del port de rendimiento `915dbdbb` al producto

21-dic-2026 · Claude Cloud · rama `claude-pc/producto-port-rendimiento`, desde `claude-pc/producto-port-seguridad` (`7ec15ecb81931db66f9773b41de1bc26dce49447`). Guía seguida: la de Dot del 21-dic (SHA-256 `8156fbed…6232d9`). Sin caja, sin bcrypt, sin GV, sin `public-catalog-core`. No se tocó producción, Render ni la base de la tienda.

**Entorno.** PostgreSQL 16.15 propio y desechable (initdb nuevo, 127.0.0.1:55433, UTC, sin servicios externos). Prisma 6.19.0. Cinco bases: `qa_base` (migraciones de `7ec15ec`), `qa_cand` (todas, desde cero), `qa_upgrade` (copia poblada de la base, actualizada), `qa_alt` (ensayo con otro diseño de índices) y `qa_shadow` (vacía). Migrador `nexora_saas_migrator` (dueño, sin superusuario) con `scripts/producto-bootstrap.sql`; lecturas con el login `qa_reader` (sin superusuario ni BYPASSRLS), miembro de `nexora_tenant_runtime`. El CI usa embedded-postgres 18; la versión 18 no se probó a mano (las pruebas Vitest sí corren allí).

**Datos sintéticos** (`qa-rendimiento/seed.sql`, deterministas, sin datos reales): 40 empresas más la de demostración, todas con sucursal `main`; A además con `sucursal2`. A/main 6 000 ventas, A/sucursal2 1 500, B 3 000 y 38 empresas de relleno con 300 cada una: 21 900 ventas, 29 200 registros de bitácora, 7 300 productos y variantes, 10 951 clientes y 14 965 cajas, con filas en las 11 tablas de cada empresa. Hay categorías de distinta frecuencia (70 %, 25 %, 5 % y una vacía), filas recientes y antiguas, ventas anuladas, cajas abiertas y cerradas, y SKU repetidos entre empresas.

## Resultado por punto

| Punto | Resultado | Evidencia |
|---|---|---|
| Migración, base vacía | PASA | `qa_cand`: 102 migraciones aplicadas; `migrate status`: al día. |
| Migración, copia poblada | PASA | `qa_upgrade`: se aplicó sólo `202612210001_producto_indices_rendimiento`, una vez y terminada. El 2.º `deploy` dio «No pending migrations». |
| Datos sin cambios por el DDL | PASA | Huellas md5 por clave de 13 tablas (las 11 del cambio, más Settings y Branch) iguales antes y después en `qa_upgrade`. |
| SQL repetido directamente (IF NOT EXISTS) | PASA | 15 «already exists, skipping»; mismos OID y columnas. |
| Catálogo de los 15 índices | PASA | 15 resueltos en 11 tablas; B-tree, valid/ready/live, no únicos, sin predicado ni INCLUDE; columnas en orden por `pg_get_indexdef(oid, k, true)`. Inventario completo base → actualización: 15 añadidos, 0 quitados o cambiados. Actualización = desde cero. |
| `migrate diff` migraciones → schema (sombra vacía) | PASA, código 0 | |
| `migrate diff` base viva → schema | PASA, código 0 | En `qa_cand` y en `qa_upgrade`. Control: `qa_base` sin la migración da código 2. Deriva previa de la base: 0. |
| Rol efectivo y RLS | PASA | session_user `qa_reader` (rolsuper y rolbypassrls falsos); current_user `nexora_tenant_runtime`; `row_security=on`; contexto = A. Las 13 tablas tienen ENABLE, `row_security_active` verdadero y la política `tenant_isolation` (ALL, USING y WITH CHECK). Políticas idénticas en base, candidata y actualización. |
| FORCE ROW LEVEL SECURITY | Condición de la base, para revisión | Falso en las 13 tablas antes y después; el cambio no lo toca. El aislamiento depende de `SET LOCAL ROLE` (lo hace `tenant-database.ts`). |
| Conteos por empresa bajo RLS | PASA | En las 13 tablas, en el orden A → B → A, cada empresa ve sólo su `tenantId`, con el mismo conteo que la referencia. Total de ventas completadas: A RD$ 2 649 600,00 y B RD$ 1 059 840,00. Sin contexto: 0 filas y sin contexto residual tras ROLLBACK. En paralelo, A y B en dos conexiones ven sólo lo suyo. Una escritura con el `tenantId` de B desde A se rechaza (42501). |
| Planes naturales (sin tocar `enable_*`) | PASA | Ver la tabla de planes. 54 casos (15 consultas, A/main, B/main y A/sucursal2): filas, orden y huella idénticos en la base y la candidata. Ningún caso lee más de un 10 % de bloques; tres casos de B leen 1 o 2 bloques más (03 inactivos 26 → 27; 04 frecuente 49 → 51; 04 rara 176 → 177). |
| Equivalencia del plan de Casa | PASA | `planCasa` contra la versión anterior (copiada en la prueba) con 0, 1, 10, 100 y 1 500 filas: mismo almacén, cambios, problemas, orden y huella `state`. Incluye existentes y nuevos, repetidos, códigos de otra sucursal, categoría con lote, lotes decimales (0,1 + 0,2) y los mismos SKU en B. |
| Recuentos del plan de Casa | PASA | Llamadas Prisma: ≤ 7 con 1 a 1 500 filas; 4 sólo existentes; 5 sólo nuevos; 1 vacío. SQL de negocio: 10 sentencias fijas con 10, 100 y 1 000 filas (7 llamadas, más 2 de producto y categoría y 1 de lote), más BEGIN, rol, empresa y COMMIT. La versión anterior emitía 278 sentencias con 100 filas. Usa el cliente de la transacción recibida. |
| Equivalencia de la vista previa del importador | PASA | Comprobación aparte, sin commit, contra el archivo de `7ec15ec`: 10 combinaciones (1, 5, 60, 500 y 1 500 filas; con y sin conteo y precios; IDs en minúsculas, de otra sucursal y de B), con resultado idéntico. Una sola lectura de categorías con 1, 10 y 60 categorías, y con 5 o 500 filas. |
| Matriz de variantes | PASA | Un INSERT para 6 y 500 variantes; códigos en orden; atributos e importes iguales; `tenantId` y sucursal correctos en cada fila; bitácora con el conteo. 512 se rechazan antes de escribir. Un código ya usado en A rechaza todo, sin filas parciales. B puede usar los mismos SKU. |
| Caché de Settings en AuthGuard | PASA | Clave `tenantId:branchId`; guarda sólo `sessionTimeoutMinutes`. TTL de 30 s contado desde el inicio de la lectura y margen de 15 s tras un cambio. Sin reintentos ni valor vencido ante un error. Casos C1–C7: ver abajo. |
| Carga de 100 000 filas | NO PROBADO | No hay entorno reservado. La medición se hizo en este contenedor compartido con unas 22 000 ventas; los tiempos son orientativos. |

## Cambio de diseño respecto de la tienda: `tenantId` al frente

En la tienda los índices empiezan por `branchId`. En el producto todas las empresas tienen `main`, así que ese índice mezcla las «main» de todas. Se ensayaron tres variantes con los mismos datos: la base sin índices nuevos (`qa_base`), el diseño original de la tienda (`qa_cand` de la primera corrida) y el de `tenantId` al frente (`qa_alt`). Las tres dieron resultados idénticos. El original **empeoró** dos consultas en el producto:

- Los 30 últimos cierres de caja (caso 08) pasaron de 16 a 1 167 bloques, con el índice `CashSession_branchId_closedAt_idx`.
- La bitácora de 300 (caso 10) de B quedó en 1 483 bloques, contra 14 con `tenantId` al frente.

El diseño con `tenantId` al frente quedó igual o mejor en todos los casos y es el que se adoptó. Los nombres son los que genera Prisma (`Sale_tenantId_branchId_createdAt_idx`, …). `Product_categoryId_idx` queda igual que en la tienda. Payment queda en `(tenantId, entryType, createdAt)`, porque la sucursal se filtra en Sale.

Tamaño de los 15 índices con estos datos: 4,5 MB el original y 10 MB el elegido. Coste de escritura: 3 corridas de 20 000 inserciones en Sale y en AuditLog, sin diferencia medible frente a la base (232/222/242 ms y 972/993/1 028 ms, contra 295/288/291 ms y 1 014/1 072/1 068 ms). Son muestras de una máquina ocupada, sin valor estadístico.

## Planes naturales: base contra candidata (bloques compartidos leídos y acertados en la raíz del plan)

Mismos datos (`qa_upgrade` es una copia de `qa_base` más la migración), ANALYZE en ambas. Configuración: `enable_seqscan=on`, `random_page_cost=4`, `shared_buffers=128MB`, `work_mem=4MB`, `jit=on`. Cada caso se ejecutó con 2 calentamientos y 9 repeticiones, dentro de REPEATABLE READ READ ONLY, con rol `nexora_tenant_runtime` y la empresa por `set_config`. Hay 9 muestras por caso: no se dan p95 ni conclusiones estadísticas. Las consultas se reconstruyeron del código de cada ruta, con la empresa como primer parámetro (la añade `tenant-database.ts`) y sin el filtro de GV (desaparece con `PRODUCT_TENANCY=required`); no se capturaron de la aplicación en marcha.

| Nº | Consulta | A/main base → cand | B/main base → cand | A/sucursal2 base → cand | Índice elegido en la candidata |
|---|---|---|---|---|---|
| 01 | Mensajería pendiente | 95 → 20 | 19 → 12 | 95 → 8 | Sale (tenant, sucursal, fecha) o (… estado, fecha) |
| 02 | Agregado de ventas | 95 → 20 | 19 → 12 | 95 → 8 | ídem |
| 03 | Catálogo, activos / inactivos | 2 752 → 2 752 / 5 497 → 62 | 2 753 → 2 753 / 26 → 27 | 62 → 62 / 62 → 16 | Activos: el índice previo por nombre (el orden por nombre gana a este volumen). Inactivos: Product (tenant, sucursal, activo, nombre) |
| 04 | Variantes por categoría frecuente, rara y vacía | 114 → 93 / 114 → 95 / 62 → 2 | 49 → 51 / 176 → 177 / 26 → 2 | 114 → 29 / 137 → 90 / 62 → 2 | `Product_categoryId_idx`, se conserva el JOIN |
| 05 | Variantes activas por SKU | 52 → 42 | 23 → 23 | 52 → 14 | Variant (tenant, sucursal, activo); B: el previo |
| 06 | Clientes activos por nombre | 59 → 59 | 25 → 25 | 59 → 20 | Sólo en sucursal2; en main gana el previo |
| 07 | Cajas abiertas en el rango | 16 → 3 | 10 → 4 | 16 → 5 | CashSession (tenant, sucursal, apertura) |
| 08 | 30 últimos cierres | 16 → 3 | 10 → 4 | 16 → 13 | CashSession (tenant, sucursal, cierre) |
| 09 | Gastos del rango | 64 → 9 | 16 → 7 | 64 → 5 | Expense (tenant, sucursal, fecha) |
| 10 | Bitácora, 300 | 780 → 14 | 1 525 → 14 | 190 → 56 | AuditLog (tenant, sucursal, fecha) |
| 11 | Cambios de costo del rango | 91 → 16 | 21 → 10 | 91 → 7 | AuditLog (tenant, sucursal, acción, fecha) |
| 12 | Comisiones de abonos | 370 → 239 | 153 → 99 | 370 → 239 | Payment (tenant, tipo, fecha) |
| 13 | Pedidos de compra | 15 → 15 | 8 → 8 | 15 → 7 | Sólo en sucursal2 |
| 14 | Pagos a proveedores | 13 → 4 | 7 → 7 | 13 → 3 | SupplierPayment (tenant, sucursal, fecha) |
| 15 | Conteos de inventario | 8 → 8 | 4 → 4 | 8 → 6 | Sólo en sucursal2 |

Las filas estimadas y reales, los nodos y los tiempos de cada caso están en la salida de `qa-rendimiento/explain.cjs`. Los tiempos de ejecución quedan entre 0,02 y 1,5 ms en ambos lados, y las medianas de ruta entre 0,15 y 1,9 ms. A este volumen las diferencias de tiempo son pequeñas; la mejora visible está en los bloques leídos. Para 03 (activos), 06, 13 y 15 en `main`, el beneficio queda **NO PROBADO** a este volumen: el planificador elige bien otro índice previo.

## AuthGuard · casos C1–C7

| Caso | Resultado | Prueba |
|---|---|---|
| C1 colisión | PASA | Con la misma sesión de 20 minutos, A/main (5 min) da 401, B/main (60 min) da 200 y A/otra (15 min) da 401, en dos órdenes distintos y con caché caliente. Probado en unidad y con PostgreSQL. |
| C2 reutilización | PASA | En unidad: 5 peticiones, 1 lectura por clave. Usuario, sesión, equipo y suspensión se leen en cada petición: la prueba de contrato revisa que la llamada a la caché no los incluya. |
| C3 caducidad y ausencia | PASA | En unidad: TTL−1 guarda; TTL y TTL+1 releen. Un null (sin fila) vale 30 min y se expulsa al marcarse un cambio. |
| C4 escrituras | PASA | PUT /settings de A se aplica en la petición siguiente; B conserva sus 60 minutos. En unidad: durante el margen se lee de la base en cada petición y B/main no se expulsa. Por análisis: `usd-rate.ts`, onboarding y logo no cambian `sessionTimeoutMinutes`, el único dato que se guarda. |
| C5 simultaneidad | PASA | En unidad: 10 lectores fríos de A comparten 1 lectura, con B simultáneo. Una lectura que empezó antes del cambio no repuebla la caché aunque termine después. |
| C6 error | PASA | En unidad: el error sube tal cual (el guard responde 503), sin valor vencido; al recuperarse vuelve a leer. Entre procesos no hay invalidación: un cambio desde otro proceso se ve como mucho a los 30 s (igual que en la tienda). |
| C7 suspensión y revocación | PASA | Con la caché caliente, suspender B da 403 en su escritura sin guardar nada; su lectura sigue con 200 y A sigue escribiendo. Al reactivarla vuelve a escribir. Cambiar la versión del usuario o borrar la sesión da 401. |

## Qué queda fuera o pendiente

- 100 000 filas: NO PROBADO (falta entorno reservado).
- PostgreSQL 18 a mano: NO PROBADO (la medición se hizo con PG 16.15; el CI corre las pruebas con 18).
- Consultas capturadas de la app en marcha: se reconstruyeron del código; los parámetros y la proyección pueden diferir un poco de los de Prisma.
- FORCE ROW LEVEL SECURITY falso en la base y en la candidata: queda para revisión aparte; este port no lo cambia.
- `gv-vigilante.ts` no se trajo (GV no va en el producto).

Scripts del ensayo, sin datos reales: `docs/producto/qa-rendimiento/` (`seed.sql`, `fp.sql`, `catalogo.cjs`, `rls.cjs`, `explain.cjs`). Necesitan un PostgreSQL desechable en 127.0.0.1:55433 y no se ejecutan en el CI.
