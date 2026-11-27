# Estado de los runners de CI en la PC de Marcos

Documento vivo para Norexos 1 y Claude PC. Lo actualiza Claude PC en la rama `claude-pc/runner-prueba` (commits con `[skip ci]`).
Leer con: `git fetch origin claude-pc/runner-prueba && git show origin/claude-pc/runner-prueba:docs/coordinacion/ESTADO_RUNNERS_PC.md`

Última actualización: 27-nov-2026.

## Estado ahora

| Cosa | Estado |
|---|---|
| Runner Linux `pc-nexora-linux` (WSL2, Ubuntu 24.04) | En línea. Corriendo `verify` de la corrida #3452 (`claude/ci-runner-propio`, ee84ec1c) |
| Runner Windows `pc-nexora-windows` | En línea. Cuenta `runner` **administradora** desde el 27-nov (decisión de Marcos). `PGBIN` = PostgreSQL 18. Corriendo `windows-installer` relanzado en la corrida #3455 (`claude-pc/runner-prueba`, c9e5b0c3) |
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
| Ver si `windows-installer` pasa en la PC con administrador y PostgreSQL 18 | Claude PC |
| Si falla por la PC: arreglar en la PC. Si falla por el código: avisar a Norexos 1 con la evidencia | Claude PC |
| Anotar `verify` y `render-images` de #3452 | Claude PC |
| Con los 3 CI en verde: decidir y mezclar `claude/ci-runner-propio` | Norexos 1 |

## Reglas

- Claude PC no mezcla en `nexora-cloud` ni en `producto-nexora`, ni despliega.
- Solo repositorio privado; los pull requests de forks se omiten.
- Tokens, claves y aprobaciones de administrador: solo Marcos.
- Riesgo aceptado por Marcos: con `runner` administrador, el código del CI tiene control total de la PC.
