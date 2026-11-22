# Estado del lote local (cola 22-nov noche, Claude PC)

Base: `origin/producto-nexora` 81f4111c. Rama de trabajo: `claude-pc/qa-regresion` (todas las tareas en una sola rama, desviación de la cola, que pedía una rama por tarea). Sin push.

| Tarea | Estado | Commit | Nota |
|---|---|---|---|
| Q1 Pruebas de los 17 hallazgos | Hecha | 0ebd57a1 | 15 con `it.fails`; #1 y #10 ya corregidos (guardias). 9 de contrato de código. `tests/hallazgos-qa-22nov.test.ts` 17/17. |
| Q2 Suite completa en Windows | Corrida, 1 fallo | — | `pnpm check`: typecheck y lint OK; 1832 pruebas pasan, 11 omitidas, 1 falla: `product-registration-postgres.test.ts:159`, la fecha de prueba gratis queda ~4 h fuera del límite esperado. Fallo previo al lote, no tocado. |
| Q3 Lighthouse /venta/ | Hecha | a59598de | Notas 100 en móvil y PC; 4 auditorías bajo 0,9. Viewport exacto no fijado. |
| Q4 Accesibilidad axe | Pendiente | — | Necesita la app levantada contra PostgreSQL de prueba. |
| Q5 Ayuda NCF | Hecha (redactada sin modelo local) | 24c980c2 | Borrador sin revisar. |
| Q6 FAQ de venta | Hecha (redactada sin modelo local) | 24c980c2 | 15 preguntas con fuente o marcadas. |
| Q7 Carga 50 cajas | Pendiente | — | Necesita la API levantada contra PostgreSQL de prueba. |
| Q8 Respaldo y restauración | Parcial | — | La prueba `backup-restore` pasó dentro de `pnpm check`; falta el informe con totales antes/después. |
| Q9 Educación del modelo local | Hecha | 155eedff | Sin errores: el modelo local no se usó en este lote. |

Infra: PostgreSQL 17.11 en contenedor Docker desechable, puerto 5434 (`nexora-qa-pg`).
