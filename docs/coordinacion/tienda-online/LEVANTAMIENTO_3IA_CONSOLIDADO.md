# Levantamiento de diseño de la tienda: consolidado (26-nov)

Fuentes: Gemini (propuesta «Boutique Editorial»), DeepSeek (nota 3.2/10, 10 ejes, 15 mejoras, 3 direcciones). ChatGPT/Dot: pendiente. Esto es información para Dot; Marcos aprueba y Claude nube solo revisa y publica.

## Coinciden las dos IA (alta confianza)
1. Paginar (24 por página, «Cargar más»): Maquillaje mide ~108.000 px en móvil.
2. Rejilla de 2 columnas en móvil / 4 en escritorio, foto cuadrada o 4:5 con `object-fit: contain` y relleno (no `cover`).
3. Buscador grande fijo arriba + chips (disponibles, marca, precio) y orden.
4. Placeholder de marca para los 229 productos sin foto; nunca una foto ajena.
5. Hero compacto + tarjetas de área + novedades en el inicio; barra inferior fija en móvil.
6. Ficha con galería, badge de disponibilidad, relacionados y barra fija de compra; esqueletos de carga y microinteracciones.
7. Tipografía de marca (serif/sans), paleta con acento violeta `#6d28d9` en la opción clara.

## Diferencias a decidir (Marcos)
- Estilo: A oscuro/dorado, B claro/violeta (Gemini lo escribió completo), C colorido por área. DeepSeek propone Outfit + Plus Jakarta Sans; Gemini Playfair + Inter.
- Carrito: Gemini = pestañas por área; DeepSeek = cajón lateral. Hay 3 carritos separados: el cajón debe mantenerlos separados.

## Verificado por Claude nube contra el catálogo real
- Marca vacía 425; «Nexora» genérica 291 (tenis 238, maquillaje 49, suplementos 4).
- New Balance 740 Gris: precios mezclados 1950 / 2200 según talla (puede ser real; lo revisa Norexos 2, no la UI).
- Todas las fichas son productos de 1 variante; nombres con «Size 8.5» deberían separarse en variante: requiere agrupar en el generador del catálogo (autoriza Marcos) y datos de N2.

## Afirmaciones de las IA que NO son verdad o no están verificadas (no implementar)
- «Envíos a todo RD», «Pago seguro», «Garantía»: no hay datos del negocio; no poner.
- DeepSeek dijo que la ficha es un modal y el botón de comprar es verde genérico: la ficha es una ruta `/p/<slug>`; sí hay botón verde (`.buy`). Su nota 3.2/10 salió de capturas, no del sitio en vivo.
- Ambas sugieren Google Fonts externo: bloqueado por la CSP; autoalojar fuentes.
- DeepSeek pide archivos `.jsx`: el proyecto es TypeScript (`.tsx`) con router propio; no reemplazar `api.ts`, `cart.ts`, `orders.ts`, `types.ts`.

## Siguiente paso
Recibir la respuesta de ChatGPT/Dot, que entregue las 3 direcciones en `dot/*` con capturas 390 y 1440, y que Marcos escoja. Guía maestra: `GUIA_DOT_DISENO_V2.md`.
