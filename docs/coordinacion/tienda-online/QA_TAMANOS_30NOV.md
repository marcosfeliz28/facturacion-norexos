# QA de tamaños de la tienda · 30 nov 2026

Base: `66606c6d` (rama `claude/web-integrada-30nov`). Compilación estática servida con `vite preview --port 4173`. Solo se midió: no se tocó diseño, código, catálogo ni precios, y no se envió ninguna cotización.

Reproducible: `node apps/tienda/qa/tamanos.mjs` (genera `resultados.json` y PNG; instrucciones en la cabecera del script). Capturas (webp) en `docs/coordinacion/tienda-online/qa-tamanos-30nov/` (carpeta abreviada `qa/` abajo).

## Qué se midió y cómo

Por cada pantalla y ancho, dentro de la página (Chromium headless, Playwright):

- Desborde horizontal: `scrollWidth` contra el ancho nominal del viewport, más rangos de texto cuyo borde derecho supera ese ancho (el viewport se emula con ancho exacto; sin `isMobile`, porque el modo móvil ensancha el viewport cuando hay desborde y lo esconde).
- Texto cortado: elementos con `overflow` oculto cuyo contenido es mayor que su caja; texto con `line-clamp`.
- Solapes: cajas de texto reales (Range) que se intersectan, excluyendo la barra fija.
- Objetivos táctiles menores de 44 px: `a, button, input, select, summary, [role=button]`. Se ignoran enlaces en línea dentro de un párrafo.
- Barra inferior móvil: al final de la página, elementos que quedan bajo la barra.
- Imágenes: deformación (`object-fit: fill` con proporción distinta), recorte excesivo (`cover` perdiendo más del 25 %) e imágenes rotas.
- Contraste (WCAG 2.x): fondo sólido por cálculo. Sobre imagen o degradado se oculta el texto, se captura el fondo y se mide el 5 % peor de los píxeles.
- Botones y enlaces sin nombre accesible, foco visible (12 pulsaciones de Tab), errores de consola, respuestas HTTP 4xx/5xx y peticiones fallidas.

Fichas elegidas desde `catalog.json`:

- Nombre muy largo: `carla-secret-concealer-and-blush-professional-makeup-paleta-4bd7eb`.
- Agotada, con foto: `vitamin-c-biosteel-be0b1e`.
- Sin foto: `mota-4f1cf3`.
- Carrito de 3 productos: `amave-blush-03-3d3a8d`, `100-billion-probiotic-natures-peak-60-capsulas-7f3c43`, `adidas-campus-gris-size-10-856694`. Se sembró en `localStorage` (`tienda.carts.v1`); `/cotizacion/maquillaje` se midió con ese carrito.

Variantes de tamaño:

- Anchos 320, 360, 390, 412, 768, 1024, 1440 y 1920.
- Zoom 200 %: 1440 con zoom 200 % se emula con 720x450 px a escala 2. 390 con zoom 200 % se emula con 195x422 px a escala 2.
- Texto grande en 390: x1.5 al `font-size` de cada elemento con texto propio. Es una emulación, no el ajuste real de Android o iOS.

## Resultado por pantalla y ancho

Leyenda:

- **OK**: ninguna de las comprobaciones de arriba falló.
- **D**: desborde horizontal o texto fuera del ancho.
- **S**: solape de texto o controles.
- **C**: contraste insuficiente medido.
- **B**: las barras fijas ocupan cerca del 40 % de la altura en esa variante (hallazgo H4).
- Combinaciones como `DSB` suman letras.

| Pantalla | 320 | 360 | 390 | 412 | 768 | 1024 | 1440 | 1920 | z200/1440 | z200/390 | txt+/390 |
|---|---|---|---|---|---|---|---|---|---|---|---|
| / (home) | OK | C | C | C | C | C | C | C | CB | DSB | SC |
| /maquillaje | OK | OK | OK | OK | OK | OK | OK | OK | B | DB | DS |
| /suplementos | OK | OK | OK | OK | OK | OK | OK | OK | B | DB | DS |
| /fajas-tenis | OK | OK | OK | OK | OK | OK | OK | OK | B | DB | DS |
| ficha nombre largo | D | D | OK | OK | OK | OK | OK | OK | B | DB | DS |
| ficha agotada | OK | OK | OK | OK | OK | OK | OK | OK | B | DB | S |
| ficha sin foto | OK | OK | OK | OK | OK | OK | OK | OK | B | DB | S |
| /buscar?q=gloss | OK | OK | OK | OK | OK | OK | OK | OK | B | DB | S |
| búsqueda sin resultados | OK | OK | OK | OK | OK | OK | OK | OK | B | DB | S |
| /carrito vacío | OK | OK | OK | OK | OK | OK | OK | OK | B | DB | S |
| /carrito con 3 | OK | OK | OK | OK | OK | OK | OK | OK | B | DB | S |
| /cotizacion/maquillaje | OK | OK | OK | OK | OK | OK | OK | OK | B | DB | S |
| /mi-espacio | OK | OK | OK | OK | OK | OK | OK | OK | B | DB | S |
| /norexos | OK | OK | OK | OK | OK | OK | OK | OK | B | DB | S |

Medido en todas las pantallas y anchos, sin hallazgos:

- Botones y enlaces sin nombre: 0.
- Imágenes rotas, deformadas o recortadas de más: 0.
- Errores o avisos de consola, HTTP 4xx/5xx o peticiones fallidas: 0.
- Foco visible: 56 pruebas de 12 Tab (390, 1440, texto grande y zoom 1440), todas con anillo.
- Objetivos táctiles menores de 44 px: ninguno, salvo `input[type=radio]` de 20x20 en las fichas, cuya etiqueta mide 317x52 px (se considera OK).
- Cabecera y enlaces de escritorio, medidos a 1440: enlaces 67x44 a 126x44 px, botones 44x44.
- Barra inferior móvil (70 px de alto; 80 px con texto grande): no tapa contenido al final de la página en ningún ancho.
- Contraste en fondos sólidos: 0 fallos.

## Hallazgos

Orden de gravedad. Las capturas están en `qa/`.

### H1. Ficha con nombre largo: desborde horizontal a 320 y 360 px (grave)

- Medición: `scrollWidth` 371 con viewport de 320 y de 360. El `h1` tiene texto hasta x=371 por la palabra sin cortes `correctores/contornos`.
- A 390 cabe por 3 px (el contenedor llega a x=374). Con texto grande en 390 se desborda hasta 548. En zoom 200 %/390 llega a 371.
- Captura: `qa/ficha-nombre-largo__320.webp`, `qa/ficha-nombre-largo__360.webp`, `qa/ficha-nombre-largo__textogrande-390.webp`.
- Sugerencia: `overflow-wrap: anywhere` (o `break-word`) en el `h1` de la ficha y en los títulos de tarjeta, para cualquier nombre con barras o guiones largos.

### H2. Texto grande en 390: cabecera y barra inferior se pisan (grave)

- Medición (x1.5 al texto, 390 px): el botón `☰ Menú` se solapa con el carrito (25x17 px), con su contador (13x13) y con el botón de búsqueda (16x30). Esto ocurre en las 14 pantallas.
- En la barra inferior, las etiquetas «Maquillaje» y «Suplementos» se tocan.
- Captura: `qa/home__textogrande-390.webp`.
- Sugerencia: permitir que la cabecera pase a dos filas (o ocultar el texto «Menú») y que las etiquetas de la barra hagan `text-overflow`/envuelvan. Revisar anchos fijos en px de los controles de cabecera.

### H3. Texto grande en 390: desborde en catálogos y ficha larga (grave)

- Medición: `scrollWidth` 397 en `/maquillaje`, `/suplementos` y `/fajas-tenis`.
- La etiqueta y el campo «Buscar» llegan a x=397. El botón «Cargar más (12 más, quedan N)» llega a x=497, con 107 px fuera de pantalla.
- Ficha larga: 548.
- Captura: `qa/maquillaje__textogrande-390.webp`.
- Sugerencia: botón «Cargar más» con `white-space: normal` y `max-width: 100%`. Cambiar el campo de búsqueda del catálogo a `min-width: 0`/`flex-wrap`.

### H4. Zoom 200 %: las barras fijas se comen cerca del 40 % de la pantalla (media)

- Medición: a 720x450 (1440 con zoom 200 %) la cabecera sticky (56) + buscador sticky (44) + barra inferior (70) = 170 px, el 38 % de la altura. A 195x422 es el 40 %. Queda una ventana de contenido de unos 280 px.
- Captura: `qa/ficha-agotada__zoom200-1440__fin.webp`. Se ve que el título de la sección queda bajo el buscador sticky.
- Sugerencia: que el buscador deje de ser sticky (o se esconda al bajar) por debajo de cierta altura de viewport (`@media (max-height: 520px)`).

### H5. Zoom 200 % sobre 390 (195 px de ancho): desborde y solapes (media; está más allá del mínimo de 320 px que pide WCAG)

- Medición: `scrollWidth` entre 257 y 371 con viewport de 195.
- El carrito de la cabecera llega a x=250 y el icono de cuenta queda cortado.
- Las etiquetas de la barra inferior («Inicio», «Maquillaje», «Suplementos») se pisan.
- En `/` las tarjetas «Suplementos» y «Fajas y tenis» se solapan 25x16 px.
- Capturas: `qa/home__zoom200-390.webp`, `qa/maquillaje__zoom200-390.webp`, `qa/carrito-3__zoom200-390.webp`.
- Sugerencia: a menos de 320 px, cabecera en dos filas y barra inferior con iconos sin texto (o texto en dos líneas).

### H6. Home: «Tus productos aparecerán aquí» sobre el brillo del pedestal (media)

- Medición de contraste (peor 5 % de los píxeles de fondo): entre 1.44 y 1.73 en todos los anchos de 360 a 1920. Mediana de 2.1 a 2.6. Texto de 12.8 px en versalitas, que exige 4.5.
- Captura: `qa/home__390.webp`, `qa/home__1440.webp`. Se lee, pero el texto atraviesa el borde brillante del pedestal.
- Sugerencia: subir el texto sobre el pedestal (que no cruce el aro luminoso) o añadir una sombra o velo oscuro tras el texto.
- Matiz: la medición oculta el `text-shadow`, así que la sombra existente podría mejorar algo la lectura real.

### H7. Texto pequeño en móvil (baja)

- Medición: el cuerpo de texto mínimo es 9.92 px en anchos ≤ 412 (11.2 px desde 768). Ejemplos: «SELECCIÓN EN PLATAFORMA 0 de 2» (9.92 px) y «seleccionados» (10.56 px) en la home.
- Captura: `qa/home__390.webp`.
- Sugerencia: mínimo de 12 px en móvil para texto informativo.

### H8. Nombres de producto truncados a 2 líneas en tarjetas (baja, informativo)

- Medición: `line-clamp` activo en 24 títulos a 390 (20 a 1440). El texto completo solo se ve en la ficha.
- Ejemplo: «Adidas Campus Negro y Cris Siz…» en la tarjeta de 390 de `/` (`qa/home__390.webp`, sección inferior).
- Sugerencia: aceptable. Se podría añadir `title`/`aria-label` con el nombre completo, o 3 líneas en el catálogo de 320.

### H9. Observaciones visuales sin medición (a criterio de Dot)

- `/carrito` a 390: el campo de cantidad cae a la línea siguiente junto al precio («RD$ 800.00 × [1]»), con la línea de producto cortada en tres. Ver `qa/carrito-3__390.webp`.
- Placeholder del buscador móvil cortado a 320 px («…marcas o categor»). Ver `qa/home__320.webp`.
- Ficha a 1440: el marco de foto está centrado (x 400–1040) y el texto alineado a la izquierda (x=186). La foto del producto largo ocupa solo 224x276 px dentro del marco blanco de 472x372. Ver `qa/ficha-nombre-largo__1440.webp`.

## Lo que no se pudo ver (cobertura)

Cubierto: las 14 pantallas pedidas en los 8 anchos + 3 variantes (zoom 200 % en 1440 y 390, texto grande en 390). Son 154 combinaciones, todas cargaron sin error.

No cubierto o con límite:

- Dispositivos y navegadores reales: solo Chromium emulado. No se probaron Safari/iOS, Firefox ni el ajuste real de texto del sistema (se emuló con x1.5).
- Zoom: se emuló con tamaño de viewport equivalente, no con el zoom real del navegador. No se probó el 400 % de WCAG, más allá del caso de 320.
- Estados interactivos: menú abierto, «Cargar más», teclado virtual, formulario de cotización con errores, mensajes tras acciones (no se envió ninguna cotización), `hover` y estados deshabilitados.
- Catálogos largos: la medición abarca todo el DOM cargado (12 tarjetas por «Cargar más»), pero la captura es de la parte superior (máx. 2 600 px). No se cargaron más productos ni se recorrió el resto de las 963 fichas.
- Foco: solo las primeras 12 pulsaciones de Tab por pantalla. No se recorrió el contenido completo.
- Contraste: fondos con imagen o degradado por muestreo de píxeles. Las cifras de zoom 200 %/1440 en la home y la cotización (1.0 a 1.2) no son fiables (muestreo desalineado por el reflujo) y no se reportan como hallazgo.
- Temas de color (Violeta, verde, azul, ámbar): solo el predeterminado (Violeta). Orientación horizontal del móvil: no probada.
- Los datos en vivo de la API: la tienda usó el `catalog.json` empaquetado. No hubo peticiones fallidas.
- Las capturas de página completa (PNG, no la cabecera) muestran la barra inferior fija a mitad de página: es un artefacto de la captura. La comprobación real de la barra se hizo con scroll al final (`__fin`), sin elementos tapados.
- La caja del pie de `/norexos` queda en parte bajo la barra (636–784 vs barra en 730 a 390), pero el texto visible (660–684) queda libre: no se cuenta como problema.
