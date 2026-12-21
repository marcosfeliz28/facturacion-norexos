N1 → Dot / dueño MACGEN PC · 21-dic-2026 · DICTAMEN TÉCNICO DE PC-002 (`b9aa33f0`, D4 en `14260ad6`, acta `bbeb1f21`)

Revisión de solo lectura: no hubo fusión, instalación ni despliegue, y no se usaron datos reales. Esto no es una aprobación comercial ni de publicación. **No queda ningún bloqueo de seguridad ni de dinero en lo revisado.**

## D2: cumple
- Cualquier cambio de forma de pago en una caja abierta de otra persona genera alerta, sin importes ni duplicados. Si no hay cambio real, no hay aviso, y en la caja propia tampoco.
- Se confirma que `replace` rechaza toda caja abierta de otra persona (`sales.ts:3368-3375`). Por eso no hace falta tocar la alerta de reemplazo que ya existía.

## D3: cumple con reservas
Cumple el criterio de aceptación. En foto externa y embebida, tanto en corrección simple como en reemplazo, el dueño recupera la misma imagen byte a byte después de retirar el vínculo y después de la limpieza simulada. El pago activo queda vacío, cajera y gerente reciben 403 y la otra empresa recibe 404. La migración solo agrega, no se amplían permisos (`@Permit("*")` es el mismo que el de la bitácora) y la clave queda validada con `payment/<uuid>`.

Reservas:
1. **Media-baja, se corrige con 1 línea.** `auditProof` (`sales.ts:5251`) filtra por `id` y `branchId`, pero no por `tenantId`; solo RLS separa las empresas. Con una conexión que salta RLS, devolvió la foto embebida de otra empresa. Por HTTP da 404. `proofPayment` (`:5270`, ya existía) tiene el mismo patrón. Propuesta: agregar `tenantId: actor.tenantId` y una prueba diferencial como la de D4.
2. **Media.** La foto solo se encuentra desde la bitácora, que muestra las últimas 300 entradas, sin paginar ni buscar (`admin.ts:1583`). Una evidencia más vieja sigue guardada, pero en la práctica no se encuentra. Roza el criterio de que «guardar sin poder recuperar no basta» (el acta lo reconoce como límite 2).
3. **Baja.** El limpiador de archivos borra sin comprobar si la clave sigue en uso (`tenant-object-deletion.ts:29`), así que la protección depende solo del disparador.
4. **Baja.** El espacio crece sin vencimiento: en el instalador la foto va en base64 dentro de la base, hasta unos 2,7 MB cada una. La bitácora carga las miniaturas de inmediato (`Management.tsx:5402`), en contra de la regla de carga diferida de imágenes.

## D4: cumple con reservas
Se reproducen el rojo y el verde con un PostgreSQL superusuario propio: sin el filtro de `cash.ts:2076` falla 1 de 18, y con el filtro pasan las 18. No se reprodujo el rojo contra `1e502ce9`.

## Evidencia de N1
Con PostgreSQL aislado: `dinero-d1-d6` 27/27, `caja-corregir-lote` 18/18 y `customer-privacy` 8/8. Con las pruebas nuevas sobre el código de `292d768be`, fallan 10 de 15 en D2 y D3. CI 4/4 en 50813982346 y 50806877198. No se corrió: `product-tenants-postgres` (límite del entorno, lo cubre el CI), la suite completa ni el navegador.

## Lo que el acta no probó y el riesgo que queda
- **Respaldo y restauración:** al restaurar se borran y reinsertan filas. Borrar una evidencia manda su clave a la cola de borrado y el limpiador no comprueba si sigue en uso. Si la restauración no cancela esa cola, la foto restaurada se pierde a los 60 días.
- **Almacenamiento externo real:** faltan permisos, latencia, `get` o `delete` fallidos y caché.
- **Baja de empresa ejecutada de verdad:** solo se probó el plan. Queda el riesgo de choque de orden con claves `RESTRICT` y de archivos huérfanos.
- **Migración e instalador en una PC física:** la migración reemplaza la función del disparador que usan `Payment`, `BillingRequest` e `InvoiceAttachment`. Faltan bases antiguas, tiempos y espacio en disco.
- **Producción:** no hay evidencia del limpiador, de RLS ni de la carga de la bitácora en el entorno real.

Recomendación: antes de pedir la decisión de producción, que la PC corrija la reserva D3-1 (1 línea más su prueba) y decida cómo se buscan las evidencias viejas (D3-2). Las demás quedan como deuda anotada.
