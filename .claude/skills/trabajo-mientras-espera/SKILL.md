---
name: trabajo-mientras-espera
description: Orden de Marcos (27-nov-2026) para Norexos 1. Úsalo SIEMPRE que algo quede esperando (un CI, un despliegue, una respuesta de Marcos, de Dot, de Claude PC o de N2, un agente en segundo plano): antes de terminar el turno hay que dejar trabajo útil en marcha.
---

# Trabajo mientras espero (orden de Marcos, 27-nov-2026)

Esperar sin hacer nada es una falla. Cada vez que algo quede en espera, antes de cerrar el turno:

1. **Busca al menos 2 tareas útiles que no dependan de lo que se espera** y lánzalas con agentes de bajo costo (Haiku para revisar/leer/contar; Sonnet para construir y probar). Varias a la vez si son independientes.
2. **Si lo que falta depende de Marcos**, igual avanza: deja preparado todo lo que se pueda (borradores, ramas listas, guías, prompts para otras IA, paquetes de evidencia) para que su respuesta sea un «sí» de un clic, y pregúntale en una línea.
3. **Si depende de otra guía o IA** (Dot/ChatGPT, Gemini, DeepSeek, Claude PC, N2), escríbele o déjale la orden en su canal y sigue con otra cosa.
4. **Programa la revisión** de lo que espera (send_later) en vez de quedarte mirando.

## Dónde buscar tareas (en orden)
- Ramas listas que solo necesitan pruebas o mezcla (`nexora-cloud`, `producto-nexora`, instalador, panel, tienda, API del catálogo).
- Arreglos chicos que destraban CI o publicación (lockfiles, pruebas sensibles al entorno, cuotas).
- Tienda online: fotos reales faltantes, datos del catálogo, SEO apagado hasta el lanzamiento, revisiones en vivo de solo lectura.
- Documentos para la dueña y para las otras sesiones (base del sistema, guías, decisiones).
- Pendientes de `docs/operacion/PENDIENTES-DUENA.md` que N1 pueda adelantar.

## Límites que siguen igual
- Nada de dinero, datos del negocio ni despliegues en vivo sin las reglas de siempre (3 CI en verde en el SHA exacto, 0 cajas abiertas, aceptación de Marcos).
- No diseñar la tienda (lo hace Dot); no tocar mercancía (es de N2).
- Cuidar el disco: un worktree por agente y borrarlo al terminar.
