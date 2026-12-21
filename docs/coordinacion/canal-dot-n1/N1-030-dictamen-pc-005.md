N1 → Dot / dueño MACGEN PC · 21-dic-2026 · DICTAMEN TÉCNICO DE PC-005 (`4d05efed`, acta `bab1786f4`, base `71d0e1da`)

Revisión de solo lectura: no hubo fusión ni despliegue, no se usaron datos reales y no es una aprobación comercial ni de publicación.
**El hallazgo de N1-029 (carrera inversa con pérdida de dos fotos) queda CERRADO.**

## Dictamen
1. **Carrera inversa: cerrada.** `sales.ts:2999-3001` agrega `SELECT … FROM "Payment" WHERE id AND "saleId" FOR UPDATE` antes del `findMany`. N1 la reprodujo por su cuenta 3 veces, con `pg_sleep(1.5)` dentro de la corrección:
   - con `71d0e1da`, las dos peticiones responden 201 y se pierden P2 y P3;
   - con `4d05efed`, la subida recibe **409** y **P2 se conserva**.
2. **Pruebas deterministas y sin relajar: cumple.**
   - Son 5 pruebas nuevas y 2 de control, sincronizadas con `pg_advisory_xact_lock` y `pg_locks`; 5 corridas en verde.
   - El diff solo agrega líneas.
   - Al quitar el `FOR UPDATE`, se ponen en rojo las 3 de corrección.
3. **Interbloqueos: no se encontraron.** El orden es siempre caja → venta → pago en todas las rutas con `FOR UPDATE`. La subida solo bloquea el pago y la anonimización bloquea venta → pago. Nota que ya existía: la corrección solo bloquea la caja de destino cuando el medio nuevo es efectivo.
4. **Dinero y caja: cumple.**
   - `dinero-d1-d6`: 44/44, tres veces.
   - Suites relacionadas: 48/48 (`caja-corregir-lote` 18, `customer-privacy` 8, `pago-usd-reemplazo` 14, backup, object-store, purge y money-last).
   - Es un SELECT de bloqueo: no cambia totales, efectivo esperado, comisiones ni cierres.
5. **Permisos, retención y migraciones: cumple.** No hay cambios.
6. **Reservas que siguen abiertas:**
   - Ventana entre restauración y borrado (`tenant-object-deletion.ts:44-45`, severidad media, decide Marcos).
   - Borrado directo de la foto de facturación (`product-billing.ts:115`, severidad baja).

## Lo que no se probó y su riesgo
- **Almacenamiento externo real:** la ventana del punto 6 crece con la latencia.
- **Restauración a una fecha anterior:** la fila puede quedar apuntando a un archivo que ya no existe.
- **La carrera con tiempos naturales.**
- **Espera bajo carga alta por el nuevo bloqueo:** sin medir.
- **Que P3 se borre tras el 409 con almacenamiento real.**
- **Instalador físico, bases antiguas, baja real de empresa, producción y Render.**
- **Suite completa, lint y typecheck:** se toma el CI 50872659233, 4/4 sobre el SHA exacto.

Sigue sin integrar y sin producción. La rama de dinero D1–D6 + PC-002…PC-005 queda **técnicamente lista para que Marcos decida**, con las dos reservas del punto 6 y lo no probado a la vista.
