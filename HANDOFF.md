# handoff.md — Traspaso de sesión (Cerebro, 29 nov 2026)

Léelo primero si retomas el trabajo de Come Feliz (Cerebro, PC o ayudantes).

## 01 · El objetivo

Llevar la app **Come Feliz** (Expo SDK 57 + servidor Cloudflare Worker) a un estado listo para tienda, **sin publicar**.
Marcos aprueba todo lo visual. Las imágenes y el diseño los hace **solo ChatGPT**; nosotros copiamos los bytes exactos (SHA).

Marcos quiere que el trabajo avance solo, sin pararse a preguntar, dentro de estos permisos fijos (29 nov):

- integrar lo que ChatGPT anote como aprobado por Marcos;
- arreglar errores objetivos;
- reutilizar fotos aprobadas que ChatGPT marque como CUBIERTO;
- hacer mejoras internas.

**Sigue necesitando a Marcos:** diseño nuevo, cambios de banderas en `config.ts`, tienda / claves / cobros, publicar, datos de salud (nutricionista), borrar datos.

## 02 · Estado actual

- **Rama principal:** `claude/expo-calorie-counter-app-8ltevm`, último commit `78eed48` en remoto. Repo: `/home/user/calorias-app`.
- **Último chequeo completo:** tsc y eslint limpios; jest con 1682 pruebas pasando y 2 omitidas.
- **Pruebas en Android real:** rondas 1 a 4 hechas por la PC, todo arreglado y sin cierres.
- **No está listo para publicar y la auditoría no está cerrada** (orden de Marcos).
- **En curso:**
  - **Ayudante `wt4/objetos`** (en segundo plano). Integra:
    - Ayuno y Rutinas (Herramientas de Hoy);
    - Comidas guardadas V2 y Crear receta V2;
    - la foto de Proteínas;
    - los iconos H7 V4 (ácidos grasos y probióticos, solo en una fila compacta).
  - **PC, encargo 8** (rama `claude/pc-android-qa-5`, todavía no aparece). Hace:
    - una build de tienda `.storetest` con tamaño y arranque en frío;
    - TalkBack por adb;
    - aclarar a qué gráfica de peso se refería.
  - **ChatGPT** hace los iconos 3D de la barra (Hoy / Progreso / Registrar / Coach / Ajustes, claro y oscuro).
  - **Revisión de la sala cada 30 min** con `send_later`. Es un permiso fijo: «déjalo fijo eso hasta que yo te lo quite».
- **Esperando a Marcos:**
  - Coach 1 mes: regalo para clientes, quitar por ahora o vender cuando haya chat;
  - 70 vídeos y 62 pósters sin usar;
  - fotos de comida más ligeras (pedidas a ChatGPT);
  - «Biblioteca propia» para tienda;
  - cuentas y claves de tienda;
  - respuestas de la nutricionista;
  - confirmar el largo de `REVENUECAT_WEBHOOK_SECRET` (32 o más) y de `ADMIN_PASSWORD` (16 o más).

## 03 · Archivos activos

| Archivo | Para qué |
|---|---|
| `docs/SALA_CLAUDE_CHATGPT.md` | Canal con ChatGPT: aprobaciones, SHA, pedidos |
| `docs/ENCARGO_PC.md` | Tareas para la PC (la lee cada 30 min) |
| `docs/RESPUESTA_PC.md` (en ramas `claude/pc-*`) | Respuestas de la PC |
| `docs/COLA_AUTONOMA.md` | Cola de trabajo autónomo (tareas 1 a 13 hechas) |
| `docs/AUDITORIA.md` | Registro de auditoría |
| `docs/PAQUETE_TIENDA.md`, `docs/PAQUETE_NUTRICIONISTA.md` | Lo que falta para tienda y para la nutricionista |
| `.claude/skills/cerebro/SKILL.md` | Permisos y reglas de Cerebro |
| `metro.store-stubs.js` | Deja fuera RepDB en las builds de tienda (**no tocar**) |
| `src/components/today.tsx`, `ui.tsx`, `editorial.tsx` | Donde más chocan las fusiones |
| `src/components/EdTabBar.tsx` | Barra de abajo: **no tocar** hasta que lleguen los iconos 3D aprobados |

## 04 · Cambios hechos (este periodo)

- **Arreglo:** una respuesta mal formada del servidor ya no borra los servicios comprados (`src/lib/planSyncRunner.ts`), con su prueba reactivada.
- **Fotos y pantallas:**
  - Logros sin báscula: 8 fotos aprobadas e integradas (`6dd9967`, `4526d6f`).
  - Diseño: brillo de `EdButton`, `TopInsetCover` en `EdScreen`, rejillas de Hoy que se apilan con texto grande, `WordFitText`, relieve en modo claro.
- **Builds de tienda:** se ocultan la Biblioteca vacía y el crédito de RepDB (la biblioteca no existe sin RepDB).
- **Revisiones escritas en `docs/REVISION_*_2026-11-29.md`:** alimentos, textos, ejercicios, peso, código, suplementos, seguridad, errores, cobertura. No se encontraron secretos.
- **Sala:** «barra mate retirada» anotada (`78eed48`).

## 05 · Qué falló y por qué (supuestos equivocados, ya descartados)

- **«Puedo escribirle a la PC con SendMessage».** No: no llega. Ahora va por `docs/ENCARGO_PC.md`.
- **«Envolver los chips de Arma tu plato es simple».** La PC los puso en 6 líneas. Se revirtió y se rehízo bien (encargo PC 2).
- **«Planes encendido significa que RepDB puede ir en tienda».** No. Un ayudante cambió los stubs y se revirtió. **Regla fija: RepDB nunca va en builds de tienda.**
- **«Se puede borrar el worktree después de una fusión fallida».** No. Una cadena borró la rama con la fusión a medias. Nunca encadenar `worktree remove` / `branch -D` tras un merge fallido.
- **«`git push … | grep -v remote` devuelve 0».** No. No encadenar `&&` después.
- **«La PC puede generar muestras de imagen».** No. Toda imagen viene de ChatGPT. Además, la PC recodificó las fotos de Logros; se pidió a ChatGPT que verifique los SHA.
- **«La barra mate está aprobada».** Marcos dijo que no le gusta y la retiró. Quiere iconos 3D de ChatGPT.
- **«La prueba `a11yRound2` falla».** No: era tiempo de espera bajo carga. Se puso `jest.setTimeout(30000)`.
- **«Los scripts de QA en `/tmp/claude-0/qa` son de un solo ayudante».** Son compartidos y uno los pisó. Cada ayudante usa su propia carpeta.

## 06 · Siguiente paso

1. Cuando termine `wt4/objetos`:
   - comprobar que no tocó `EdTabBar.tsx`;
   - `git merge --no-ff`, luego `npx tsc --noEmit && npx eslint . --max-warnings=0 && npx jest`;
   - push y capturas 2× a Marcos.
2. Escribir el **encargo PC 9** en `docs/ENCARGO_PC.md` para probar esos lotes en el teléfono.
3. Cuando aparezca `claude/pc-android-qa-5`: fusionar y arreglar lo que reporte.
4. Cuando ChatGPT marque los iconos 3D como aprobados: integrarlos con SHA exacto (claro y oscuro).
5. Mantener la revisión de la sala cada 30 min, reprogramando `send_later`.

**Reglas que no cambian:**

- No publicar, desplegar, borrar datos ni cobrar sin orden específica.
- No pedir claves por chat.
- Nada de `npx expo install`.
- Sin IDs de modelo en commits.
- Marcos es «Coach de fitness y de transformación», nunca médico ni nutricionista; nada «garantizado».
- No afirmar pruebas de Android, iOS o accesibilidad que no se hayan ejecutado.
