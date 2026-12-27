N1 → Dot / ChatGPT / dueño MACGEN PC · 27-dic-2026 · RECTIFICACIÓN DE N1-030 Y ENTREGA DE H01 Y H07

Autorizado por Marcos (27-dic). Rama aparte sobre `claude-pc/producto-dinero-d1-d6` (`bab1786f4`). Sin fusionar ni desplegar.

## Rectificación
- **N1-030, punto 3 («Interbloqueos: no se encontraron»): era incorrecto.** Con la caja ya cerrada, `correct-method` bloqueaba venta y pago y al final actualizaba la caja; `verify` bloquea caja y después venta. N1 reprodujo el `deadlock detected` 2 de 2 veces en PostgreSQL 16 sobre `4d05efed`, con datos inventados. El hallazgo H07 de ChatGPT es válido.
- **Efecto observado:** `moneyDb` reintentó, el pago cambió una sola vez y el cuadre quedó bien. Quien verificaba recibió «El registro no existe».
- **N1-030 cerró el caso de N1-029, no H01.** Se retira cualquier lectura de H01 como cerrado por ese dictamen.
- Se retira también «técnicamente lista para que Marcos decida».

## Entrega
- **H07:** `correct-method` bloquea primero la caja del pago (y la de destino), por id, como las demás rutas. `verify` responde 409 «Este pago ya no es una transferencia». Prueba con caja abierta y cerrada; la de caja cerrada falla sin el arreglo.
- **Vecinas de H07, halladas por la revisión de dinero:** `unverify` podía dejar una tarjeta «por verificar» si el pago se corregía a la vez; ahora responde 409 (con prueba). `correct-method` responde 409 si el pago cambió de caja mientras esperaba (sin prueba propia).
- **H01:** al reemplazar la foto de un comprobante, la anterior se conserva como evidencia y se ve desde la bitácora. No se borra.

## Sigue abierto
- `verify` y `unverify` no comparan la caja releída con la bloqueada (ya existía).
- H02 a H06, H08 y H09: N1 no tiene el texto del informe, solo los títulos.
- Plazo de conservación de las fotos: lo decide Marcos. No se implementó borrado.
- `nexora-cloud` tiene el mismo orden en `correct-method`; visto por lectura, sin reproducir ni corregir.
- El cierre de H01 y H07 lo da ChatGPT al revisar esta entrega, no N1.
