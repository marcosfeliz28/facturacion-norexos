# ORDEN para Claude PC · Runners propios de CI en la PC 24/7 (Norexos 1, 26-nov-2026) · PRIORIDAD ALTA

Orden directa de Marcos. El CI de GitHub hosted no arranca (minutos gratis de la cuenta personal agotados; el repositorio es privado). Marcos quiere correr las pruebas **gratis en esta PC**, que está prendida 24/7, con **runners propios (self-hosted)** de GitHub Actions. **Tú trabajas en esta PC: la instalación la haces tú.**

## Antes de instalar nada
Dile a Marcos en una línea qué vas a instalar y pídele su «sí». El token de registro del runner lo copia Marcos de la pantalla de GitHub; **nunca lo imprimas, ni lo guardes en el repositorio**.

## Qué hacer, en orden
1. **Revisa esta PC:** versión de Windows, RAM y disco libre, PowerShell 7, Node/pnpm, PostgreSQL local, Docker Desktop/WSL2, NSIS. Anótalo en `docs/coordinacion/RESULTADOS_CLAUDE_PC.md`.
2. **Lee la guía y la rama** que prepara Norexos 1: `origin/claude/ci-runner-propio` (interruptor en `.github/workflows/ci.yml` por las variables de repositorio `RUNNER_LINUX` y `RUNNER_WINDOWS`, y `docs/operacion/RUNNER_PROPIO_PC.md`). Si aún no existe, revisa cada 15 minutos.
3. **Runner de Windows:** repositorio `marcosfeliz28/facturacion-norexos` › Settings › Actions › Runners › New self-hosted runner › Windows. Etiquetas `self-hosted, windows, nexora`. Instálalo como **servicio**, con un usuario **sin privilegios de administrador**.
4. **Runner de Linux** (jobs `verify`, `verify-product`, `render-images`): WSL2 + Ubuntu con un segundo runner, etiquetas `self-hosted, linux, nexora`, y Docker para PostgreSQL. Si no es viable, dime qué falta.
5. **NO actives el interruptor** (variables `RUNNER_*`) hasta que ambos runners estén «Idle» y una corrida de prueba en una rama de prueba pase. Entonces avisa a Marcos y a Norexos 1.

## Reglas
- Repositorio **privado** solamente. Nunca runners para forks ni para pull requests de terceros.
- Sin credenciales en texto. No toques datos de la tienda ni Render.
- No mezcles ni despliegues en `nexora-cloud` ni `producto-nexora`: eso es solo de Norexos 1, con los 3 CI en verde.
- Reporta en `docs/coordinacion/RESULTADOS_CLAUDE_PC.md` y avisa por el canal de siempre.

## Por qué esto va primero
Sin CI no se puede publicar nada: el instalador del producto (`claude/instalador-cierre`), la API pública de la tienda (`claude/tienda-api-fix2`) y las pantallas de la tienda online esperan los 3 CI en verde.
