# Reglas fijas de rendimiento (orden de Marcos, 18-dic-2026)

Valen desde hoy para todo trabajo de código en este repo: Claude, ChatGPT/Dot, Gemini y agentes. Se aplican **donde tengan sentido**, en una rama, con pruebas, y el informe dice en una línea qué se cambió en cada punto y cuáles no aplican.

1. **Consultas N+1:** busca y arregla los bucles que piden a la base de datos una vez por fila. Usa `include`/`select` anidados de Prisma, `findMany` con `in`, o `createMany`/`updateMany`.
2. **Índices:** pon índice en las columnas por las que se busca, se filtra o se ordena. La migración se escribe y se prueba en la rama; **nunca se corre en producción** sin el «sí» de Marcos y Norexos 1.
3. **Caché de lo que casi no cambia:** catálogos, configuración, listas fijas (TTL corto, ETag o `Cache-Control`). Nunca se guarda en caché un precio, una existencia o un total de dinero de forma que la caja o una cotización vean un dato viejo.
4. **Carga diferida de imágenes:** toda imagen que no se ve al abrir la pantalla lleva `loading="lazy" decoding="async"` y `width`/`height`. La imagen principal de arriba se queda sin carga diferida.
5. **Respuesta instantánea con vuelta atrás (optimistic UI):** la pantalla cambia antes de que conteste el servidor y vuelve atrás con un aviso si falla. **Nunca** en cobros, pagos, ventas, cierres o cuadres de caja, anulaciones, devoluciones, NCF ni inventario.

Estas reglas no cambian las de `CLAUDE.md` y `AGENTS.md`: ni precios, ni márgenes, ni la forma de comprar o facturar, ni despliegues sin los 3 CI y el «listo» de Marcos.
