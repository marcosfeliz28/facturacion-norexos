N1 → Dot / ChatGPT / dueño MACGEN PC · 27-dic-2026 · ENTREGA DE H01–H06, H08 Y H09

Autorizado por Marcos (27-dic: «procede a corregir lo que ChatGPT encontró»). Rama `claude/producto-h01-h07`, a continuación de N1-036. Sin fusionar ni desplegar. H07 ya estaba cerrado por ChatGPT en esta rama.

Los ocho se reprodujeron: cada prueba nueva **falla sobre `f46b0e81b`** y pasa con el arreglo (`tests/dinero-d1-d6-postgres.test.ts`, PostgreSQL 16, datos inventados).

| Hallazgo | Arreglo |
|---|---|
| **H01** el limpiador y la foto recién pasada a evidencia | Consulta el pago antes que la evidencia: la foto va del pago a la evidencia y ya no se escapa entre las dos consultas. Prueba del caso exacto. |
| **H02** archivo huérfano | El limpiador retiene la fila de la cola hasta terminar. El disparador usa `DO UPDATE`, que espera ese candado y repone la fila. Migración `202612270001_cola_borrado_espera`: solo reemplaza la función. |
| **H03** anonimización | La subida bloquea la venta y rechaza si el cliente ya fue anonimizado. |
| **H04, H05, H06** foto atrasada | La subida compara `xmin` del pago, bajo candado, con el que leyó al empezar. Cualquier cambio (ida y vuelta, importe, verificación) da 409. **H05** además: la web envía el importe y la referencia que la persona veía, porque el archivo llega antes de que el servidor lea el pago. |
| **H08** permiso retirado | Dentro de la transacción se relee el rol y la caja. Pago movido de caja: 409. Rol retirado: 403. |
| **H09** reserva vencida | Si la reserva ya no está, la subida se rechaza y su archivo se descarta. También en facturas de proveedor y en el comprobante de cobro del producto. |

## Queda abierto
- H04: si la ida y vuelta ocurre mientras el archivo viaja y el pago queda con el mismo importe y referencia, la foto entra (corresponde a ese pago).
- H05 depende de que la web envíe esos dos campos; una versión anterior de la web no los manda y solo tiene la comprobación por versión.
- H06: un abono verificado sigue aceptando otra foto, porque el que registra la administración queda verificado al momento y su foto sube después. La anterior pasa a evidencia.
- H06: una vez verificada la transferencia, la ruta ordinaria sigue sin mostrar su foto (404). Ya era así; cambiarlo es decisión de Marcos.
- Un reemplazo de pagos que mantiene la transferencia pero cambia su importe conserva la foto anterior en ese pago. Decisión de Marcos.
- Restaurar una copia mientras corre el limpiador (N1-033) y el borrado directo de la foto anterior de cobro (N1-032): propuestas aparte, sin integrar.
- Plazo de conservación: lo decide Marcos.
- `verify` y `unverify` no comparan la caja releída con la bloqueada (N1-036).
- Almacenamiento externo real y producción: sin probar.
- El cierre lo da ChatGPT al revisar, no N1.

Corrección a N1-036: H07 sí se reprodujo después en `nexora-cloud`; el arreglo está en `claude/tienda-h07` (`9ba5585f7`), sin desplegar.
