# graphify
- **graphify** (`~/.claude/skills/graphify/SKILL.md`) - any input to knowledge graph. Trigger: `/graphify`
When the user types `/graphify`, use the installed graphify skill or instructions before doing anything else.


# Nemotron (NVIDIA, gratis) para ahorrar tokens
Cuando Marcos diga "usa Nemotron" (o para borradores, resúmenes y código simple), delega con:
`& "$env:USERPROFILE\.fcc\ask.ps1" "prompt" [modelo]` — enciende Free Claude Code si está apagado, prueba Nemotron 3 Ultra y si falla usa 3.5 Super. Revisa lo que devuelva antes de usarlo. Nunca escribas la clave de NVIDIA; si falla la autenticación, pídele que la renueve en el panel de Free Claude Code.
- **Nemotron es nuestro auxiliar en los trabajos grandes, sin que Marcos lo pida**: auditorías de muchos archivos, tandas de textos (Instagram, correos, fichas de tienda), traducciones, resúmenes de registros o documentos largos. Mándale el material con comandos (sin leerlo tú) y revisa solo lo que señale. En arreglos pequeños no compensa.
- **Nunca le mandes datos del negocio** (ventas, clientes, empleadas, costos, caja, existencias ni nada del POS), y úsalo solo en la PC (orden de Marcos, 21-dic-2026).
- Nunca uses lo suyo sin revisar: código que se va a usar, datos de nutrición, nada que se publique o toque dinero.
- Lección del 20 dic 2026: en la auditoría de comefeliz, casi todos sus hallazgos eran falsos al mirarlos en el código. Sirve de primer filtro, no de veredicto.
- DeepSeek-R1 7B local (Ollama) no sirve para auditar: inventa errores y se contradice. Gemini CLI 0.74.1 está instalado desde el 20 dic 2026 (comando `gemini`); hasta que Marcos inicie sesión con Google la primera vez, no se puede usar.
- El Ultra suele dar 529 (saturado); el Super funciona. Con respuestas largas usa max_tokens alto (piensa antes de escribir; con 4000 devolvía vacío).

# Los 4 skills automáticos (pedido de Marcos, 20 dic 2026)
En toda web o pantalla, úsalos sin que Marcos lo pida, y con Nemotron como auxiliar en los trabajos grandes (sección de arriba):
1. **Playwright CLI**: abrir la web, hacer clic, rellenar, revisar y capturar como un usuario real (320, 390 y 1440 px). Instalado el 20 dic 2026 (`npm i -g @playwright/cli`, skill `playwright-cli`); abre con `playwright-cli open <url> --browser=msedge`. Si falta en un equipo o se rompe, reinstálalo siempre sin preguntar.
2. **Impeccable** (`impeccable`): critique, audit y polish del diseño.
3. **Skills de Emil Kowalski** (`emil-design-eng`, `animate`, `choreograph`, `mobile-native`, `review-animations` y los demás de emilkowalski/skills): detalles, movimiento y sensación nativa en el celular.
4. **Taste Skill** (`taste-skill`, `taste-copywriting`): diseño moderno, espacios, composición y textos.

# Skills al empezar (evaluados el 20 dic 2026)
Antes de cada tarea, carga los skills que le toquen:
- **Cualquier código**: `ponytail` (cambio mínimo). Errores: `superpowers:systematic-debugging`. Antes de decir "listo": `superpowers:verification-before-completion`. Revisar un cambio: `ponytail-review` o `code-review`; todo el repo: `ponytail-audit`.
- **App Come Feliz (Expo)**: `animate-expo`, `emil-design-eng`, `impeccable` (critique, audit, polish), `review-animations`, `break-ui` (datos extremos), `interrupt-ui`.
- **Webs**: `taste-skill`, `animate`, `animation-performance`, `fix-layout-shift`, `mobile-native`, `choreograph`.
- **Textos**: lo que Marcos envía como suyo, con `modo-humano-360` o `escritura-humana`; textos de botones y pantallas, con `taste-copywriting`. Volantes de Instagram: `volante-marcos-feliz`.
- **Planes largos**: `superpowers:writing-plans`; tareas independientes en paralelo: `superpowers:dispatching-parallel-agents`.
- No aplican a sus proyectos: `write-swift`, `ask-sonner`, `remote:*`, `gta6-faceless-clipping-page` y los de nóminas e impuestos de `small-business`.

<!-- Karpathy Skills (multica-ai/andrej-karpathy-skills @ 2c60614), copiado tal cual; revisado por Nexora 4 -->
# CLAUDE.md

Behavioral guidelines to reduce common LLM coding mistakes. Merge with project-specific instructions as needed.

**Tradeoff:** These guidelines bias toward caution over speed. For trivial tasks, use judgment.

## 1. Think Before Coding

**Don't assume. Don't hide confusion. Surface tradeoffs.**

Before implementing:
- State your assumptions explicitly. If uncertain, ask.
- If multiple interpretations exist, present them - don't pick silently.
- If a simpler approach exists, say so. Push back when warranted.
- If something is unclear, stop. Name what's confusing. Ask.

## 2. Simplicity First

**Minimum code that solves the problem. Nothing speculative.**

- No features beyond what was asked.
- No abstractions for single-use code.
- No "flexibility" or "configurability" that wasn't requested.
- No error handling for impossible scenarios.
- If you write 200 lines and it could be 50, rewrite it.

Ask yourself: "Would a senior engineer say this is overcomplicated?" If yes, simplify.

## 3. Surgical Changes

**Touch only what you must. Clean up only your own mess.**

When editing existing code:
- Don't "improve" adjacent code, comments, or formatting.
- Don't refactor things that aren't broken.
- Match existing style, even if you'd do it differently.
- If you notice unrelated dead code, mention it - don't delete it.

When your changes create orphans:
- Remove imports/variables/functions that YOUR changes made unused.
- Don't remove pre-existing dead code unless asked.

The test: Every changed line should trace directly to the user's request.

## 4. Goal-Driven Execution

**Define success criteria. Loop until verified.**

Transform tasks into verifiable goals:
- "Add validation" → "Write tests for invalid inputs, then make them pass"
- "Fix the bug" → "Write a test that reproduces it, then make it pass"
- "Refactor X" → "Ensure tests pass before and after"

For multi-step tasks, state a brief plan:
```
1. [Step] → verify: [check]
2. [Step] → verify: [check]
3. [Step] → verify: [check]
```

Strong success criteria let you loop independently. Weak criteria ("make it work") require constant clarification.

---

**These guidelines are working if:** fewer unnecessary changes in diffs, fewer rewrites due to overcomplication, and clarifying questions come before implementation rather than after mistakes.

<!-- Fin del bloque copiado tal cual del CLAUDE.md de la PC de Marcos (21-dic-2026). En la nube no existen ask.ps1, Gemini CLI, Edge ni playwright-cli: esas líneas solo aplican a sesiones en la PC. -->

# Instrucciones para Claude en este repositorio

1. **Ponytail siempre activo** (orden de la dueña, 13-oct-2026): al empezar cada sesión carga el skill `ponytail` (nivel `full`) y mantenlo activo hasta que la dueña diga «stop ponytail». Sirve para el cambio más pequeño que resuelva el problema y respuestas cortas.
2. Lee `AGENTS.md`, `docs/coordinacion/INSTRUCCIONES_ACTUALES.md` y `docs/operacion/PENDIENTES-DUENA.md` antes de tocar nada; para entrar al sistema usa `docs/coordinacion/claude-nube/entrar.py` (lee NEXORA_CLAUDE_USER y NEXORA_CLAUDE_PASSWORD del entorno). Responde a la dueña en español.
3. Reglas de dinero que no cambian: margen = (precio − costo)/precio sin restar ITBIS; mínimo 15 %; no cambiar precios en el sistema por una oferta (la caja aplica el descuento); no tocar lo que la dueña contó o modificó ayer u hoy sin un conteo nuevo suya.
4. Despliega en Render Claude (nube), con los 3 CI en verde (`verify`, `windows-installer`, `render-images`). **Diseño (orden de Marcos, 14-dic-2026, reemplaza la del 17-nov):** Claude diseña: la sesión de diseño de Claude («MacGen: rediseño visual») es la directora de arte y decide la dirección; ChatGPT/Dot y los agentes construyen siguiendo sus órdenes en todo (ramas `dot/*`, `chatgpt-*`, `claude/*`). Norexos 1 revisa que no rompa caja, cobro, datos ni seguridad y publica con los 3 CI en verde y la aceptación de Marcos. Nada de API, base de datos ni dinero en las ramas de diseño; en la tienda no se cambia la forma de comprar ni de facturar.
5. Nunca imprimas ni repitas credenciales.
6. **Instructivo fijo de verificación** (orden de la dueña, 18-oct-2026): todo cambio del negocio en suplementos, maquillaje y fajas (entradas, salidas, ventas, facturas, traspasos, ajustes o cualquier modificación en el sistema o la base de datos) se verifica **3 veces** con métodos independientes antes de aplicarlo y otra vez después; los conteos contra el sistema, **4 veces**. Aunque cueste más tokens. Se le muestra a la dueña el resultado y se aplica solo con su confirmación. Procedimiento y programa: skill `mercancia` (`.claude/skills/mercancia/SKILL.md`); bitácora en `docs/operacion/bitacora-mercancia.jsonl`.
7. **Alcance de ponytail y reparto de trabajo** (orden de la dueña, 29-oct-2026): ponytail aplica al código que escribo y al largo de mis respuestas; **no** a cuánto trabajo reparto. Con capacidad libre (PC local, Taller), la meta es mantenerla ocupada: la cola de `docs/coordinacion/COLA_LOTE_LOCAL.md` lleva siempre al menos 8 tareas por delante y se repone antes de que se vacíe. Antes de contestar «no hay nada» a una sesión que pide trabajo, se le deja trabajo nuevo en el mismo ciclo; si una consulta se repite dos veces sin respuesta de trabajo, es una falla y la tercera ya debe tener tareas escritas. Detalle y demás órdenes del día: `.claude/skills/comunicacion/SKILL.md`.
8. **Quién hace qué** (orden de Marcos, 19-nov-2026): Norexos 1 = software, desarrollo, reparación, despliegues y coordinación con ChatGPT/Dot. Norexos 2 = mercancía (entradas, salidas, conteos, cotizar, consultas) y cuadre diario de cajas y cobros. Un solo dueño por tarea; N1 no cambia datos del negocio y N2 no toca código. Detalle en `docs/coordinacion/ROLES_N1_N2.md`.
9. **Rendimiento** (orden de Marcos, 18-dic-2026): todo trabajo de código aplica las 5 reglas de `docs/coordinacion/REGLAS_RENDIMIENTO.md` donde tengan sentido (N+1, índices, caché, carga diferida de imágenes, respuesta instantánea con vuelta atrás). Nunca respuesta instantánea en cobros, ventas, caja ni anulaciones; migraciones de índices no se corren en producción sin su «sí».
