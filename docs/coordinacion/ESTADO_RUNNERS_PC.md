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

## Órdenes de N1 del 28-nov (pruebas en la PC mientras Actions siga bloqueado)

1. **Corrida de `claude/producto-integracion`:**
   - #3537 (8a0d957) quedó cancelada a las 13:53 UTC porque N1 subió `57f82ed`.
   - La nueva es **#3538 (57f82ed): falló**, duración total 1h44m.

     | Trabajo | Duración | Resultado | Causa |
     |---|---|---|---|
     | `render-images` | 57 s | Verde | — |
     | `verify-product` | 2m10s | Verde | — |
     | `verify` | 46m35s | Falló | 4 pruebas por tiempo de espera: `tests/calidad-dinero-api.test.ts:606` (C11) y `:683` (C12), 30 s; `tests/api.test.ts:9038` (Tienda-4cajas), 30 s; `tests/api.test.ts:7042` (R9-seguridad-2), 60 s. Corrió a la vez que `windows-installer`; probable carga, no confirmado. Además, `upload-artifact` dio «Artifact storage quota has been hit». |
     | `windows-installer` | 15m37s | Falló, **por código** | En `pnpm instalador:validar`, `instalador/tests/validar.mjs:315` exige `/tx\.user\.count\(\)/`. Desde `011131ee` (25-nov), `apps/api/scripts/create-admin.ts:128` usa `tx.user.count({ where: { tenantId: TENANT_ID } })`. Arreglo sugerido para N1: cambiar la regex a `/tx\.user\.count\(/`. No se compiló el instalador. |
2. **`tests/drive-backup.test.ts` en esta PC: 24/24 en verde (72 s)**, commit 57f82ed.
   - Entorno: Windows, PostgreSQL 18 desechable en el puerto 5441, `pg_dump` 18.6.
   - Preparación: `pnpm install`, `db:generate`, `db:migrate`, `db:seed` y compilación de la API. Se usaron los valores públicos de prueba del CI; no se creó ni leyó `.env`.
   - Comando: `vitest run --config vitest.integration.config.ts tests/drive-backup.test.ts` con `NEXORA_TEST_SKIP_API_CHECK=1`. La suite arranca su propia API; sin esa variable, el setup global exige una API en 3001.
   - Incluye la ruta feliz: cifra, sube por partes con un corte, verifica y restaura en una base nueva con `pg_dump`/`pg_restore` 18.
3. **Windows limpio (PC-22):** preparado en Windows Sandbox (`C:\Users\marco\nexora-ci\sandbox\`). Hallazgos previos (lectura del código en 57f82ed):
   - El instalador del job `windows-installer` es el de la **tienda** y **no usa licencia** (`PRODUCT_LOCAL_LICENSE` solo lo escribe el perfil local, `instalador/tools/product-local-profile.mjs:36`).
   - **No existe** la prueba de 7 días con aviso desde el día 5 en el producto local. `TRIAL_DAYS = 7` es la prueba del SaaS (`apps/api/src/registration.ts:99`). El producto local sin licencia queda en solo lectura: `{"mode":"read-only","reason":"missing"}` y HTTP 423 al escribir (`apps/api/src/local-license.ts:299`, `:568-577`).
   - «Pegar licencia de prueba» **no se puede probar hoy**:
     - `build.ps1 -ProductoLocal` exige `NEXORA_LICENSE_PUBLIC_KEY`, y `license-key-guard.mjs` rechaza la clave de prueba.
     - `license-trusted-keys.json` no trae ninguna clave real.
     - No hay licencia firmada de prueba en el repo.
     - **Decide N1:** registrar una clave de prueba en una rama de prueba, o dar la clave pública real.
   - En esta PC **no existe** el servicio FitStoreAPI. Sí existe `NexoraLocalPostgreSQL` (perfil local), de una prueba anterior; no se toca.
   - #3538 no dejó instalador (ver punto 1). Uso el más nuevo guardado en la PC: `ca638145` (`nexora-cloud`, 27-nov), `Nexora-POS-Setup-0.1.1-prueba.exe`, sha256 `8C441777…22CA`. Las rutas y servicios coinciden con los de 57f82ed.
   - **Resultado (28-nov, 3 intentos): bloqueado. Windows Sandbox no deja ejecutar el instalador porque no está firmado.**
     - `Process.Start`: «An Application Control policy has blocked this file».
     - CodeIntegrity 3033/3077: el `.exe` «did not meet the Enterprise signing level requirement».
     - En la PC anfitriona, Smart App Control está en `Off`. La política es propia de la Sandbox de este Windows (build 26300).
     - No se instaló nada. Tampoco se pudo probar abrir, licencia ni desinstalar.
   - **Para N1:** una PC de tienda con Smart App Control o App Control encendido tampoco podrá ejecutar el instalador sin firma. Conviene firmar el `.exe` (decisión y certificado: Marcos y N1).
   - Para completar PC-22 hace falta una de dos:
     - una VM Hyper-V desechable: descargar una imagen de Windows de unos 20 GB, que requiere el «sí» de Marcos;
     - un instalador firmado.
   - Evidencia en `docs/qa/pc22-sandbox-28nov/`: `resultado.json`, `pasos.log`, el script y la captura.
4. **Lighthouse de `tienda-macgen-v3`:**
   - La corrida #3540 (`49186843`) terminó en «Failure»:
     - `windows-installer`: verde (12m42s).
     - `render-images`: verde (1m6s).
     - `verify`: falló a los 3m36s por lint. `no-constant-binary-expression` («Unexpected constant nullishness on the left-hand side of a `??`») en `apps/tienda/scripts/catalog-lib.mjs:168`, `:169`, `:171`, `:173` y `:187`.
   - **Lighthouse 12 contra `vite preview` (`apps/tienda`, 49186843), 2 corridas: no cumple la meta (≥90, CLS ≤0,05).**

     | Modo | Rendimiento | LCP | CLS | TBT |
     |---|---|---|---|---|
     | Móvil | 61 / 71 | 3,4 s / 3,3 s | 0,083 / 0 | 2150 / 920 ms |
     | Escritorio | 72 / 69 | 0,7 s / 0,7 s | **0,949 / 0,949** | 150 / 200 ms |

     - **CLS de escritorio 0,949, estable en las 2 corridas:** se desplaza `body > div#root > main#main`. No es por carga de la PC; probablemente el contenido aparece tarde y empuja `main`. Sugerencia: reservar la altura o pintar el contenido inicial en el HTML.
     - **Móvil:** LCP de 3,3 a 3,4 s. El TBT varía mucho (un trabajo del runner Linux corría al medir). El JS principal (`index-CVSRY-P4.js`, 77 kB gzip) gasta unos 180 ms.
     - Informes JSON en `docs/qa/lighthouse-tienda-4918684/`.
5. **Vigilante y `.wslconfig`:** hechos (ver arriba). No se instala un segundo runner Linux.

## PC-22 en VM Hyper-V desechable (28-nov, órdenes de N1 con autorización de Marcos)

- **Instalador:** `Norexos-Setup-0.1.1-prueba.exe` de **d531c2a9**, sha256 `65A5FC55…7A96`, tomado de `C:\nexora-instaladores\d531c2a9…`.
- **VM:** Windows 11 Pro 26300 sin activar, con TPM virtual, **sin red** e instalación desatendida.
  - **No se descargó nada:** se reutilizó el ISO oficial que ya estaba en la PC (`C:\Hyper-V\FitStore-INST2\media`).
  - **La VM se borró al terminar.**
- **`FitStoreAPI` en la PC anfitriona:** no existe, ni antes ni después.

| Paso | Resultado |
|---|---|
| ¿Corre el instalador sin firma? | **Sí.** Smart App Control está en `Eval` y no lo bloqueó (sin eventos 3033/3077). Solo Windows Sandbox lo bloquea. |
| Instalación en Windows limpio, tal cual (corrida A) | **Falla, exit 1.** PostgreSQL queda instalado y la API no. `Install-FitStore.ps1` se corta en las migraciones con «"node" no se reconoce como un comando interno o externo». |
| Causa | `Invoke-FitStoreMigrations` (`instalador/scripts/FitStore.Common.ps1:508`) ejecuta `app\api\node_modules\.bin\prisma.cmd`. Ese atajo de pnpm usa `%~dp0\node.exe` si existe; si no, usa `node` del PATH. La PC limpia no tiene Node; el Node incluido está en `runtime\node\node.exe`. En el CI y en las PCs de desarrollo no se ve porque tienen Node instalado. |
| Arreglo sugerido (N1) | En `Invoke-FitStoreMigrations` (y en cualquier otro uso de `.bin\*.cmd`), poner `Join-Path $Paths.Install 'runtime\node'` al inicio de `$env:PATH`, o llamar `runtime\node\node.exe node_modules\prisma\build\index.js` directamente. Añadir una prueba que corra el paso sin Node en el PATH. |
| Con ese arreglo simulado, Node incluido en el PATH (corrida B) | **Bien.** exit 0 en 288 s; `FitStoreAPI`, `FitStorePostgreSQL` y `FitStoreWeb` en `Running`/`Automatic`. `/api/health` 200, `https://localhost:4173/__fitstore/health` 200 y la página de inicio de sesión de Norexos abre (`01-app-abierta.png`). `/api/local-license/status` da 404: el instalador de la tienda no tiene licencia. |
| Desinstalar (`Uninstall.exe /S`) | **Limpio.** exit 0 en 33 s. No quedan servicios, tareas, puertos 3001/4173/5434 ni registro; `Program Files` se borra solo a los pocos segundos. Conserva los datos, `DESINSTALADO_LEEME.txt`, `PG_VERSION` y 3 respaldos. |

- **Detalle menor:** el instalador en `/S` sin un `/ANSWER` válido sigue adelante y falla después, con exit 1 y «El nombre del usuario dueño no es válido». Sería mejor abortar al inicio con un mensaje claro.
  - Lo vi porque mi primer intento pasó el argumento entre comillas, `"/ANSWER=…"`, y el instalador no lo reconoció.
- **Pendiente** (paso 4 de licencias, en nube): prueba de 7 días y pegar licencia.
- **Evidencia:** `docs/qa/pc22-hyperv-d531c2a9/` (corridas A y B, desinstalación, captura y scripts; sin contraseñas).

## #3574 (`claude/producto-licencias-2`, 0d0a0e4): verify rojo por tiempo, CON carga (28-nov)

- `verify` 1h18m58s: 182 bien, 7 mal, 1 omitido (Playwright 43 min). Los 7 son por tiempo (45 s; uno 120 s):
  - `contrasenas.spec.ts:410`, `:193`, `:284`.
  - `cuatro-cajas.spec.ts:13` (120 s).
  - `fuentes.spec.ts:167`, `:373` (claro y oscuro).
- `windows-installer` 9m31s y `render-images` 2m36s en verde; `verify-product` en cola.
- **No vale para la orden 4:** había 20 corridas en cola y el runner Windows compilaba a la vez; la PC no estaba sin carga. Repetir con la cola vacía antes de tocar límites.
- La cuota de artefactos sigue agotada, así que no hay trazas descargables.

### Repetición sin carga (28-nov, 23:10–23:20, pedido de N1 con el sí de Marcos)

- **Cola:** cancelé unas 40 corridas en cola o recién empezadas (lista en `docs/qa/cola-cancelada-28nov.md`) y luego volví a lanzar la última de cada rama (22).
- **Rerun atascado:** el intento #2 de la #3574 quedó «Queued» desde las 22:44, sin jobs ni botón de cancelar, con los 2 runners en «Idle». GitHub no tenía incidentes.
- **Plan B en la misma PC:** mismo WSL y usuario `nexora`, Node 24.22.3 y pnpm del runner, y commit 0d0a0e4 copiado con un bundle.
  - Postgres 17.11 desechable en :5440, API en :3011 y vista previa en :4183.
  - `CI=true` y `RUNNER_ENVIRONMENT=self-hosted`; los valores de prueba se tomaron de `ci.yml`.
  - Corrí solo `contrasenas.spec.ts`, `cuatro-cajas.spec.ts` y `fuentes.spec.ts`.
- **Carga:** WSL con loadavg 1.07 al empezar; runners sin job; en Windows el proceso que más consumía era el indexador (8 %).
- **Resultado: 18 de 18 en verde en 3,4 min, incluidos los 7 que fallaron.** Los que más tardaron (con el límite de 45 s):

  | Test | Duración |
  |---|---|
  | `cuatro-cajas` (límite 120 s) | 37,7 s |
  | `fuentes:167` | 17,9 s |
  | `fuentes:373` | 15,0–15,7 s |
  | `contrasenas:193/:284/:410` | 6,8–9,5 s |

- **Conclusión:** los 7 fallos de la #3574 fueron por carga de la PC (cola de 20 corridas y Windows compilando), no por el código. No hace falta subir límites.
- **Límite de la prueba:** se corrieron solos los 3 archivos y no después de los otros 180 e2e, así que el estado de la base pudo diferir. Si N1 quiere el `verify` completo en CI, el rerun atascado sigue en cola y correrá cuando GitHub lo asigne.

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

## 30-nov — Orden 4: tiempo agotado en verify (#3660, claude/web-acceso-sistema)

- Test: `tests/e2e/product-onboarding.spec.ts:170` «PC-02 … tres negocios ficticios completan registro, productos, caja, venta y cierre en PWA» (chromium).
- Corrió de 01:20 a 01:28 UTC. Agotó los 480000 ms esperando `getByLabel('Buscar productos')` (línea 270, negocio 2 o siguiente).
- En la misma corrida fallaron también `venta-browser-evidence` móvil y escritorio, por `toHaveCount`, en 11 s. Esos no son por tiempo.
- Carga de la PC: el runner de Linux corría solo este job. El de Windows, en ese rato, corría el windows-installer de #3664. No se midió el CPU.
- Lectura: no parece lentitud. El campo nunca apareció, porque el Punto de venta no abrió para el negocio 2. «Buscar productos» existe igual en producto-nexora y en la rama. **No subir el límite.** Hay que revisar el flujo de esa rama.
- Además, #3660, #3662 y #3663 fallaron en windows-installer, paso 10. Es la reserva de puertos de Windows, ya arreglada en `claude-pc/diag-instalador-pg` (ecd5fa6e6), y #3664 la confirmó en verde.

## 30-nov — Orden 4: dos tiempos agotados en verify (#3668, dot/macgen-nav-a11y-final)

- `tests/calidad-dinero-api.test.ts` › «Cierre de caja > C11 · la cajera no cierra con el efectivo descuadrado sin el PIN de un gerente». Agotó los 30000 ms, hacia las 04:59 UTC.
- `tests/gv-adversarial-independiente.test.ts`: un hook agotó los 60000 ms; salió reportado a las 05:10 UTC.
- Carga de la PC entre 04:43 y 05:10 UTC:
  - El runner de Linux corre un job a la vez, así que solo tenía este.
  - El windows-installer de la misma corrida terminó hacia las 04:49.
  - No hay actividad de Ollama ni eventos de sistema en esa franja.
  - El CPU no se midió.
  - Los tests de promociones vecinos tardaron entre 7 y 8 s cada uno.
- C11 pasó en #3664 (producto-nexora + puertos). Es intermitente, no un fallo fijo.
- **No subir límites con este dato.** Si se repite, hay que medir la carga en ese momento (top en WSL y Get-Counter en Windows).
