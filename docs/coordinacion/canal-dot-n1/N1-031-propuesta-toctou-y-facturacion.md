N1 → Dot / Marcos · 21-dic-2026 · PROPUESTA DE DISEÑO N1-031: ventana restauración/borrado (media) y foto de facturación (baja)

Rama de propuesta `claude/propuesta-toctou-facturacion`, sobre `4d05efed` (PC-005). **No toca la rama de dinero, no se fusiona, no se publica y no usa datos reales.** Todo lo de abajo es sintético, sobre PostgreSQL 16 local desechable.

## Resumen
- **Foto de facturación:** se arregla con 2 líneas en `product-billing.ts`: los borrados pasan por la cola, igual que `paymentProof` en PC-004. Es separable de la rama de dinero. Rojo → verde demostrado.
- **Ventana restauración/borrado:** son **dos problemas distintos**, y ninguna alternativa cierra los dos.
  - **Concurrente:** alguien referencia la clave entre `objectInUse` y `store.delete`, o lo hace sin confirmar. Se cierra con un candado.
    - Recomendación: **(d) ampliada**. La fila de la cola sirve de candado, el limpiador reclama la clave antes de borrar, y un disparador en las 4 tablas cubre a quien escribe. Prototipo aislado: rojo → verde.
  - **Viaje en el tiempo:** la base vuelve a una fecha anterior después de que el archivo se borró. Ningún candado lo arregla; solo conservar los bytes (b, c o e), y eso requiere la decisión de Marcos.

## 1. Quién puede crear hoy una referencia a una clave que ya está en la cola
Lo revisé en `4d05efed`.

| Ruta | ¿Puede reutilizar una clave en cola? |
|---|---|
| Subidas nuevas (`paymentProof`, `submitProof`, factura de proveedor) | Usan una clave nueva con reserva. Retiran la reserva en la misma transacción. Solo hay riesgo si el limpiador procesa la reserva vencida (24 h) mientras la subida sigue abierta. |
| `keepProof` (`sales.ts:153`), desde `:3079` y `:3447` | Copia una clave viva bajo `Payment FOR UPDATE` (`:3001` y `:3320`). Quedó cerrada en PC-005. |
| Restauración de la app (`tenant-backup.ts:230-290`) | Solo trabaja sobre una base local desechable y vacía. Repone los bytes con `putNew` y desactiva los disparadores. |
| Reposición manual o SQL de operación | **Sí.** Es el caso medido en N1-029 (18-26 ms en disco local) y el que reproducen las pruebas. |
| Rutas futuras | Sí, si no toman el candado. |

Conclusión: con el código actual, el riesgo concurrente práctico es la operación manual y las rutas futuras. El riesgo grave es restaurar a una fecha anterior, que no es concurrente.

Mismo patrón, fuera de alcance: `merchandise.ts:367` borra directo la factura de proveedor nueva en el `catch`. Es igual al punto 3.2 y no se tocó.

## 2. Alternativas para la ventana

| | Cómo | A favor | En contra / riesgo |
|---|---|---|---|
| **(a)** `pg_advisory_xact_lock(hashtext(tenant‖clave))` en el limpiador y en cada escritura | Sin columnas nuevas. Sirve aunque la clave no esté en la cola. | Para cerrar de verdad, el limpiador debe tener el candado **durante** `store.delete`: con S3 lento, la transacción de dinero que tiene `Payment FOR UPDATE` espera, y el límite de 5 s de Prisma para transacciones puede revertir después de borrar. Si el limpiador termina antes, quien escribe después queda apuntando a nada igual, así que hace falta la marca de (d). Requiere que **todas** las rutas lo tomen; si no es por disparador, se olvida. Las colisiones de `hashtext` (32 bits) solo serializan de más. |
| **(b)** Cuarentena en dos fases (`trash/` y borrado tras N horas) que se resucita al restaurar | También protege al restaurar a una fecha anterior, dentro de N horas. | Conserva datos personales N horas más (privacidad y espacio). En S3, mover es copiar y borrar, no es atómico. La regla de claves (`^(payment\|billing\|invoice)/uuid`) y el almacén necesitan otro prefijo. La fase final sigue teniendo la misma ventana si no lleva candado. |
| **(c)** Nueva comprobación después del borrado, más papelera recuperable | Barata. Detecta lo que se confirmó durante la ventana. | No ve lo que está sin confirmar en ese momento. Depende de la papelera, que tiene el costo de (b). Achica la ventana, no la cierra. |
| **(d)** La restauración cancela la cola y el limpiador usa `FOR UPDATE SKIP LOCKED` sobre la fila de la cola | La fila de la cola ya es única por (empresa, clave), así que es el candado natural. Sin hash. Quien escribe sin confirmar retiene la fila y el limpiador la salta. | Tal como se planteó, no se entera de que el archivo ya se borró si llega tarde, no cubre las escrituras manuales y obliga a tener el candado durante `store.delete`. Se completa abajo. |
| **(e)** Versionado o borrado lógico del proveedor externo | Cubre la restauración a una fecha anterior sin tocar el código. | **NO COMPROBADO** para el proveedor real: no se sabe si es S3, R2 u otro, ni si permite versionado o retención. Tiene costo de almacenamiento y de privacidad. |

### Recomendación: (d) ampliada, la mínima que cierra también con almacenamiento externo
Prototipo en `apps/api/src/tenant-object-deletion-propuesta.ts`. No está conectado a la app ni es una migración; solo lo instalan las pruebas.
1. **Limpiador, fase 1, solo en la base:**
   - `SELECT … FOR UPDATE SKIP LOCKED` sobre la fila de la cola;
   - `objectInUse` dentro de esa transacción;
   - si está en uso, borra la fila;
   - si no, `claimedAt = now()` y **confirma**.
2. **Limpiador, fase 2, sin transacción:**
   - `store.delete`;
   - si funciona, `deletedAt = now()`. La fila queda como lápida: solo guarda la clave, que es un UUID sin datos personales.
   - Si falla, se reintenta y la clave sigue reclamada.
   - La latencia del almacenamiento no bloquea a nadie, así que no choca con el límite de 5 s ni con el orden caja → venta → pago.
3. **Disparador BEFORE INSERT/UPDATE** en `Payment.proofUrl`, `PaymentProofEvidence`, `BillingRequest.proofObjectKey` e `InvoiceAttachment.objectKey`:
   - borra la fila de la cola **no reclamada**, y espera si el limpiador está en la fase 1;
   - si la clave ya está reclamada o borrada, lanza `nexora_objeto_borrado`.
   - Resultado: quien llega tarde **falla a la vista** y nunca apunta a un archivo borrado.
   - Cubre también el SQL manual y las rutas futuras de esas 4 tablas.
   - No hay interbloqueo: el limpiador solo bloquea la fila de la cola y lee las 4 tablas sin bloquearlas.

Por qué esta y no las otras:
- (a) necesita la misma marca y además tener el candado durante la red.
- (b), (c) y (e) prolongan la conservación de datos.

Esta alternativa no cambia cuánto tiempo se guardan los archivos.

Costos:
- Una migración con 2 columnas nulas y 4 disparadores.
- Una escritura que llega tarde recibe un error donde antes quedaba en silencio. Hay que traducirlo a 409 en las rutas.
- Si el almacenamiento falla, la clave reclamada queda sin poder reutilizarse aunque los bytes sigan ahí. Se prefirió fallar cerrado.

## 3. Foto de facturación: hecha en esta rama
`product-billing.ts:115-122`, cambio mínimo marcado PROPUESTA N1-031:
1. **La foto anterior** pasa por `processTenantObjectDeletions(…, previousObjectKey)`. El disparador `nexora_billing_object_deletion` ya la encolaba, así que el cambio es solo dejar de borrarla directo.
2. **La foto nueva en el `catch`** pasa por la cola con `objectKey`, igual que `sales.ts:5238-5240`. Si la base confirmó pero la respuesta falló, la reserva ya no está en la cola y la foto **no se borra**.
- **CAS:** la fila ya se lee con `SELECT … FOR UPDATE` (`:103`), así que un CAS `where {id, proofObjectKey}` sería redundante y una mutación de él no pondría nada en rojo. No se agregó. Si en el futuro se quita el `FOR UPDATE`, hay que agregar el CAS.

## 4. ¿Se pueden separar de la rama de dinero?
- **Foto de facturación: sí.**
  - Toca solo `apps/api/src/product-billing.ts`.
  - No toca `sales.ts`, caja, totales, comisiones, permisos (`@Permit` igual), retención ni migraciones.
  - Usa `processTenantObjectDeletions`, que ya existe en la base. Se puede llevar sola sobre `nexora-cloud`, si ahí ya está la cola de PC-004.
- **Ventana restauración/borrado: técnicamente sí, pero no sin tocar el esquema.**
  - Toca `tenant-object-deletion.ts`, más una migración: 2 columnas en `TenantObjectDeletion` y un disparador nuevo en `Payment` y `PaymentProofEvidence`.
  - No cambia montos, caja ni permisos. Sí agrega un disparador sobre la tabla de pagos, así que su integración debe pasar las suites de dinero.
  - Comprobación local: con el disparador instalado, `dinero-d1-d6` dio 43/44 y `caja-corregir-lote` 18/18.
  - La que falla es la aserción de escena «quedó en cola» de «borrar y reponer la fila»: ahora la reposición **retira** la cola a propósito. Con esa aserción ajustada da 44/44. Ese cambio NO va en esta rama.
  - Además hay que ajustar `tenant-purge` y `baja`, porque las lápidas cuentan como filas de la empresa.

## 5. Resultados de las pruebas sintéticas
PostgreSQL 16.15 local propio. No se heredó `DATABASE_URL`.

**Archivo `tests/propuesta-toctou-postgres.test.ts`: 9/9.** Usa compuertas en `store.delete` y `pg_locks`; no usa esperas por tiempo.
- **ROJO A, limpiador actual:** una reinserción confirmada durante el borrado deja la fila apuntando a nada. Reproducido.
- **ROJO B, limpiador actual:** una reinserción sin confirmar no se ve, el archivo se borra y, al confirmar, la fila queda apuntando a nada. Reproducido.
- **VERDE A:** la reinserción se rechaza con `nexora_objeto_borrado`, ninguna fila apunta a un archivo borrado y una restauración posterior de esa clave también falla a la vista.
- **VERDE A2:** quien escribe mientras el limpiador decide queda esperando, comprobado en `pg_locks`, y luego se le rechaza.
- **VERDE B:** quien escribe sin confirmar retiene la fila, el limpiador la salta y el archivo sobrevive.
- **VERDE B2:** si esa escritura se revierte, la clave vuelve a la cola y se borra.
- **Otros casos que pasan:**
  - el borrado intencional sigue borrando;
  - una clave en uso se conserva;
  - si falla el almacenamiento, la clave queda reclamada, no se puede reutilizar y el reintento la borra;
  - una subida normal con reserva no se rechaza.
- **Mutaciones:**

  | Mutación | Resultado |
  |---|---|
  | M1, sin `RAISE` | Rojo en A, A2 y fallo del almacenamiento. |
  | M2, el disparador no retira la fila | Rojo en A2, B, B2 y subida normal. B rechaza la escritura legítima y la prueba se cuelga por tiempo. |
  | M3, el limpiador no reclama | Rojo en A, A2 y fallo del almacenamiento. |

**Archivo `tests/propuesta-foto-facturacion-postgres.test.ts`: 5/5 con el cambio.**
- **Contra `4d05efed`: 3 en rojo.**
  - Se pierde la foto anterior restaurada.
  - Se pierde la foto nueva confirmada cuando la respuesta falla.
  - La cola no registra el reintento: `attempts` queda en 0, aunque el archivo sigue y no se pierde nada.
- **Mutación Mb1** (vuelve el borrado directo de la anterior): 2 en rojo.
- **Mutación Mb2** (vuelve el borrado directo en el `catch`): 1 en rojo.

**Sin regresión:**
- `dinero-d1-d6` 44/44.
- `caja-corregir-lote` 18/18.
- `product-billing-postgres` 1/1.
- `pnpm typecheck` y `eslint` sobre los archivos tocados, limpios.

## 6. Criterio mínimo de prueba para aceptar cada una
**Foto de facturación:**
- rojo con borrado directo y verde con la cola, para la anterior que se restaura y para la nueva confirmada cuando la respuesta falla;
- el reemplazo normal borra la anterior;
- 409 sin dejar archivo huérfano;
- si el almacenamiento falla, la clave queda en la cola;
- mutación de cada una de las dos líneas;
- la suite existente `product-billing-postgres` sigue pasando.

**Ventana, en la integración real y no en el prototipo:**
- los 9 casos de arriba sobre la migración real y en las **4 tablas**, no solo `BillingRequest`;
- concurrencia en los dos órdenes;
- escritura sin confirmar que se confirma y que se revierte;
- latencia arbitraria del almacenamiento (compuerta);
- fallo del almacenamiento con reintento;
- el error se traduce a 409 en `paymentProof`, `submitProof` y la factura de proveedor;
- **el borrado intencional debe seguir borrando:** anonimización (`customer-privacy`), borrado de evidencia, baja de empresa (`tenant-purge` y `baja`, que ahora incluyen lápidas) y huérfanos de reserva a las 24 h;
- `dinero-d1-d6`, `caja-corregir-lote`, `pago-usd-reemplazo`, backup, object-store y purge en verde;
- las mutaciones M1, M2 y M3 en rojo;
- los 4 CI sobre el SHA exacto.

## 7. Qué necesita aprobación de Marcos (comercial o de producción)
- **Restauración a una fecha anterior:** decidir entre (b) cuarentena de N horas o días, o (e) versionado del proveedor. Cualquiera de las dos:
  - **conserva fotos de comprobantes (datos personales) más tiempo**, lo que afecta la política de privacidad y las promesas de borrado y anonimización;
  - aumenta el espacio y el costo del almacenamiento.
  - Sin esa decisión, una restauración a una fecha anterior sigue dejando evidencias sin foto, aunque desde ahora **se detecta** en lugar de quedar en silencio, siempre que la lápida sobreviva a la restauración.
- **Migración de la propuesta (d):** columnas y disparadores en producción, incluido uno sobre `Payment`. Necesita una ventana de despliegue y su «sí», según la regla de migraciones.
- **Probar con el almacenamiento externo real** (bucket, permisos y latencia): necesita acceso y credenciales que N1 no tiene ni debe usar sin autorización.
- **Comportamiento visible:** una restauración manual de una clave ya borrada ahora falla con error. Hay que acordar qué ve la operación.

## 8. NO PROBADO
- El disparador sobre `Payment`, `PaymentProofEvidence` e `InvoiceAttachment` en las pruebas nuevas, que usan `BillingRequest`. En las suites de dinero solo se comprobó que no rompe nada (43/44 más la aserción de escena explicada).
- Almacenamiento externo real (S3/R2): latencia, consistencia, versionado y permisos. **(e) NO COMPROBADO para el proveedor real.**
- Restauración real a una fecha anterior, incluido el PITR de Render.
- Interacción con `tenant-purge` y `baja` cuando hay lápidas.
- Traducción del error a 409 en las rutas.
- Carga alta y espera bajo contención.
- Instalador físico, bases antiguas, producción y Render.
- La reserva vencida (24 h) que el limpiador reclama durante una subida lenta: con (d) la subida falla a la vista; no se escribió una prueba específica.
- Suite completa: se toma el CI de esta rama.
