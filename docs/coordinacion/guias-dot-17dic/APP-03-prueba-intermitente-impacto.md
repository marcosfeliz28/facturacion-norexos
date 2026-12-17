# APP-03 · Prueba intermitente `tests/e2e/impacto.spec.ts:95`

Rama: `dot/impacto-diagnostico` desde `origin/nexora-cloud`. Lee `00-LEEME-REGLAS-Y-ORDEN.md`.

## Problema

La prueba «presupuesto: la demostración anima sin tareas largas ni saltos (CLS 0)» falla a veces: una **tarea larga de 62 ms** contra un **umbral de 50 ms**. Es intermitente.

## Reglas especiales

- **No bajes ni subas el umbral, no marques la prueba como `skip`/`fixme`, no agregues reintentos para taparla.** Cambiar el umbral solo lo decide Marcos.
- `tests/e2e/**` es de Norexos 1: aquí **solo diagnosticas y propones**; el arreglo, si es de la prueba, lo aplica Norexos 1. Si el arreglo es de la **aplicación** (algo que de verdad bloquea el hilo 62 ms), sí puedes arreglar el código.

## Pasos

1. Corre la prueba **aislada** (`playwright test tests/e2e/impacto.spec.ts -g "presupuesto" --repeat-each=30`, sin otras pruebas en paralelo, `--workers=1`, `--trace off`). Anota cuántas de 30 fallan y la duración de cada tarea larga.
2. Repite con la carga del runner propio (otro trabajo corriendo a la vez) para ver si la falla depende de la máquina ocupada.
3. Captura **qué** ocupa esos ~62 ms: usa `PerformanceObserver` con `longtask` y atribución (`attribution`), o un perfil del hilo principal (Chrome tracing en una corrida aislada). Distingue: (a) arranque/compilación de JS, (b) la animación o recharts, (c) recolección de basura, (d) la propia medición de la prueba.
4. Mira cómo la prueba define la ventana de medición (`t0`, `t1`, tras `waitForTimeout(1500)`): ¿una tarea de calentamiento cae dentro de la ventana?
5. Escribe `docs/coordinacion/DIAGNOSTICO_IMPACTO_95.md`: tasa de fallo, distribución de duraciones, causa más probable con evidencia, y **tres opciones** (arreglar la causa en la app; ajustar la ventana de medición; decisión de umbral para Marcos), con tu recomendación.
6. Si la causa es del código de la app y el arreglo es claro y pequeño, hazlo en la rama con su evidencia antes/después (misma prueba, 30 repeticiones, 0 fallos).

## Hecho cuando

Documento de diagnóstico con números reales, y (si aplica) un arreglo de app con 30/30 verdes. Di claramente si la causa resultó ser la máquina y no el código.
