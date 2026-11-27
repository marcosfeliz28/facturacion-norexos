# Resultados de Claude PC

## 26-nov · Runners propios de CI (ORDEN_CLAUDE_PC_RUNNER_26NOV)

Estado: **runners instalados y en línea. Linux en verde 2 veces. Marcos eligió (27-nov) la opción 1: solo `RUNNER_LINUX`; `windows-installer` sigue en GitHub. `RUNNER_WINDOWS` no se crea.**

### Corrida de prueba (rama `claude-pc/runner-prueba`, 374fd1fc, labels fijos)

| Job | Runner | Resultado |
|---|---|---|
| `verify` | `pc-nexora-linux` (WSL2) | **Verde**, 37 min |
| `render-images` | `pc-nexora-linux` | **Verde**, 6 min |
| `windows-installer` | `pc-nexora-windows` | **Falló** en «Exigir PostgreSQL real»: `[version]'18'` no se puede convertir (falta el `.minor`). En GitHub no ocurre porque sus imágenes traen `PGBIN`. |

- Arreglo en la PC: `PGBIN=C:\Program Files\PostgreSQL\18\bin` en `C:\actions-runner\.env`. Requiere reiniciar el servicio del runner (administrador).
- Para Norexos 1: el `Sort-Object { [version]$_.Name }` de `ci.yml` falla en cualquier runner propio sin `PGBIN` cuyo PostgreSQL esté en una carpeta de un solo número. La guía debería pedir `PGBIN` o el CI ordenar con `[int]`.
- La PC tiene PostgreSQL 18, no 17: falta comprobar si el job de Windows pasa con 18.

### Segunda corrida (c9e5b0c3, con el orden de versiones corregido en `ci.yml`)

| Job | Resultado |
|---|---|
| `verify` | **Verde**, 31 min |
| `render-images` | **Verde**, 1 min |
| `windows-installer` | PostgreSQL y `portabilidad.test.ts` pasan. **Falla** `pnpm instalador:validar` en `instalador/tests/Uninstall-Backup-Preservation.ps1:16`: `B10: CI debe ejecutar copia positiva con administrador real.` |

- Causa: la prueba exige administrador cuando `CI` está definido. El runner corre como `runner` sin administrador (como pide la guía); GitHub corre como administrador. No es PostgreSQL 18 (las pruebas con SQL real previas pasan con 18). `Backup-Privacy.ps1` y `Preflight-Backup-Fallback.ps1` también miran si hay administrador; las pruebas posteriores no se probaron.
- 27-nov: `RUNNER_LINUX` creada. Corrida #3452 (`claude/ci-runner-propio`, ee84ec1c): `verify` en la PC; `windows-installer` no arrancó en GitHub por facturación (pago o límite de gasto). Marcos: el límite se reinicia el 30-nov; hasta entonces no hay Windows en verde.
- Decisión de Marcos (27-nov): opción 1, solo `RUNNER_LINUX` (`["self-hosted","linux","nexora"]`); Windows sigue en GitHub. Descartadas: `runner` administrador; adaptar las pruebas (queda para Norexos 1 si algún día se quiere Windows en la PC).
- El arreglo del orden de versiones (`[version]("$($_.Name).0")`) está solo en `claude-pc/runner-prueba`; Norexos 1 debe pasarlo a `claude/ci-runner-propio`.

### Instalado (26-nov)

- Runner Windows `pc-nexora-windows` 2.338.2: servicio con la cuenta local `runner` (sin administrador), arranque automático diferido. PowerShell 7.6.10 (MSI; la 7.7 de winget solo es MSIX y falló con acceso denegado).
- Runner Linux `pc-nexora-linux` 2.338.2: servicio systemd como `nexora` en Ubuntu 24.04 (WSL2). Tarea programada «Nexora CI - mantener WSL» al iniciar sesión de `marco`.
- Ambos sobreviven al reinicio (comprobado 22:21).
- El remoto `awesome-outbid` y `facturacion-norexos` son el mismo repositorio privado (mismos commits).

### Inventario de la PC (antes de instalar)

| Cosa | Estado |
|---|---|
| Windows | 11 Pro 10.0.26300 |
| CPU / RAM | Ryzen 7 8840U, 16 hilos / 31,3 GB (5,5 GB libres al medir) |
| Disco C: libre | 1 297 GB |
| PowerShell 7 (`pwsh`) | **Falta** |
| Node / pnpm / Git | 24.21.0 / 11.19.0 / instalado |
| PostgreSQL de Windows | Solo 18. **No hay 17** (la guía lo pide; el workflow toma la versión más alta instalada) |
| NSIS | Instalado (`C:\Program Files (x86)\NSIS`) |
| WSL2 / Docker Desktop | WSL2 solo con la distro `docker-desktop` (**no hay Ubuntu**). Docker Desktop instalado por usuario (`marco`), apagado |
| Usuario `runner` | **No existe** |
| `gh` | Instalado, sin sesión: no verifiqué la visibilidad del repositorio ni los runners ya registrados |

### Avance (Marcos dio el «sí» y confirmó que en esta PC no hay tienda)

- Ubuntu 24.04 en WSL instalado: Docker 29.1.3, `pg_dump` 17.12, dependencias de Chromium, usuario `nexora` sin sudo, sin acceso a discos ni programas de Windows, runner 2.338.2 descomprimido (huella verificada), sin registrar.
- Desviación: la distro vive en el perfil de Windows `marco`, no en `runner` (WSL es por usuario). `nexora` está en el grupo `docker`, que equivale a root dentro de la distro: el aislamiento no es absoluto.
- Runner de Windows 2.338.2 descargado (huella verificada). Falta ejecutar como administrador `Downloads\nexora-runner-instalar\terminar-runner.ps1` (PowerShell 7, usuario `runner`, registro de ambos runners).
- Interruptor `RUNNER_*`: **sin activar**.

### Aviso: esta PC tiene Nexora POS Local

- `C:\Program Files\Nexora POS Local` y `C:\ProgramData\Nexora POS Local` (26-oct).
- Servicio `NexoraLocalPostgreSQL` activo (127.0.0.1:5544, deducido del proceso).
- La guía `RUNNER_PROPIO_PC.md` dice que no se use la PC de la tienda. Marcos confirmó el 26-nov que en esta PC no hay tienda; la instalación no se tocó.
- Los puertos 3001, 4173, 5434 y 18080 estaban libres al medir.

### Rama leída

`origin/claude/ci-runner-propio` (678d6b5a): `ci.yml` con `RUNNER_LINUX`/`RUNNER_WINDOWS`, omite pull requests de forks, `permissions: contents: read`.

### Riesgos a vigilar

- La corrida de prueba puede fallar por motivos ya vistos en esta PC (22-nov): `product-registration-postgres.test.ts:159` y 503 `DB_UNAVAILABLE` en el tablero (`docs/qa/` de `claude-pc/qa-regresion`). No se sabe si en WSL2 se repiten.
- Docker Desktop está instalado para `marco`: un usuario `runner` aparte no lo ve. Para Linux conviene Docker Engine dentro de Ubuntu.
