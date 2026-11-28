# Estado de los runners de CI en la PC de Marcos

Documento vivo para Norexos 1 y Claude PC. Lo actualiza Claude PC en la rama `claude-pc/runner-prueba` (commits con `[skip ci]`).
Leer con: `git fetch origin claude-pc/runner-prueba && git show origin/claude-pc/runner-prueba:docs/coordinacion/ESTADO_RUNNERS_PC.md`

Última actualización: 27-nov-2026.

## Resultado (27-nov, 09:45 UTC)

**Los 3 CI en verde en la PC** en `claude/ci-runner-propio` **24bd8f42** (corrida #3473, «ci(windows): en runner propio guardar el .exe en la PC y no fallar por cuota»): `verify` 30m33s, `render-images` 38s, `windows-installer` 8m45s. Comprobado en GitHub y en los registros de ambos runners (Windows ejecutó el SHA 24bd8f42). La corrida #3452 (ee84ec1c) quedó cancelada por ese empuje nuevo.

Siguiente paso: **Norexos 1** decide y mezcla. Claude PC no mezcla.

**Actualización 27-nov (tarde):** #3474 (`39f6af0b`, merge de `nexora-cloud`) también en verde: `verify` 31m36s, `render-images` 44s, `windows-installer` 8m53s. Avisos de Windows que no fallan, para Norexos 1 (están en `.github/`, Claude PC no los toca):
- «Failed to save: "C:\Program… tar.exe failed with exit code 2»: la caché no se guarda (probable ruta con espacios); Windows no aprovecha caché.
- «Unable to clean or reset the repository»: el checkout recrea la carpeta de trabajo en cada corrida (más lento).
- Acciones con Node 20 obsoleto (`checkout`, `setup-node`, `pnpm/action-setup`).

Ramas `claude-pc/pc23-anulacion-fix`, `a1-formula-utilidad` y `b01-ventas-caja-ciega`: ya están dentro de `producto-nexora` (0 commits propios); no necesitan CI aparte.
El runner Linux arranca solo al iniciar sesión Marcos (tarea `Nexora CI - mantener WSL`). Si la PC se reinicia y nadie inicia sesión, el runner Linux queda apagado; el de Windows no.

## Incidente runner Linux (27/28-nov)

Pedido de N1: `pc-nexora-linux` no tomaba trabajos desde el 27-nov 18:33 UTC.
- **Causa probable:** WSL2 se colgó. La VM no respondía (`Wsl/Service/WSAETIMEDOUT`) aunque `wsl -l` la mostraba «Running». El último registro del runner es del 27-nov 15:44 UTC: «Retrieving an AAD auth token took … 137 s». Antes, el journal registró «Under memory pressure». WSL tenía solo 4 GB, la PC tiene 31 GB y `verify` corre a la vez que Windows. No hubo suspensión de Windows: no aparecen eventos Kernel-Power; suspensión e hibernación ya estaban en «nunca».
- **28-nov 12:28 UTC:** `wsl --shutdown` y arranque de nuevo con la tarea `Nexora CI - mantener WSL`. El servicio quedó `active`, «Connected to GitHub» y «Listening for Jobs», y a las 12:29 tomó `render-images`, luego `verify-product` y `verify`.
- **Para que no se repita:**
  - `.wslconfig`: `memory=8GB`, `swap=8GB`, `vmIdleTimeout=-1` (la VM no se apaga por inactividad). **Aplicado el 28-nov a las 13:49 UTC:** `free -m` muestra 7944 MB de memoria y 8192 MB de swap. El servicio volvió `active` y tomó `render-images` enseguida. Como siempre había trabajos en cola, el reinicio cortó `verify` de #3537 (`producto-integracion`, 8a0d957); relancé sus trabajos fallidos a las 13:52 UTC.
  - Energía con corriente: suspensión 0, hibernación 0, tapa «no hacer nada».
  - La distro sigue viva con la tarea al iniciar sesión (`sleep infinity`).
- **Carga:** mientras corre `verify`, Claude PC no lanza nada pesado: ni tareas del modelo local (Ollama queda sin consultas), ni compilaciones, ni Docker.
- **Vigilante (28-nov):** tarea `Nexora CI - vigilante WSL`, cada 10 min, que ejecuta `C:\Users\marco\nexora-ci\vigilante-wsl.ps1`:
  - Si WSL no responde en 90 s dos veces seguidas: `wsl --shutdown` y arranque de nuevo.
  - Si WSL responde pero el servicio no está `active`: `systemctl start`.
  - Si todo está sano, no hace nada.
  - Los incidentes quedan en `vigilante-wsl.log` en la misma carpeta.
  - Probado con WSL sano: no hizo nada y el contador de fallos quedó en 0. Las ramas de reinicio no se probaron, para no cortar trabajos.

### Corridas en el runner Linux, 28-nov (desde el registro del runner)

| Hora UTC | Trabajo | Rama | Resultado |
|---|---|---|---|
| 12:39 | verify, verify-product | `claude/tienda-macgen-v3`, `claude/producto-integracion` | Fallido por código (abajo) |
| 12:40–13:15 | verify | — | **Verde** (34 min) |
| 13:15 | render-images | — | Verde |
| 13:17 / 13:20 | verify | `producto-integracion` / `tienda-macgen-v3` | Fallido por código |
| 13:20, 13:23 | render-images | — | Verde |
| 13:38–13:43 | verify-product | — | Verde |
| 13:43 | verify | `producto-integracion` #3537 | Cortado por el reinicio de WSL; relanzado |

Fallas por código, no por el runner:
- `tienda-macgen-v3` (#3507, e0c1128): ESLint marca «'process' / 'console' / 'fetch' / 'Buffer' / 'AbortSignal' / 'setTimeout' is not defined» en `apps/tienda/scripts/build-catalog-snapshot.mjs`; falta declarar los globales de Node para ese script.
- `producto-integracion`: N1 ya subió arreglos de lint. En #3537 el `windows-installer` también falló con «Process completed with exit code 1», independiente del reinicio.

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
