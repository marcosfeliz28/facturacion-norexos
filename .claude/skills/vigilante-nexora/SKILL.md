---
name: vigilante-nexora
description: Vigilancia y auto-reparación de Nexora POS en producción (Render + CI de nexora-cloud). Úsalo en la rutina programada del vigilante, o cuando una alerta del vigilante pida arreglar algo. Revisa, arregla solo lo que es seguro arreglar sin la dueña, y avisa de lo demás.
---

# Vigilante Nexora — revisar, arreglar lo seguro, avisar

Orden de Marcos (28-nov-2026): «que tú me des la alerta, pero que lo trabaje y lo arregle solo».
Responde siempre en español y corto. **Nunca** imprimas credenciales, no inicies sesión en la app y no cambies datos ni variables de entorno.

Datos: repo `marcosfeliz28/awesome-outbid`, rama de producción `nexora-cloud`. Sitio `https://nexora-pos-web.onrender.com` (API en `/api`). Render: workspace `tea-db3f7ofavr4c739hsgi0`, API `srv-db3fep59fdbs73dic6n0`, web `srv-db3feel9fdbs73diarn0`. El CI («FitStore checks») corre en **runners propios de la PC** (`pc-nexora-linux`, `pc-nexora-windows`). Jobs: `verify`, `windows-installer`, `render-images`.

## 1. Revisar
1. `GET /api/health` → `{"status":"ok"}` y la web principal → 200. Si falla, reintenta a los 30 s (Render puede tardar en despertar).
2. Render: último deploy de API y web (`list_deploys`, limit 2). Logs de la API de las últimas 2 h (`list_logs` con `statusCode: ["5.*"]` y con texto `error|Exception|FATAL|ECONN|P1001`).
3. CI: último run de `nexora-cloud`. **Antes de decir que está trabado, mira los jobs** (`list_workflow_jobs`): `queued` sin `runner_name` = ningún runner lo tomó; `in_progress` = va bien, déjalo.
4. Commit desplegado contra el head de `nexora-cloud`. Si lo que va después del desplegado es solo `docs/**`, `.claude/**` o `.github/**`, **no** es atraso (regla del 27-nov).

## 2. Arreglar solo (sin preguntar)
Cada arreglo se intenta **una sola vez** por run. Después de arreglar, vuelve a revisar y avisa qué hiciste.

| Problema | Arreglo automático |
|---|---|
| Un job del CI falló por infraestructura: runner perdido, timeout de red o de descarga, `ECONNRESET`, disco lleno del runner, job cancelado por su cuenta | `actions_run_trigger` → `rerun_failed_jobs` |
| Un run quedó a medias porque llegó un push más nuevo de la misma rama | Nada: el más nuevo manda |
| Un deploy de Render en `build_failed` / `update_failed` por causa pasajera (npm o registro caído, timeout, OOM al compilar) **y** el CI está verde en ese mismo commit | `trigger_deploy` del **mismo commit** que falló, una vez |
| API caída (health falla 2 veces) y el último deploy `live` es un commit verde | `trigger_deploy` del **commit que está live**, para reiniciar con código ya probado. Ya está caída, así que reiniciarla no corta cajas |
| Web caída y la API sana | `trigger_deploy` del web con el commit que está live |

## 3. No arreglar solo: preparar y avisar
- **Prueba de código roja en el CI** (falla de verdad, no de infraestructura): lee el log del job (`get_job_logs`, `failed_only`), encuentra la causa y prepara el arreglo en una rama `claude/vigilante-<fecha>` con su prueba. **Push solo a esa rama** y avisa con el enlace. No mezcles en `nexora-cloud`: lo decide la dueña o la sesión principal (`desplegar-nexora`).
- **Desplegar un commit nuevo**: nunca desde el vigilante. Exige comprobar que no hay cajas abiertas y eso requiere iniciar sesión (prohibido aquí). Avisa: «hay código verde sin desplegar».
- **CI en cola más de 60 min sin runner**: es la PC apagada o sin runners. No se arregla desde la nube. Avisa: «enciende la PC / revisa los runners».
- **Errores 500 o excepciones con la API viva**: no reinicies, porque podría haber cajas abiertas. Junta la ruta, el error y la hora, propón la causa y, si es código, prepara la rama como arriba.
- **Base de datos** (P1001, conexiones agotadas, disco): solo avisa. No toques Postgres.
- Cualquier cosa que toque ventas, caja, precios, márgenes o migraciones → regla de dinero de CLAUDE.md: solo avisar.

## 4. Avisar
- Todo bien y nada arreglado → responde «Todo bien» más la hora, **sin** notificación.
- Arreglaste algo → notificación: qué falló, qué hiciste y si quedó bien.
- No se puede arreglar solo → notificación con ALERTA: qué falla, desde cuándo y qué hace falta de la dueña (máximo 3 líneas).
- Nunca alertes por algo que no verificaste (p. ej. CI «trabado» sin mirar los jobs).
