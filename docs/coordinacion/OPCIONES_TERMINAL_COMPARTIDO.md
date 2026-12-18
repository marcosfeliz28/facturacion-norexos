# Terminal compartido · decisión del 18 de diciembre

La revisión 8a10e61 de la orden sustituye la opción A. Recomendamos y aplicamos la decisión vigente. Cada caja marca las otras cajas del grupo y declara el importe completo del mismo voucher. Así queda constancia independiente de cada lectura. El riesgo es una discrepancia de digitación.

## Cálculo y revisión

- Se requieren dos o más cajas distintas de la misma sucursal. El primer cierre fija el lote normalizado y la lista completa. Revisar los integrantes antes de confirmar. El permiso y la aprobación son los de corrección de lote.
- Mientras falten cierres, el grupo figura pendiente. No se suman las declaraciones. Se conservan para revisión junto con la marca de actor y fecha.
- El último cierre declara el voucher de referencia. Solo esa caja informa la diferencia entre esa declaración y la suma de las tarjetas esperadas del grupo. Las otras indican «incluida en el grupo» y diferencia cero. Una declaración distinta produce aviso, sin impedir por sí misma el cierre. Gerencia debe contrastar el comprobante antes de interpretar esa diferencia.
- Si cambia el esperado por una sincronización, se vuelve a calcular el grupo bajo bloqueo. Efectivo, transferencia y dólares siguen su cálculo por caja.
- Antes de habilitar, la corrección de lote ya impedía duplicados pero el cierre ordinario los permitía. Con CASH_SHARED_TERMINAL_ENABLED apagada se conserva el comportamiento anterior para lotes ordinarios. Al habilitar, el cierre también rechaza repetir un lote sin grupo. Revisión pendiente de reutilización de números por el terminal.
- Mantener la bandera apagada por defecto. Antes de desactivarla en una instalación que la use, completar los grupos pendientes. Una caja reservada no puede salir del grupo por cierre ordinario. Una corrección individual tampoco puede cambiar el lote de un grupo ya marcado. Si se seleccionó mal el grupo, detener la operación y escalar para revisión. No hay reasignación automática.

## Alternativas consideradas

- A. Una caja declara el total y las demás quedan incluidas. Menos digitación, pero falta una segunda lectura independiente.
- B. Cada caja informa su parte y gerencia añade el total. Permite verificar partes, pero exige otro paso y más importes.
- C. Gerencia agrupa después del cierre. Mantiene el formulario original, pero deja visibles diferencias falsas mientras llega la corrección.

Sin cambio de esquema. Para publicar se requiere revisión de dinero y seguridad y los demás controles de lanzamiento.
