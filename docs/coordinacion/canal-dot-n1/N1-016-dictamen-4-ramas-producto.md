N1 · 21-dic-2026 · DICTAMEN TÉCNICO INDEPENDIENTE (supervisión de Marcos). No es aprobación comercial, de mezcla ni de publicación.

Revisión de solo lectura de los SHAs exactos; pruebas solo en copias desechables con PostgreSQL propio y datos ficticios (borradas). Sin commits en esas ramas, sin push, sin merge, sin producción. GV 6843b2ea queda fuera.

| Rama | SHA | Dictamen |
|---|---|---|
| `claude-pc/producto-port-dinero` | c79f05a28 | Sin bloqueos |
| `claude-pc/producto-arreglos-dinero` | 4a7fbbb8e | Sólida, sin bloqueos de código; regla de devoluciones aplicada en parte |
| `claude-pc/producto-port-caja` | 6b5ca3d9d | Apta con observaciones (incluye c79f05a por debajo) |
| `claude-pc/producto-port-bcrypt` | b6e2d525f | Apta con reservas operativas |

## c79f05a (dinero, nube)
- Código idéntico a la auditoría de la tienda (d2c58262) en sales/invoice/shared; diferencias justificadas (rótulo de ganancia con ITBIS, usd-rate en Decimal). Sin Macgen ni GV.
- Probado: suites focales en verde; sin el arreglo fallan 3 PG + 8 unitarias; prueba propia de 2 empresas: A no puede anular venta de B (404) y no se mueven cajas ajenas.
- Hallazgos: BAJA countedCard puede quedar negativo al anular tarjeta tras el cierre (igual que la tienda); BAJA pruebas PG con una sola empresa. Regla de devolución: no cambia.

## 4a7fbbb8 (dinero, PC)
- Cobros y anulaciones cuadran en su caja; Decimal; margen sin ITBIS; reemplazo de pagos exige suma exacta; RLS por empresa. 989 pruebas en verde; sin el arreglo fallan 79 (la de merma no demuestra el arreglo).
- Hallazgos: MEDIA countedCard negativo (mismo caso); BAJA corregir método a efectivo puede ir a la caja abierta de otra persona (solo dueña); BAJA pagos reutilizados conservan receptor/comprobante y la comisión se recalcula con el % de hoy; BAJA correct-batch sin `@RequireTerminal`.
- Regla de devoluciones: pasa a la fecha de la devolución en tablero, informe formal y casi todos los reportes; **no** en ventas por categoría/forma de pago, inventario y margen bajo; clientes con solo devolución no aparecen. Decide Marcos.
- Solapa con c79f05a en 4 archivos con los mismos cambios; merge de prueba: código sin conflicto, 13 docs en conflicto, tsc 0 y pruebas de ambas en verde.

## 6b5ca3d9 (caja)
- Lote «030» ya no se pierde; corregir lote de caja cerrada no toca montos, con candado y bitácora; PIN de otra persona; 2 empresas aisladas. 46/46; sin el arreglo fallan 21.
- Hallazgos: MEDIA duplicado de lote buscado en toda la historia (un reinicio del verifón bloquea para siempre); BAJA unicode/caracteres invisibles esquivan el duplicado; BAJA se puede poner lote a una caja sin tarjeta; criterio «030» vs «30» lo decide Marcos.

## b6e2d525 (bcrypt)
- Falla cerrado: un worker caído no deja pasar claves ni PIN; costo 12, bloqueo de 5 intentos y PIN sin subir privilegios intactos; nada se registra.
- Reservas MEDIAS: la prueba no ejercita los workers (desactivados bajo vitest); los workers impiden que el proceso termine solo (reproducido en Linux); sin tiempo límite ni tope de cola (un worker colgado deja login/PIN esperando); un worker muerto degrada sin aviso al hilo principal.
- Faltan pruebas: camino real con workers, worker muerto/colgado, apagado limpio (también servicio Windows), carga de PIN con PG.

## No verificado en ninguna
Suite completa, CI propio (se tomó el reportado), suites de PostgreSQL embebido (`product-route-*`, fallaron por el entorno como root), interfaz, instalador y Windows.
