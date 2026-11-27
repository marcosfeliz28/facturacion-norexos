# Revisión de la rama claude-pc/qa-regresion (lote QA 22-nov)
Revisor: Norexos 1 (Sonnet), 27-nov-2026. Solo lectura de código. Rama: `origin/claude-pc/qa-regresion` (HEAD 63ca5a26), base común con producto-nexora 81f4111c; va 33 commits detrás de producto-nexora y 36 detrás de claude/producto-runner-propio.

## Resumen: 9 commits, 12 archivos (+603 / -50)
| Commit | Contenido |
|---|---|
| 0ebd57a1 | tests/hallazgos-qa-22nov.test.ts (17 hallazgos con `it.fails`) |
| 577e5d37, 4894d303 | docs/coordinacion/ESTADO_LOTE_LOCAL.md |
| 24c980c2 | docs/venta/faq-venta-borrador.md, docs/diseno/borradores-local/ayuda-ncf.md |
| a59598de | docs/qa/LIGHTHOUSE_VENTA_22NOV.md |
| 155eedff | docs/coordinacion/EDUCACION_MODELO_LOCAL.md (reescrito) |
| 89fcd72b | tests/e2e/accesibilidad.spec.ts: añade 1366 px |
| 9448b719 | scripts/qa-carga-cajas.mjs (carga de 50 cajas) |
| 63ca5a26 | docs/qa: CARGA_LOCAL, RESPALDO, ACCESIBILIDAD_AXE |

## Archivo por archivo
| Archivo | Tipo | Producción (apps/api, apps/web) | Dinero/caja/ventas/inventario |
|---|---|---|---|
| docs/qa/*.md (4), docs/venta/faq-venta-borrador.md, docs/diseno/borradores-local/ayuda-ncf.md, ESTADO_LOTE_LOCAL.md | solo docs | No | No (solo texto) |
| docs/coordinacion/EDUCACION_MODELO_LOCAL.md | solo docs | No | No, pero ver riesgo 1 |
| tests/hallazgos-qa-22nov.test.ts | test | No (lee fuente de apps/api; importa password-policy, database-errors, tenant-context) | Revisión de reglas de dinero: algunos hallazgos tratan reports.ts (etiqueta de ganancia/ITBIS) e inventory.ts (receive). Son `it.fails` de solo lectura de fuente, no cambian precios ni márgenes. Confirmar que ninguna corrección futura cambie margen (sin ITBIS, mín. 15 %) |
| tests/e2e/accesibilidad.spec.ts | test e2e | No | No (1 línea: añade ancho 1366) |
| vitest.config.ts | config de pruebas | No | No (1 línea: registra el test nuevo) |
| scripts/qa-carga-cajas.mjs | script QA | No | Marcado para revisión de dinero: crea usuarios, abre/cierra cajas y vende en bucle (POST /sales, /cash-sessions). Solo contra API local y base `fitstore`; no cambia precios ni descuentos (discountPercent 0, globalDiscount 0). Cierra con el efectivo esperado |

No hay cambios en apps/api ni apps/web.

## Seguridad
- Sin contraseñas, tokens, claves ni datos reales de clientes en ningún archivo (búsqueda en todo el diff).
- El script lee `SEED_DEMO_PASSWORD` del entorno y no lo imprime. Salidas: la URL de la base con la clave enmascarada (`:***@`) y el resumen JSON (sin credenciales).
- Observaciones menores, no bloqueantes: (a) claves de las cajeras de prueba derivadas de un patrón fijo en el script (`4NNN57`, `8NNN29`, PIN por fórmula) y un UUID del rol seller; son de la base de prueba desechable, pero conviene que no se parezcan a claves reales. (b) La guarda de base solo comprueba que la URL termine en `/fitstore`, no el host: una `DATABASE_URL` remota llamada fitstore pasaría; la API sí se limita a 127.0.0.1/localhost. Recomendado añadir también chequeo de host en DATABASE_URL. (c) El informe de Lighthouse hizo una petición GET a la web pública en producción (solo lectura).

## Prueba de mezcla (sin escribir)
Worktree desde origin/claude/producto-runner-propio (41a2eb37), `git merge --no-commit origin/claude-pc/qa-regresion`: un solo conflicto, `vitest.config.ts` (ambos añaden entradas al final de la lista de pruebas). Resolución trivial: conservar las entradas de ambos lados. Los demás archivos mezclan solos. Abortado y worktree borrado.

## Riesgos
1. **EDUCACION_MODELO_LOCAL.md (155eedff) borra 50 de 53 líneas.** Ese archivo es el contexto fijo que `scripts/cola-local/cola.mjs` inserta en cada tarea del runner (reglas de margen, vocabulario, errores ya cometidos). Mezclarlo tal cual dejaría al modelo local sin sus reglas de dinero. Descartar este commit o restaurar el archivo; si se quiere conservar la nota del lote 22-nov, añadirla al final.
2. Los `it.fails` de los 17 hallazgos: varios ya pueden estar corregidos en producto-nexora/runner propio; un `it.fails` que ahora pasa se vuelve ROJO. Hay que ejecutar la prueba tras mezclar. El propio archivo reconoce que el hallazgo 1 ya no se reproduce.
3. Los borradores de FAQ y ayuda NCF (`docs/venta/`, `docs/diseno/borradores-local/`) incluyen afirmaciones fiscales y de seguridad (NCF B01/B02, cookies, e-CF); están sin verificar con la dueña/contador. No publicar sin revisión.
4. El script de carga debe ejecutarse solo en local; ninguna ejecución en producción.

## Recomendación
- Mezclar DESPUÉS de producto-nexora con el runner propio (rama claude/producto-runner-propio), resolviendo `vitest.config.ts` conservando ambas listas, y correr `vitest` del archivo nuevo y los 3 CI.
- Mezclar: informes docs/qa, test de hallazgos (tras comprobar `it.fails`), 1366 px en accesibilidad, script de carga (con chequeo de host añadido).
- Descartar o rehacer: el cambio a EDUCACION_MODELO_LOCAL.md (155eedff). Dejar los borradores de venta/NCF en docs como borradores, sin enlazar desde la web.
- ESTADO_LOTE_LOCAL.md: mezclar, revisando que no pise entradas más nuevas de producto-nexora.
