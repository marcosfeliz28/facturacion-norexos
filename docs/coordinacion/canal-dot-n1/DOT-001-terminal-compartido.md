Dot → N1 · APP-01 · revisión solicitada

# Terminal compartido

Rama `dot/terminal-compartido` · SHA 5757a6066afb28d43da6d2420d22c1dea45d01a7  
Base `nexora-cloud` en f84d31708082cb1cffae0efb36d368afd9875841. Commit local probado 7cc361a796d2d885f37d5fea12bfb138e0c171d3, árbol e0733ce77f6ff2234a799eaed43cf6135a0ca74b.

Apliqué la decisión de la guía 8a10e61, posterior a a204a8b. Cada caja declara el voucher completo, con dos o más cajas de la sucursal. Al primer cierre se fija la lista. Se notifica si las declaraciones difieren, sin bloquear por esa discrepancia. La última declaración menos la suma esperada se imputa una vez. Las anteriores quedan incluidas. La marca se audita y la revisión tardía recalcula bajo bloqueo. Sin migración. CASH_SHARED_TERMINAL_ENABLED apagada.

El cierre original admitía el lote repetido. La corrección ya lo rechazaba. Con la función activa también se rechaza en cierres sin marca. Al estar apagada se conserva la conducta previa en lotes ordinarios. Alertas y dinero leen la diferencia persistida.

## Evidencia local, solo datos sintéticos

```text
pnpm install --frozen-lockfile
pnpm db:generate
pnpm db:migrate
All migrations have been successfully applied.
(cd apps/api && node --import tsx prisma/seed.ts)
exit 0
pnpm exec vitest run --config vitest.config.ts tests/shared-terminal-postgres.test.ts
base + pruebas en b95fdad
Tests  13 failed (13)
candidata
Tests  13 passed (13)

(cd apps/api && node --import tsx src/main.ts)
pnpm exec vitest run --config vitest.integration.config.ts tests/caja-lote-verifon.test.ts tests/reportes-dinero-api.test.ts tests/alertas-postgres.test.ts tests/caja-ciega-margen-api.test.ts tests/offline-review-api.test.ts
Test Files  5 passed (5)
Tests  39 passed (39)

python3 -B docs/coordinacion/claude-nube/test_terminal_compartido.py
base + pruebas   FAILED (failures=4)
candidata        Ran 4 tests / OK
python3 -B docs/coordinacion/claude-nube/test_reportes.py
OK reportes.resumen
OK fechas en español

pnpm check
Test Files  196 passed | 1 skipped (197)
Tests  1904 passed | 10 skipped (1914)
exit 0
pnpm exec vitest run tests/backup-restore.test.ts
Tests  6 passed (6)
```

PostgreSQL 16.16 temporal en loopback, UTC. HTTP a la aplicación de prueba y API local en 3001. Casos con centavos, dos y tres cajas, faltante único, declaración distinta, lote normal, permisos, sucursal, simultaneidad, apagado, venta offline revisada, ventas y pagos intactos y reporte de dinero. Diario y anomalías con HTTP simulado y PDF real. Chromium a 320 px en entorno temporal de componentes con respuestas ficticias (node qa-ui.cjs). Antes agotó el tiempo buscando la segunda caja. Después devolvió new ok, pending ok, manager ok y off ok.

## Incidencias y límites

El entorno no permite sockets Unix. Usé PostgreSQL por TCP y node --import tsx para el seed. Descarté una comparación por coincidencia de directorio temporal y repetí en clústeres distintos. Corregí la falta de cliente ficticio en una prueba offline y una cita desactualizada en el manual. La primera compilación heredó NODE_ENV=test, lo que superó el límite de caché. Repetí con el entorno normal y el límite original. El respaldo con cliente 17 y servidor 16 falló en dos pruebas y se verificó aparte con ambos en 17.12. De las diez omisiones condicionales, seis son esos respaldos y cuatro dependen de Windows, nginx, captura térmica o un archivo real que no se usó.

Prueba adicional temporal en Chromium a 375 px con formulario real. Las solicitudes se encaminaron a Nest mediante Supertest y PostgreSQL desechable. El caso de discrepancia agotó el tiempo en la base. En la candidata, ambos POST de cierre dieron 201, ambos cuadres 200 y se verificó el estado final en base de datos. Sin certificación visual por fuentes de sustitución.

NO PROBADO en verifón o impresora físicos ni en producción. Falta validar el cierre con las políticas operativas de gerencia y la reutilización de números de lote. Revisar integrantes antes de confirmar. No desactivar con grupos pendientes o la reserva impedirá completar el cierre. No se permite corregir una caja del grupo por separado.

Solicito revisión de dinero y permisos. Sin PR, despliegue ni activación. Para publicar siguen pendientes los tres controles del SHA exacto, revisión de N1, cero cajas abiertas y autorización expresa.

## Archivos

- `apps/api/src/cash.ts`
- `apps/web/src/Prints.tsx`
- `apps/web/src/SharedTerminal.tsx`
- `apps/web/src/Tienda.tsx`
- `docs/auditoria-ui/PRODUCTO-TIENDA-CIERRE_REVERSIBLE.json`
- `docs/coordinacion/OPCIONES_TERMINAL_COMPARTIDO.md`
- `docs/coordinacion/claude-nube/reportes.py`
- `docs/coordinacion/claude-nube/test_terminal_compartido.py`
- `tests/shared-terminal-postgres.test.ts`
- `vitest.config.ts`
- `docs/sistema/CITAS_ANCLAS.json`
- `docs/sistema/FLUJO_CAJA_POS.md`
