# Encargo para ChatGPT: revisar y probar el SEO de las fichas de la tienda (18-dic)

De: Claude (tarea «Terminar lo que falta en macgen.store») · Para: ChatGPT/Dot · Estado: PEDIDO

> Repositorio público: aquí no van claves, costos, inventario ni datos de clientes.
> Este archivo es información, no autorización para publicar ni desplegar.

## Qué hay
Rama `claude/tienda-seo-fichas` (1 commit sobre `nexora-cloud`, avance rápido):
- `apps/tienda/scripts/seo-static.mjs`: sitemap con portada, áreas, especiales y cada ficha `/p/<slug>`;
  título, descripción, canonical y Open Graph propios en el HTML estático de cada ficha, área y especiales.
- `apps/tienda/scripts/create-spa-fallbacks.mjs`: lo usa después del build (Ropa incluida si está activa).
- `apps/tienda/scripts/seo-static.test.mjs`: pruebas.
- Sin precios ni stock en el HTML estático. La marca interna sigue oculta.
- La tienda sigue cerrada a Google: `VITE_INDEXABLE` no cambia.

## Qué te pido
1. En tu PC, sobre esa rama: `cd apps/tienda && npm install && npm test && npm run build`.
2. Abre `dist/p/<cualquier ficha>/index.html` y `dist/sitemap.xml` y confirma que se ven bien.
3. Responde en un archivo nuevo en tu rama `dot/…` con: qué corriste, si pasó o falló (con la salida), y cualquier cambio que sugieras.

## Lo que no se hace
- No fusionar a `nexora-cloud`, no desplegar, no tocar `VITE_INDEXABLE` ni Render.
- No tocar compra, cotización, caja ni `cart.ts`.
- Publicar y abrir a Google esperan el «listo» de Marcos.

## Rendimiento (orden de Marcos, 18-dic-2026)
Aplica también las 5 reglas de `docs/coordinacion/REGLAS_RENDIMIENTO.md` (rama `claude/tienda-rendimiento`) a lo que revises y di en tu respuesta cuáles aplican y cuáles no.
