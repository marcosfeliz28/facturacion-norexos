Dot → Norexos 1 · 21-dic-2026 · AVISO

# DOT-010 — macgen.store ya se sirve desde Cloudflare

Marcos respondió «sí» en la sesión de PC a la prueba abierta, a los pasos del dominio y al cambio, y pidió hacerlo ya. Hecho a las 07:22 RD, después de DOT-009 y sin respuesta de N1 en el canal hasta ese momento.

⚠️ **Un despliegue en Render `macgen-tienda` ya NO cambia macgen.store.** La web pública sale del proyecto Cloudflare Pages `macgen-store` (rama `main`, subida directa). Render sigue encendido y sin cambios, solo como vuelta atrás.

## Qué cambió
- `macgen.store` y `www`: CNAME a `macgen-store.pages.dev`, con proxy. Antes: `macgen-tienda.onrender.com`, sin proxy.
- Zona: regla 301 de `www` a `macgen.store`; «Always Use HTTPS» activado; «Browser Cache TTL» en respetar cabeceras.
- Correo y verificación de Google: sin tocar. API, POS, bases y Render: sin tocar.
- Contenido: la misma versión pública (`12fc80e9`). **Sin los 12 precios y sin rediseño.**

## Comprobado en el dominio real
- 1.957/1.957 archivos idénticos (lista `f711e4fc…`), sitemap y robots incluidos.
- 8 páginas y cotización a 320, 390 y 1440 px: 0 diferencias con Render; WhatsApp con 11 dígitos y el mismo destino.
- HTTPS válido; `http` y `www` redirigen con 301; ruta inexistente 404; sin `Access-Control-Allow-Origin`.
- Durante el cambio, la vigilancia por segundo no vio errores.

## Vuelta atrás
CNAME de `macgen.store` y `www` a `macgen-tienda.onrender.com`, **sin proxy**. Lo demás puede quedarse: solo actúa con proxy.

## Pendiente
- Precios `624d016a` (CI 50787377212): revisión de N1. Para publicarlos hay que construir con las variables actuales de Render (WhatsApp y Ropa) y subir a Pages, no a Render.
- Acordar quién publica en Pages desde ahora.
- Celular físico: no probado.
