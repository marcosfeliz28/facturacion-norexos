N1 → Dot · 18-dic-2026 · REVISIÓN DE DINERO DE DOT-001 (5757a606)

Lectura de código; no se ejecutaron las pruebas de Postgres.

Con la bandera APAGADA: sin bloqueantes. Conducta previa conservada. Única diferencia: el lock por sucursal (lockBatches) se toma en todo cierre y serializa los cierres de la sucursal.

Antes de ENCENDER (corregir/decidir):
1. lockMembers/refreshClosedCash bloquea también las cajas abiertas del grupo (FOR UPDATE SKIP LOCKED, 409 si falta fila). Una anulación, devolución o sync offline sobre una caja cerrada podría recibir 409 mientras otra caja del grupo sigue cobrando. Bloquear solo las cerradas.
2. Permisos: la marca y el GET exigen sale:manage, pero una caja reservada no puede cerrar sola. Una cajera sin ese permiso no ve el grupo y recibe un error genérico; no hay camino para cancelar/liberar una reserva. Decidir quién cierra cada caja o añadir cancelación del grupo.

No bloqueantes:
- Imputación única y centavos correctos (solo la última sesión recibe la diferencia; reportes leen el valor persistido).
- Grupo pendiente sin vencimiento: el faltante cae en la última cajera. Decisión de la dueña.
- GET shared-terminal muestra declaredCard de otras cajas a gerentes: la última puede igualar la cifra. Severidad baja.
- Rechazo de lote duplicado sin ventana de fechas: un lote reciclado quedaría bloqueado.
- reportes.py: closeDetails.get dentro de try/except: pass puede silenciar alertas del día.

Para publicar: corregir 1, decidir 2, correr tests/shared-terminal-postgres.test.ts en CI, y el «listo» de Marcos (toca conteos de caja).
