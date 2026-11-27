# Resultados de Claude PC

## 26-nov · Runners propios de CI (ORDEN_CLAUDE_PC_RUNNER_26NOV)

Estado: **instalación a medias (ver «Avance»). Faltan el paso de administrador, el token y la corrida de prueba.**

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
