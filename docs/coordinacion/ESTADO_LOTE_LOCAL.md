# Estado del lote local (cola 22-nov noche, Claude PC)

Base: `origin/producto-nexora` 81f4111c. Rama de trabajo: `claude-pc/qa-regresion` (todas las tareas en una sola rama, desviación de la cola, que pedía una rama por tarea). Sin push.

| Tarea | Estado | Commit | Nota |
|---|---|---|---|
| Q1 Pruebas de los 17 hallazgos | Hecha | 0ebd57a1 | 15 con `it.fails`; #1 y #10 ya corregidos (guardias). 9 de contrato de código. `tests/hallazgos-qa-22nov.test.ts` 17/17. |
| Q2 Suite completa en Windows | Corrida, 1 fallo | — | `pnpm check`: typecheck y lint OK; 1832 pruebas pasan, 11 omitidas, 1 falla: `product-registration-postgres.test.ts:159`, la fecha de prueba gratis queda ~4 h fuera del límite esperado. Fallo previo al lote, no tocado. |
| Q3 Lighthouse /venta/ | Hecha | a59598de | Notas 100 en móvil y PC; 4 auditorías bajo 0,9. Viewport exacto no fijado. |
| Q4 Accesibilidad axe | Bloqueada | — | Ancho 1366 añadido al spec (sin commit aún). 6 pruebas fallan por 503 `DB_UNAVAILABLE` en `dashboard/summary`; no se llega a evaluar axe. Ver `docs/qa/ACCESIBILIDAD_AXE_22NOV.md`. |
| Q5 Ayuda NCF | Hecha (redactada sin modelo local) | 24c980c2 | Borrador sin revisar. |
| Q6 FAQ de venta | Hecha (redactada sin modelo local) | 24c980c2 | 15 preguntas con fuente o marcadas. |
| Q7 Carga 50 cajas | Corrida, resultado negativo | — | 50 cajas abiertas; 3 537 ventas aceptadas y 3 370 rechazadas con 503 (p50 2 016 ms). Cierres: 0 de 50 cuadran, todos 503; cuadre al centavo no verificado. Ver `docs/qa/CARGA_LOCAL_22NOV.md`. |
| Q8 Respaldo y restauración | Hecha, con una duda | — | Restauración en base nueva: 848 ventas / 2 420 500,00, igual al original. Una segunda restauración sobre la base poblada dio 1 696 ventas (duplicado) con el mismo total; causa no confirmada. Ver `docs/qa/RESPALDO_22NOV.md`. |
| Q9 Educación del modelo local | Hecha | 155eedff | Sin errores: el modelo local no se usó en este lote. |

Infra: PostgreSQL 17.11 en contenedor Docker desechable, puerto 5434 (`nexora-qa-pg`).
