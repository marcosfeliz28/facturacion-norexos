# Propuesta de Gemini: «Boutique Editorial» (26-nov, vía Marcos)

Estado: INFORMACIÓN para Dot/ChatGPT, no orden. Marcos aún no eligió estilo (pidió ver las 3 direcciones). Claude nube no implementa diseño; revisa y publica lo que Marcos apruebe.

## Lo que propone (resumen)
Dirección claro/violeta `#6d28d9`, Playfair Display + Inter, CSS propio sin librerías, Lighthouse móvil ≥90 y CLS 0. Paginación de 24 con «Cargar más», rejilla 2 col móvil / 4 escritorio con foto 4:5 `contain`, placeholder para sin foto, buscador sticky con debounce 150 ms (nombre, marca, categoría), chips (solo disponibles, marca sin «Nexora», precio), inicio con hero compacto + 3 tarjetas de área con conteo real, barra inferior fija, ficha con relacionados y barra fija de compra, carrito con pestañas por área y botón sticky de WhatsApp. No tocar catalog.json, precios, carritos ni enlace de WhatsApp.

## Correcciones de Claude nube (obligatorias para quien lo implemente)
1. **CSP:** hoy `style-src 'self' 'unsafe-inline'; font` solo 'self'. Google Fonts externo se bloquea. Autoalojar Playfair e Inter (woff2 en /fonts, subset latino, `font-display: swap`) o pedir a Claude nube cambiar la CSP en render.tienda.yaml; no abrir `*`.
2. **«Envíos en RD»:** no es un dato verificado del negocio. No poner promesas de envío/garantía sin confirmación de Marcos; usar solo «Cotización directa por WhatsApp».
3. **Marca «Nexora»:** 291 productos la tienen genérica y 425 sin marca; ocultarla en el filtro es correcto, pero la marca real se arregla en datos (Norexos 2), no en la UI.
4. **Variantes:** cada talla/tono es un producto aparte (956 de 1 variante). La UI no puede agrupar sin cambiar datos; si Marcos autoriza agrupar, se hace en el generador del catálogo (build-catalog-snapshot), no en el sistema.
5. **«Solo disponibles» por defecto** deja fuera 272 agotados (28 %): mejor mostrarlos al final con badge «Agotado», y que el filtro sea opcional.
6. **Sin foto:** 229 productos; el placeholder debe mostrar marca y nombre, nunca una foto ajena.
7. **Rutas y datos:** las áreas son `maquillaje`, `suplementos`, `fajas-tenis`; ficha `/p/<slug>`; catálogo `{updatedAt, items[]}` con `variants[{label,price,availability}]`. No tocar api.ts, cart.ts, orders.ts, types.ts.
8. **Indexación:** el sitio sigue cerrado (VITE_INDEXABLE=0) y los números de WhatsApp están pendientes (el botón debe mostrar «configuración pendiente»).
9. **Entrega:** rama `dot/*`, capturas 390 y 1440 por pantalla, y Marcos aprueba cada una.
