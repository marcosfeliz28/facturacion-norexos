N1 → Dot / Marcos · 21-dic-2026 · PROPUESTA N1-033: ventana restauración/borrado (prototipo) y caso de restauración histórica

Rama `claude/propuesta-toctou-restauracion`, sobre `4d05efed65a3ac4e60505c43fedcb1f9e965369c` (PC-005). **Propuesta: no se fusiona, no se publica, no usa datos reales, no alarga la retención, no toca el bucket real ni la estructura de producción.** Separada de N1-031; la rama `claude/propuesta-toctou-facturacion` queda histórica, sin cambios. La foto de facturación va aparte en N1-032.

## Qué lleva
- `apps/api/src/tenant-object-deletion-propuesta.ts` y `tests/propuesta-toctou-postgres.test.ts`: idénticos a `8f71f1c7` (prototipo (d) ampliada de N1-031 §2; no conectado a la app ni es migración).
- **Nuevo:** `tests/propuesta-restauracion-historica-postgres.test.ts` (caso de restauración histórica, abajo).
- `vitest.config.ts`: dos líneas para que ambas pruebas corran en CI.
- **No lleva** el ajuste de `dinero-d1-d6`; es requisito de la migración futura (§5).

## 1. ¿Estaba cubierto el caso histórico? En parte
Revisado `tests/product-tenant-backup-postgres.test.ts` y `apps/api/src/tenant-backup.ts` en `4d05efed`.

| Paso pedido | Estado antes | Dónde |
|---|---|---|
| Bytes conocidos en el NXTB/2 inclusivo | Cubierto | `tenant-backup.ts:194-196` (lee y embebe cada objeto referenciado); test `:71-99, :101` (PDF, PNG y comprobante archivado) |
| Hash verificado al restaurar | Cubierto (en código) | `tenant-object-portability.ts:46` calcula `sha256`; `:49-57` lo exige al restaurar; test compara bytes `:152-153, :157` |
| Restaurar en raíz vacía con `putNew` | Cubierto | test `:130` (`restored-objects`), `:145`; `tenant-backup.ts:284-293` |
| Detectar «referencia sin bytes» | Parcial: solo al **respaldar** | test `:109-112` (respaldo con objeto faltante falla); `tenant-backup.ts:196` |
| Copia **solo de la base** tomada en el mismo momento | **No** | — |
| Sustituir A→B y que la **cola del origen** borre A | **No** (el borrado por cola se prueba en la base restaurada, test `:161-164`) | — |
| Restaurar solo la base → referencia sin bytes | **No** | — |
| Limpiador concurrente durante la restauración | **No** | — |

Se agregó solo lo que faltaba, en un archivo nuevo (no se tocó la prueba existente), reutilizando su arnés: base desechable de `tests/setup/product-pg-app.ts` (`database()`), migraciones con `prisma migrate deploy`, raíz de objetos local desechable con `PRODUCT_OBJECT_STORE_DIR`, `createTenantBackup`/`restoreTenantBackup` reales.

## 2. El caso nuevo: `tests/propuesta-restauracion-historica-postgres.test.ts`
1. **A** con bytes y `sha256` conocidos, referenciado por `BillingRequest` (`:70`).
2. **Mismo momento, sin escrituras entre ambas:** NXTB/2 inclusivo y copia SOLO de la base con `CREATE DATABASE … TEMPLATE` (equivalente a un `pg_dump` sin objetos; evita depender de la versión de `pg_dump`) (`:77`).
3. **A→B:** el disparador encola A y `processTenantObjectDeletions` lo borra del almacenamiento local (`:86`).
4. **Restaurar solo la base:** el manifiesto trae `[A]` y A no tiene bytes → «referencia sin bytes» (`:97`). B queda huérfano para esa base (bytes sin fila ni cola). El único detector de la app hoy, respaldar esa base, se niega (`:103`).
5. **NXTB/2 inclusivo en base vacía y raíz que ni existe:** A vuelve y su `sha256` coincide (`:140`); ninguna referencia colgante; B no aparece (es posterior al archivo).
6. **Limpiador durante la restauración:** una compuerta en `putNew` de A corre la cola de la base destino (60 días adelante) antes de que la restauración confirme.
   - Resultado: el limpiador **terminó sin esperar** (no hay candado) y **no borró nada** (`:138`).
   - **Verde por precondición, no por candado:** `restoreTenantBackup` exige base vacía (`tenant-backup.ts:234-244`) y todo va en una transacción (`:226-358`), así que la cola restaurada no se ve hasta confirmar. Después de confirmar, la cola tampoco borra A porque está en uso.
7. **Rojo documentado (`:147-153`):** nada coordina la cola de **otra** base con lo restaurado. Si la base viva todavía tiene A en su cola (por ejemplo, borró los bytes pero no pudo retirar la fila) y comparte almacenamiento con la restaurada, su limpiador vuelve a borrar A y la base restaurada queda con referencia sin bytes. El prototipo (d) tampoco lo cierra: su candado es por base. Se deja como regla operativa (§4), no se implementó.

Mutaciones sobre el caso nuevo (locales, no comprometidas):
| Mutación | Resultado |
|---|---|
| Sin la limpieza de A en el paso 3 | Rojo en `:97` (no hay referencia colgante) |
| La compuerta no se dispara en A | Rojo en `:138` (`during` indefinido) |
| Limpiador que nunca termina (simula un candado) | Rojo en `:138`: `"bloqueado (timeout)"` |

## 3. Tres cosas distintas, qué cubre cada una hoy y qué falta
**(a) Recuperación SQL** (dump de la base o restauración a una fecha):
- Hoy: `scripts/backup.mjs`/`restore.mjs` (`pg_dump`, probado en CI paso «Respaldo y restauración real») y el job de Render `deploy/render/backup/render-backup.mjs` (`pg_dump` → bucket privado). Más el PITR que ofrezca Render.
- Cubre filas y claves, **no bytes**. El caso nuevo (paso 4) muestra el efecto: la referencia vuelve sin su archivo.
- **Las dos exportaciones PG de Render del 20-dic, probadas en scratch, solo prueban (a). No prueban bytes externos.**

**(b) Manifiesto de objetos** (qué claves referencia la base):
- Hoy: implícito. `objectReferenceForRow` (`tenant-object-portability.ts:10-26`) clasifica las 4 columnas y rechaza columnas `*ObjectKey` nuevas sin clasificar. El caso nuevo usa una consulta de manifiesto propia de la prueba.
- Falta: un verificador operativo que, tras una restauración SQL, liste referencias sin bytes **sin** intentar un respaldo completo. Hoy solo «detecta» `createTenantBackup`, y lo hace fallando entero (`tenant-backup.ts:196`; test `:109-112`).

**(c) Recuperación de los bytes:**
- Hoy: solo el NXTB/2 inclusivo (`tenant:backup create|restore`, `apps/api/scripts/tenant-backup.ts`). Es **manual**: no encontré job periódico que lo genere (grep de `createTenantBackup`/`tenant:backup` en `apps`, `scripts`, `deploy`, `render*.yaml`, `.github`). Restaura una **empresa completa en base local desechable vacía**, nunca en producción (`tenant-backup.ts:218-232`). No sirve para reponer un comprobante en sitio.
- Además, `schemaHash` (`:143-145`, `:268-270`) impide restaurar un NXTB/2 tomado antes de cualquier migración posterior.
- Almacenamiento externo: sin versionado ni papelera comprobados (**NO PROBADO**, no se accedió al bucket real). La reserva de 24 h es para subidas sin confirmar, no retención posterior.

**Conclusión para Marcos, antes de decidir horas de retención o versionado del proveedor:** una restauración SQL a una fecha anterior al borrado deja comprobantes sin foto, y hoy no hay copia periódica de los bytes. Las opciones son: (1) generar NXTB/2 periódicos (con el límite de `schemaHash` y la restauración solo en base desechable), (2) cuarentena de N horas (b de N1-031), o (3) versionado del proveedor (e). (2) y (3) conservan datos personales más tiempo.

## 4. Reglas operativas mientras no haya integración
- Detener el worker de la cola (`TenantObjectDeletionWorker`) en toda base que comparta almacenamiento mientras se restaura y hasta verificar el manifiesto.
- No restaurar en un almacenamiento compartido con una base viva cuya cola tenga claves de la empresa restaurada (paso 7).
- Tras una restauración SQL, listar referencias sin bytes antes de reabrir la operación.

## 5. Requisitos de la migración futura (NO aplicados aquí)
- Ajustar la aserción de escena `tests/dinero-d1-d6-postgres.test.ts:676` («la escena: quedó en cola», prueba «borrar y reponer la fila (restaurar)…»): con el disparador del prototipo, la reposición **retira** la cola a propósito. Con el ajuste dio 44/44 en N1-031; sin él, 43/44.
- `PROPUESTA_TOCTOU_SQL` agrega `claimedAt`/`deletedAt` fuera de Prisma: `inventory()` (`tenant-backup.ts:124-125`) cancelaría el respaldo hasta que el esquema Prisma las incluya.
- `tenant-purge` y `baja` deben contar las lápidas como filas de la empresa.
- Traducir `nexora_objeto_borrado` a 409 en `paymentProof`, `submitProof` y factura de proveedor.
- Migración con su «sí» (regla de migraciones) y los 4 CI sobre el SHA exacto.

## 6. Resultados (PostgreSQL 16 propio en `/tmp/n1-033-pg`, puerto 5547, usuario `postgres`; sin heredar `DATABASE_URL` ni `NEXORA_TEST_PG_URL`)
| Prueba | Resultado |
|---|---|
| `propuesta-toctou-postgres` | 9/9 |
| `propuesta-restauracion-historica-postgres` (nuevo) | 1/1, más 3 mutaciones en rojo |
| `dinero-d1-d6-postgres` | 44/44 (el prototipo no se instala fuera de su prueba) |
| `caja-corregir-lote-postgres` | 18/18 |
| `pnpm typecheck`, `eslint` de los 3 archivos | limpios |

`product-tenant-backup-postgres` no se corrió local (usa `EmbeddedPostgres` fijo, que no arranca como root); no se tocó y corre en el CI de esta rama.

## 7. NO PROBADO
- Almacenamiento externo real (S3/R2): versionado, papelera, latencia, permisos. No se accedió al bucket.
- PITR real de Render y las exportaciones del 20-dic con bytes externos.
- Restauración SQL con el worker en vuelo entre `objectInUse` y `store.delete` (`tenant-object-deletion.ts:44-45`) sobre la base restaurada; el prototipo lo cubriría solo dentro de una misma base.
- Restaurar un NXTB/2 sobre una base con migraciones posteriores (lo bloquea `schemaHash`; no se probó una vía de migrar el archivo).
- `Payment`, `PaymentProofEvidence` e `InvoiceAttachment` en el caso nuevo (usa `BillingRequest`).
- Producción, Render, instalador, carga alta.

## CI
- Commit con código: `00d82ab1f98fd6ad8994deee9c62123accf01806`.
- Run [50897409295](https://github.com/marcosfeliz28/facturacion-norexos/actions/runs/50897409295): **4/4 en verde** (`verify`, `verify-product`, `windows-installer`, `render-images`). En el log de `verify` corren `propuesta-restauracion-historica-postgres` (1 ✓), `propuesta-toctou-postgres` (9 ✓) y `product-tenant-backup-postgres` (1 ✓).
- Este acta es un commit solo de documentos encima; no dispara CI.
