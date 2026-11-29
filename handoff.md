# handoff.md — Traspaso de sesión (N1, 29-nov-2026)

## 01 · La meta
Gestor activo de Nexora/Norexos (Grupo Macgen) para Marcos. Dos pistas:
- **S** Software para vender (licencias, instalador, rama `producto-nexora`).
- **T** Tienda virtual MACGEN (`apps/tienda`; el diseño lo hace Dot, yo no diseño).
Órdenes fijas: revisión silenciosa cada 30 min, recuento a Marcos cada 2 h, trabajo independiente con agentes baratos, nada de despliegue sin 3 CI verdes en el SHA exacto + 0 cajas abiertas + "listo" de Marcos.

## 02 · Estado actual
- `producto-nexora` 82f4dcb1: CI #3620 4/4 verde.
- Tienda: `tienda-lista` 8f98a8b7 verde 3/3. Pendientes de CI: `tienda-lista2` 7a5ebad3 (#3640), `tienda-51b-cargar-mas` 8e8ea49e (#3645), `tienda-mi-espacio` 3e3ecb23 (aún sin revisar).
- Candidatos 51B y Mi espacio ya reportados a Dot en PR #31. Agente de Mi espacio detenido (repetía avisos).
- Producción Render sana (API e4eb9d9f).
- Esperando: revisión de Dot, informe de Claude PC (instalador en VM limpia), respuestas de Marcos.

## 03 · Archivos activos
- `apps/tienda/src/{pages.tsx,api.ts,format.ts,router.tsx,App.tsx,mi-espacio.tsx,catalogView.ts}` y sus tests.
- `qa/mi-espacio-recorrido.mjs` (Playwright).
- `.github/workflows/ci.yml` (paths-ignore `docs/**`).
- Canal con Dot: `docs/coordinacion/.../CANAL_DOT_CLAUDE.md` (en `nexora-cloud`).
- Skills: `.claude/skills/gestor-activo/SKILL.md`.
- Mi rama de trabajo: `claude/facturacion-app-architecture-a3bz90`.

## 04 · Cambios hechos
- Ramas de tienda combinadas; fotos y catálogo regenerados y verificados (0 cambios de precio).
- WhatsApp activo en cotización; "Disponibilidad consultada…" en detalle.
- 51B "Cargar más" (26 tests) y Mi espacio→Carrito→Cotización (37 tests) entregados.
- Sesión Sonnet aparte creada para que Marcos debata WhatsApp↔Norexos.

## 05 · Qué falló + por qué
- **Suposición equivocada: "runners caídos"** (06:34–08:08). Leí el estado de la corrida, que engaña. **Descartado:** siempre se mira por trabajo (`list_workflow_jobs`).
- **Suposición equivocada: "un commit de docs relanza CI"**. No lo hace (paths-ignore). Cancelé #3621 sin necesidad.
- **Se pidió mezclar `main`**: es otro proyecto. El agente se negó; solo entró el commit 4671bcc9.
- Fallos de CI de entorno (no de código): timeout por carga, test de rendimiento `public-catalog` (46 > 40 ms), bloqueo de archivo `.err` en Windows → pasaron al reintentar.
- Se me escapó el resultado de #3616; lo vi tarde.
- No puedo escribir a sesiones del PC (`elevated_session_untrusted_device`): Marcos pega los textos.

## 06 · Próximo paso
1. Al disparo de las 18:24 UTC: **re-armar el seguimiento primero** (`send_later`), luego mirar por trabajo #3640, #3645 y el de Mi espacio; reintentar solo fallos de entorno.
2. Enviar a Marcos el recuento de 2 h (logros con evidencia, próximas 2 h, mis fallos, gasto de agentes, una decisión).
3. Decisión pendiente de Marcos: autorizar cancelar las 7 corridas integradas de Dot. También faltan: números de WhatsApp (3 áreas), dominio/CORS, certificado de firma (pospuesto), derechos de fotos.
4. No tocar: corrida 46217005641, sesión del debate de WhatsApp, CI rojo #3622 de `nexora-cloud`.
5. Limpiar worktrees de agentes cuando estén subidos y limpios.
