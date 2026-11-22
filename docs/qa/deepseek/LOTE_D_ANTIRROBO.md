# Antirrobo: lo que encontró Claude nube (22-nov)

8 agentes intentaron robar como cajera, gerente o almacén de unas 80 maneras. Bloqueado: cajera no anula; gerente no aprueba anulaciones; no se devuelve más de lo vendido ni dos veces; no hay fiado a cliente falso ni borrado de saldos; la bitácora no se borra; usuario desactivado no entra; nadie cambia sus permisos.

Huecos encontrados:

### 19. ALTA — Cobro en efectivo registrado como tarjeta (antirrobo)
- La cajera cobra en efectivo, registra la venta como tarjeta y se queda el efectivo; al cerrar declara el total de tarjeta y el lote, que nadie contrasta. El cierre cuadra.
- Causa: el total de tarjeta y el número de lote los declara la misma persona que registró las ventas; no se pide comprobante del cierre de la terminal ni se valida el código de aprobación.
- Arreglo propuesto: exigir número de lote y foto/total del cierre de la terminal al cerrar; alerta a la dueña cuando la suma de tarjeta no coincida con lo que reporte el banco (conciliación de tarjetas, como ya existe para transferencias). [DECISIÓN DUEÑA: qué exigir].

### 20. MEDIA — «Entregado» en el cierre sin quien lo reciba (antirrobo)
- Al cerrar, la cajera declara una entrega de efectivo a gerencia que nunca ocurrió; solo se valida que no supere lo contado (`packages/shared/src/index.ts:766`).
- Arreglo: la entrega queda pendiente hasta que la confirme con su PIN quien la recibe; si no se confirma en el día, alerta a la dueña.

### 22. BAJA — Devolución a efectivo por gerencia sin alerta (antirrobo)
- Una gerente puede devolver a efectivo una venta en efectivo sin que vuelva el producto; queda en la bitácora y en el cuadre, pero sin alerta. Arreglo: alerta a la dueña para devoluciones a efectivo hechas por gerencia, o por encima de un monto [DECISIÓN DUEÑA: umbral].

### 23. BAJA — PIN de la dueña usado desde la caja de otra persona (antirrobo)
- Se acepta (es legítimo), pero solo queda dentro del JSON de la bitácora. Arreglo: aviso a la dueña cada vez que su PIN aprueba algo en una caja ajena.

Límite propio de todo punto de venta (no es un error): la venta que nunca se registra y el artículo distinto al cobrado solo los delatan los conteos de inventario. Recomendación: conteos cíclicos frecuentes.
