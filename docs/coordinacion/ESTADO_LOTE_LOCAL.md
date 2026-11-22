# Estado del lote local (cola 22-nov noche, Claude PC)

Base: `origin/producto-nexora` 81f4111c. Rama de trabajo: `claude-pc/qa-regresion`. Sin push.

| Tarea | Estado | Rama / commit | Nota |
|---|---|---|---|
| Q1 Pruebas de los 17 hallazgos | Hecha | `claude-pc/qa-regresion` 0ebd57a1 | 15 con `it.fails`; #1 y #10 ya corregidos en producto (guardias que pasan). 8 son de conducta, 9 son de contrato de código; las de contrato no reproducen el error en ejecución. `pnpm exec vitest run tests/hallazgos-qa-22nov.test.ts`: 17/17. `pnpm check` completo: pendiente (requiere Postgres). |
| Q2 Suite en Windows real | Bloqueada | — | No hay PostgreSQL de prueba: Docker Desktop está apagado; el puerto 5432 está abierto pero no se usa para no tocar datos ajenos. |
| Q3 Lighthouse /venta/ | Pendiente | — | |
| Q4 Accesibilidad axe | Bloqueada | — | Necesita la app corriendo con PostgreSQL (igual que Q2). |
| Q5 Ayuda NCF | Pendiente | — | |
| Q6 FAQ de venta | Pendiente | — | |
| Q7 Carga 50 cajas | Bloqueada | — | Necesita PostgreSQL y la API local. |
| Q8 Respaldo y restauración | Bloqueada | — | Necesita PostgreSQL. |
| Q9 Educación del modelo local | Pendiente | — | |
