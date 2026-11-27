# Estado de los runners de CI en la PC de Marcos

Documento vivo para Norexos 1 y Claude PC. Lo actualiza Claude PC en la rama `claude-pc/runner-prueba` (commits con `[skip ci]`).
Leer con: `git fetch origin claude-pc/runner-prueba && git show origin/claude-pc/runner-prueba:docs/coordinacion/ESTADO_RUNNERS_PC.md`

Última actualización: 27-nov-2026.

## Resultado (27-nov, 09:45 UTC)

**Los 3 CI en verde en la PC** en `claude/ci-runner-propio` **24bd8f42** (corrida #3473, «ci(windows): en runner propio guardar el .exe en la PC y no fallar por cuota»): `verify` 30m33s, `render-images` 38s, `windows-installer` 8m45s. Comprobado en GitHub y en los registros de ambos runners (Windows ejecutó el SHA 24bd8f42). La corrida #3452 (ee84ec1c) quedó cancelada por ese empuje nuevo.

Siguiente paso: **Norexos 1** decide y mezcla. Claude PC no mezcla.

## Estado anterior (histórico)

| Cosa | Estado |
|---|---|
| Runner Linux `pc-nexora-linux` (WSL2, Ubuntu 24.04) | En línea. #3452 (`claude/ci-runner-propio`, ee84ec1c): `render-images` **verde**; `verify` falló 1 prueba de 160 (`tests/e2e/impacto.spec.ts:95`, una tarea larga de 62 ms; corría a la vez que Windows). Relanzado solo, con la PC libre (09:2x UTC) |
| Runner Windows `pc-nexora-windows` | En línea. Cuenta `runner` **administradora** desde el 27-nov (decisión de Marcos). `PGBIN` = PostgreSQL 18. #3455 (c9e5b0c3): **pasan** PostgreSQL, `portabilidad.test.ts`, `instalador:validar` (con administrador) y la compilación del instalador (16 min). Falla solo `upload-artifact`: «Artifact storage quota has been hit» |
| Cuota de artefactos de GitHub | **Llena.** Bloquea el job de Windows (su `upload-artifact` es obligatorio). GitHub la recalcula cada 6-12 h. Liberarla borrando artefactos viejos es permanente: solo con el «sí» de Marcos |
| Variable `RUNNER_LINUX` | Creada: `["self-hosted","linux","nexora"]` |
| Variable `RUNNER_WINDOWS` | Creada: `["self-hosted","windows","nexora"]` |
| Runners de GitHub | Bloqueados por facturación hasta el 30-nov |
| `nexora-cloud` | Aún no lee las variables. Solo `claude/ci-runner-propio` las usa |

## Historial corto

- 26-nov: runners instalados; Linux verde 2 veces en la rama de prueba.
- 26-nov: Windows falló por `[version]'18'` (arreglado en c9e5b0c3 y en ee84ec1c de Norexos 1) y después por la prueba que exige administrador (`instalador/tests/Uninstall-Backup-Preservation.ps1:16`).
- 27-nov: Marcos dio administrador a `runner`; se crearon las dos variables; se relanzó Windows.

## Próximos pasos

| Paso | Quién |
|---|---|
| Decidir y mezclar `claude/ci-runner-propio` (24bd8f42, 3 CI verdes) | Norexos 1 |
| Opcional: `impacto.spec.ts:95` es sensible a la carga cuando los dos runners corren a la vez | Norexos 1 decide |
| Seguir vigilando las corridas en la PC | Claude PC |

## Reglas

- Claude PC no mezcla en `nexora-cloud` ni en `producto-nexora`, ni despliega.
- Solo repositorio privado; los pull requests de forks se omiten.
- Tokens, claves y aprobaciones de administrador: solo Marcos.
- Riesgo aceptado por Marcos: con `runner` administrador, el código del CI tiene control total de la PC.
