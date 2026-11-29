# Correr el CI en la PC de Marcos (runner propio, gratis)

Para qué: los minutos gratis de GitHub se acabaron. Esta PC (Windows, prendida 24/7) puede correr las pruebas sin costo. El código ya está listo: **no cambia nada hasta el paso 4.** Para volver a GitHub basta borrar las variables del paso 4.

Leyenda: **[SOLO MARCOS]** lo haces tú sin ayuda. **[CON CLAUDE]** requiere que la PC esté compartida con Claude por Remote Control.

## Antes de empezar (importante)

- Usa una PC que **no sea la de la tienda**. Si Nexora está instalado ahí, la prueba usa los puertos 3001 y 5434 (los de la tienda) y la corrida se niega o choca.
- Crea un usuario de Windows **normal, sin administrador** (por ejemplo `runner`) y haz todo desde él. Nunca corras el runner como administrador.
- El repositorio es privado: solo el personal de confianza empuja ramas. Nunca guardes secretos de producción (Render, bases) en el repositorio ni en esa PC.

## Paso 1. Crear el runner de Windows en GitHub [SOLO MARCOS]

1. En GitHub: el repositorio › **Settings › Actions › Runners › New self-hosted runner › Windows**.
2. Sigue los comandos que muestra la página (descargar y `./config.cmd`) en la carpeta `C:\actions-runner` (créala con el usuario `runner`).
3. Cuando pregunte etiquetas (labels) escribe: `nexora` (las etiquetas `self-hosted` y `windows` se ponen solas). Resultado: `self-hosted, windows, nexora`.
4. Cuando pregunte «run as service», contesta **N** por ahora (el paso 2 lo instala sin administrador).

## Paso 2. Dejarlo corriendo siempre, sin administrador [SOLO MARCOS]

Opción fácil: **Programador de tareas** de Windows › Crear tarea: ejecutar como el usuario `runner`, desencadenador «Al iniciar sesión» (y configura inicio de sesión automático para ese usuario), acción `C:\actions-runner\run.cmd`, «Ejecutar con los privilegios más altos» **desmarcado**. Si prefieres servicio de Windows de verdad (`config.cmd --runasservice`), eso sí pide administrador una sola vez para instalarlo; el servicio puede correr con la cuenta `runner`.

Necesita en esa PC (instalar una vez, con administrador, por alguien de confianza): Git, **PostgreSQL 17** en `C:\Program Files\PostgreSQL\17` (el job de Windows lo exige y no lo inicia), **NSIS** (`makensis.exe`; el CI solo lo instala con Chocolatey si falta y sin administrador eso falla) y PowerShell 7 (`pwsh`). Node 24 y pnpm los pone el CI solo.

## Paso 3. Segundo runner para Linux [CON CLAUDE o SOLO MARCOS con ayuda]

Los jobs `verify` y `render-images` son de Linux y usan Docker.

1. Abre PowerShell como administrador una vez: `wsl --install -d Ubuntu`. Reinicia si lo pide. Crea un usuario normal de Ubuntu (sin ser root).
2. Instala **Docker Desktop** con la opción «Use WSL 2 based engine» y, en Settings › Resources › WSL integration, activa Ubuntu. (Alternativa: Docker Engine dentro de Ubuntu; el usuario debe estar en el grupo `docker`.)
3. Dentro de Ubuntu instala una vez: `sudo apt-get install -y curl git openssl postgresql-common` y luego `sudo /usr/share/postgresql-common/pgdg/apt.postgresql.org.sh -y && sudo apt-get install -y postgresql-client-17`. El CI ya no necesita `sudo` si el cliente 17 está instalado.
4. Dependencias del navegador de pruebas, una vez: `sudo npx playwright install-deps chromium`. En runner propio el CI ya **no** usa `--with-deps` (no hay sudo en la corrida).
5. En GitHub: **New self-hosted runner › Linux** y repite los pasos de descarga dentro de Ubuntu (`~/actions-runner`). Etiquetas: `nexora` (resultado `self-hosted, linux, nexora`). Instálalo como servicio con `sudo ./svc.sh install <usuario>` y `sudo ./svc.sh start` (el servicio corre como tu usuario, no como root; en WSL2 activa systemd con `[boot] systemd=true` en `/etc/wsl.conf`).
6. Deja Docker Desktop abierto al iniciar sesión (Settings › «Start Docker Desktop when you sign in»).

## Paso 4. Activar [SOLO MARCOS]

Settings › **Secrets and variables › Actions › Variables › New repository variable**:

- `RUNNER_LINUX` = `["self-hosted","linux","nexora"]`
- `RUNNER_WINDOWS` = `["self-hosted","windows","nexora"]`

(Con comillas dobles, tal cual.) Esto **activa** el cambio. Para volver a GitHub: borra las dos variables. Puedes activar una sola (por ejemplo solo Windows).

## Paso 5. Comprobar que está listo [SOLO MARCOS]

Settings › Actions › Runners: cada runner debe decir **Idle** (verde). «Offline» = la PC o el runner está apagado: los jobs quedan en espera «Queued» hasta que vuelva.

## Paso 6. Apagarlo [SOLO MARCOS]

Cierra la ventana de `run.cmd` o detén la tarea/servicio (Windows) y `sudo ./svc.sh stop` (Linux). Para quitarlo del todo: Settings › Runners › ⋯ › Remove, y borra las variables del paso 4 (si no, los jobs esperarán a un runner que no existe).

## Qué asume cada job (lo que el runner debe tener)

| Job | Necesita |
|---|---|
| `verify` (Linux) | Docker (levanta PostgreSQL 17 con `services`; usa el puerto 5434 libre), cliente `postgresql-client-17`, dependencias de Chromium instaladas, puertos libres 3001 y 4173, ~10 GB de disco, curl/git |
| `render-images` (Linux) | Docker con builds de imágenes, curl, openssl, puerto 18080 libre (se cambia con `NEXORA_SMOKE_PORT`), ~10 GB de disco |
| `windows-installer` (Windows) | PostgreSQL 17 (o variable `PGBIN`) con `initdb`, `pg_ctl`, `psql`, `pg_dump`, `pg_restore`; PowerShell 7 (`pwsh`) y 5.1; NSIS instalado de antemano; Git |

Node 24 y pnpm los instala el propio CI (`setup-node`, `pnpm/action-setup`). El espacio de trabajo se limpia con cada `checkout`.

## Seguridad

- Los jobs de runner propio **no corren en `pull_request` de forks** (condición `head.repo.full_name == github.repository`). No quites esa condición.
- Los permisos del workflow son solo lectura (`contents: read`). No agregues secretos a este CI.
- Runner con usuario sin privilegios; sin administrador ni `root` en la corrida.
- En Settings › Actions › General deja «Fork pull request workflows» pidiendo aprobación y no permitas a colaboradores externos.
- Un runner propio ejecuta el código de la rama: solo personas de confianza deben poder empujar.

## Riesgos y límites

- La PC tiene que estar **prendida y con internet**; si se apaga, el CI se queda en espera (y no despliegues sin los 3 CI en verde).
- Un runner hace **un trabajo a la vez**: `verify` (~35 min) + `render-images` + `windows-installer` se hacen en fila si hay un solo runner por sistema. El CI viejo de la misma rama se cancela al empujar de nuevo.
- Actualizar el runner de vez en cuando (GitHub lo actualiza solo; si queda muy viejo deja de recibir trabajos).
- El estado persiste entre corridas (caché de pnpm, imágenes Docker): limpia disco con `docker system prune` de vez en cuando.
- Si una corrida muere a media prueba pueden quedar procesos de PostgreSQL/Playwright vivos; reinicia el runner. En Windows el CI no los mata (podría tocar una base real de la PC).
- Docker Desktop publica el puerto 5434 también en Windows: otra razón para no usar la PC de la tienda.
