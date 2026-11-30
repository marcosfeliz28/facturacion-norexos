# QA de errores de la tienda, 30-nov (Norexos 1)

Base probada: `origin/claude/web-integrada-30nov` @ `66606c6d` (rama de trabajo `claude/qa-errores-30nov`). No se modificó código de la app, catálogo ni precios.
Las pruebas existentes de la app siguen verdes: `pnpm --filter @fitstore/tienda test` = 8 archivos, 170 pruebas (corrido de nuevo por mí).

- Navegador: Chromium (Playwright 1.63) en una máquina de 4 CPU. Firefox y WebKit no se probaron.
- Servido con `vite preview --strictPort`: 4174 build por defecto (bundle `index-BMtCkXOs.js`, verificado con curl), 4175 build con API falsa y WhatsApp 555 de prueba, 4176 build con contacto de Norexos de prueba, 4180 API falsa. Pasos de reconstrucción en `apps/tienda/qa/errores/README.md`.
- Evidencia cruda: `apps/tienda/qa/errores/resultados.jsonl` (una línea por prueba: área, id, ok, evidencia), `salida-*.txt` y `capturas/`. Los conteos de abajo salen de ese archivo (`node apps/tienda/qa/errores/resumen.mjs`).
- Regla de evidencia: todo lo de la sección «Errores» fue reproducido contra el preview. Lo que solo vi leyendo código está marcado «por inspección, no reproducido».

## Resumen

688 pruebas registradas: 654 pasan, 34 registros «falla». Esos 34 se agrupan en los errores de abajo (varios registros por error: 1440 y 390, o varias páginas) y en 3 observaciones de diseño.

| Gravedad | Cantidad | Errores |
| --- | --- | --- |
| Alta | 0 | Ninguno: no hubo caída de la app, pantalla en blanco, XSS ni error de consola en ninguna de las pruebas. |
| Media | 7 | E-01 a E-07 |
| Baja | 9 | E-08 a E-16 |

Pruebas por área (script entre paréntesis):

| Área del encargo | Pruebas | Fallan |
| --- | --- | --- |
| 1. Flujos completos (01-flujos; 128) + 08-extra (25: filtros al volver, pestañas, Mi espacio, ráfagas, almacenamiento bloqueado, sin JS, anchos 320 a 1920, apaisado, tema de color) | 153 | 3 |
| 2. Entradas hostiles (02-hostiles y 10-busqueda-acentos: 150; cantidades 8; localStorage 24; WhatsApp 7) | 189 | 15 |
| 3. Fallos de red (03-red) | 102 | 4 |
| 4. Carga (04-carga) | 20 | 2 |
| 5. Teclado y accesibilidad (05-teclado-a11y) | 127 | 10 |
| 6. Consola (06-consola-barrido; además todos los demás scripts vigilan consola, errores de página y red) | 74 | 0 |
| 7. Página /norexos (07-norexos) | 23 | 0 |

Las áreas 1 a 3 del encargo se cubrieron en maquillaje, suplementos y fajas y tenis, a 1440 y 390 px. Variantes (el catálogo real no trae ningún producto con más de una variante) se probaron con 4 productos sintéticos servidos por la API falsa.

## Errores

### Media

**E-01. Vaciar el campo de cantidad con Backspace elimina la línea del carrito**
- Pasos: en Maquillaje pulsa «Añadir a plataforma» en cualquier tarjeta, ve a `/carrito`, haz clic en el campo de cantidad, Ctrl+A, Backspace.
- Esperado: el campo queda vacío para escribir el nuevo número (o se conserva 1) y la línea sigue en el carrito.
- Obtenido: la línea desaparece al instante (sección «Maquillaje (0)»), así que no se puede escribir otra cantidad. Causa por inspección: `Number(e.target.value) || 0` en `pages.tsx`, y `setQty` quita las líneas con cantidad 0. Reproducido en 1440; el mismo input se usa en 390.
- Evidencia: `capturas/err-borrar-campo-cantidad-1-antes.jpg` y `...-2-despues.jpg`; prueba `cantidades / teclado-borrar-campo...`.
- Sí funcionan: 999 se limita a 99, 2.7 pasa a 2, -3 y 0 eliminan la línea, 1e2 pasa a 99.

**E-02. Dos pestañas pisan el carrito una de otra y no se actualizan**
- Pasos: en una misma ventana abre la ficha de un producto de maquillaje (pestaña A) y la de un suplemento (pestaña B). En A pulsa «Añadir a plataforma»; después en B pulsa «Añadir a plataforma». Revisa `localStorage['tienda.carts.v1']`. Aparte: deja `/carrito` abierto en X, añade un producto en Y y mira X.
- Esperado: el carrito tiene los 2 productos; X muestra el producto nuevo.
- Obtenido: queda 1 solo producto (el de B pisó al de A; no se unen) y X sigue en «Fajas y tenis (0)» hasta recargar. No hay oyente del evento `storage` (`cart.ts` guarda una copia en memoria por pestaña y escribe todo el estado).
- Evidencia: pruebas `extra / dos-pestanas-no-se-pierden-...` y `...-el-contador-se-actualiza-...` (salida en `resultados.jsonl`). Sin captura útil: es un estado de datos.

**E-03. Si `catalog.json` no responde (conexión colgada), la pantalla queda cargando para siempre**
- Pasos: bloquear la respuesta de `/catalog.json` sin cerrarla (en Playwright `page.route('**/catalog.json', () => {})`) y abrir `/maquillaje` o `/`. Mirar a los 12 s.
- Esperado: pasado un tiempo máximo, el panel «No pudimos mostrar los productos» con «Intentar de nuevo» (como con 503, 429, 404, JSON corrupto, vacío, `{}`, `[]`, HTML, catálogo sin productos, sin conexión y conexión rechazada: esos 11 casos x 3 páginas x 2 anchos pasan y el reintento recupera).
- Obtenido: esqueleto y «Cargando catálogo» sin límite, sin botón de reintento. La API en vivo sí tiene tope de 4 s (cae al respaldo en 4.4 s medidos); la lectura estática no tiene tope (`catalog-live.ts`: `getJson(f, o.staticUrl)` sin `timeoutMs`). Con API y estático colgados también queda cargando.
- Evidencia: `capturas/err-red-colgado-390.jpg`; pruebas `red / catalog.json-colgado-12s-*` y `api-colgada-y-estatico-colgado-a-los-12s`.

**E-04. El carrito no revalida precio ni disponibilidad: la cotización sale con datos viejos**
- Pasos (build con API en vivo): añadir la variante «Vainilla» (RD$ 2,500, disponible) de «QA Proteína sabores»; hacer que la API responda esa variante a RD$ 9,999 y «agotado»; abrir `/cotizacion/suplementos`.
- Esperado: aviso de que cambió el precio o ya no está disponible (el contrato dice que un agotado no se añade; el texto legal dice «sujeto a disponibilidad»), o recálculo.
- Obtenido: la cotización muestra RD$ 2,500.00, total RD$ 2,500.00, sin aviso, y deja pedir por WhatsApp un artículo agotado. La línea guarda `price`, `name`, `label` al añadir y nunca se compara con el catálogo.
- Evidencia: `capturas/err-carrito-precio-obsoleto.jpg` (cotización) frente a `...-ficha-vigente.jpg` (catálogo vigente); prueba `red / carrito-revalida-...`. Con solo `catalog.json` el desfase aparece cuando se republica el catálogo y la persona conserva el carrito (localStorage persiste).

**E-05. El foco del teclado queda tapado por la barra inferior fija en móvil**
- Pasos: a 390 px abre `/maquillaje`, pulsa Tab hasta «Añadir a plataforma» de la 2.ª tarjeta (parada 14).
- Esperado: el elemento enfocado se ve (WCAG 2.2, 2.4.11 Foco no oculto).
- Obtenido: el botón queda en y=799..843 y la barra inferior ocupa y=774..844: está completamente oculto con el anillo de foco. También ocurre en las áreas de Inicio, en «Cerrar Mi espacio» y en los enlaces de las tarjetas de `/buscar`. El script de teclado lo marca en 4 recorridos a 390 px (Inicio, Maquillaje, Mi espacio, Buscar) y en 1 a 1440 px (Buscar).
- Evidencia: `capturas/err-foco-tapado-maquillaje-390.jpg`, `err-foco-tapado-mi-espacio-390.jpg`; pruebas `a11y / teclado-recorrido-*`. Se corrigen con `scroll-padding-bottom` o similar (decisión de Dot, no se tocó).

**E-06. El nombre del cliente no tiene límite y produce una URL de WhatsApp de más de 10 000 caracteres**
- Pasos (build con WhatsApp 555): añadir un producto, `/cotizacion/maquillaje`, nombre de 10 000 letras, teléfono 8095550100, «Enviar a la vendedora por WhatsApp» (con `window.open` interceptado y `wa.me` abortado: no se envió nada).
- Esperado: nombre acotado (como la nota, que sí limita a 500) y URL dentro del tope que el propio código declara (1800 caracteres codificados).
- Obtenido: URL de 10 425 caracteres; `buildSummary` solo recorta la lista de productos, no el nombre, teléfono ni nota. No probé qué hace WhatsApp real con una URL así; el comentario del código dice que `wa.me` falla con textos muy largos.
- Evidencia: prueba `whatsapp / nombre-de-10000-caracteres...`. Lo que sí pasa: el enlace normal se arma bien (número del área, «Cotización / Proforma…», RD$ 123,456.78, tildes, emoji, saltos de línea, `&`), cada área usa su número, el doble clic abre una sola ventana, el teléfono con letras, corto o de 16 dígitos se rechaza, y con el número de prueba sale «Configuración pendiente».

**E-07. La búsqueda distingue acentos: «genesis» da 0 resultados y «génesis» da 10**
- Pasos: `/buscar?q=genesis` y `/buscar?q=g%C3%A9nesis`; igual en el filtro de Fajas y tenis (0 frente a 6).
- Esperado: mismo resultado con o sin tilde (en el teléfono es habitual escribir sin acentos). Mayúsculas sí se ignoran.
- Obtenido: 0 sin tilde, 10 con tilde. 143 de los 963 productos llevan tilde o ñ. `catalogView.ts` y `SearchPage` solo usan `toLowerCase`.
- Evidencia: `capturas/err-busqueda-acentos-390.jpg`; pruebas `hostiles / buscar-acentos-y-mayusculas-equivalentes-*` y `filtro-area-acentos-*`.

### Baja

**E-08. `/buscar` con 10 000 caracteres seguidos desborda la página (90 048 px de ancho)**
- Pasos: abrir `/buscar?q=` + «a» x 10 000 a 390 o 1440 px. Esperado: el texto «0 productos para «…»» se parte o se recorta. Obtenido: `scrollWidth` 90 048 (1440) y 89 878 (390); el texto sale de la pantalla. Solo se llega con una URL fabricada o texto pegado. El resto de entradas hostiles (emoji, comillas, `<script>`, `<img onerror>`, `'; DROP TABLE`, solo espacios, MAYÚSCULAS, bytes de control, `%` roto) no producen XSS, desborde ni errores (ver `hostiles / buscar-*`, `filtro-area-*`).
- Evidencia: `capturas/err-buscar-largo10000-390.jpg` y `-1440.jpg`.

**E-09. `/buscar` monta todos los resultados sin paginar**
- Pasos: `/buscar?q=a` (o cualquier letra común). Esperado: tandas como en las áreas (12 y +12). Obtenido: 960 tarjetas y 16 141 nodos DOM de golpe (un área completa de 404 productos son 6 711 nodos). En esta máquina tarda ~380 ms y no se nota, pero en un móvil lento sí pesará.
- Evidencia: `capturas/err-buscar-sin-paginar-1440.jpg`; prueba `carga / buscar-termino-comun-...`.

**E-10. La pantalla «Página no encontrada» no tiene h1 ni título propio**
- Pasos: abrir `/foo`. Obtenido: 0 `<h1>` (todas las demás pantallas tienen 1) y `document.title` queda «Tienda». Esperado: h1 y título «Página no encontrada». `focusAfterNavigation` cae a `#main`. Evidencia: `capturas/err-a11y-no-encontrada-390.jpg`; prueba `a11y / estructura-no-encontrada-*`.

**E-11. Con texto al 200 % hay desborde horizontal a 390 px**
- Pasos: a 390 px poner `html{font-size:200%}` (equivale a agrandar el texto del sistema) y abrir Inicio, `/maquillaje` o `/cotizacion/maquillaje`. Obtenido: Inicio +20 px, Maquillaje: el campo «Buscar» llega a 529 px, Cotización +26 px (precios de línea). Esperado: sin desplazamiento horizontal (WCAG 1.4.4/1.4.10). A 320 px con tamaño normal no hay desborde en ninguna de las 6 rutas, y los anchos 320 a 1920 px no desbordan en 8 rutas.
- Evidencia: `capturas/err-texto200-maquillaje.jpg`, `err-texto200-cotizacion.jpg`.

**E-12. 424 de 963 productos tienen la marca vacía y la tarjeta muestra «· Maquillaje»**
- Pasos: abrir `/maquillaje` (342 de sus 404 productos). Se ve un punto medio inicial sin marca; igual en la ficha. Además `description` está vacía en los 963, así que la ficha deja un párrafo vacío. Es un tema de datos y de la plantilla (`{p.brand} · {p.category}`); no se tocó el catálogo.
- Evidencia: se ve en `capturas/err-foco-tapado-maquillaje-390.jpg` (tarjetas «· Maquillaje»); conteo en `catalog.json`.

**E-13. Un carrito alterado en localStorage no se sanea**
- Pasos: guardar en `tienda.carts.v1` una línea con `qty: 1e15`, `price: -500`, o sin `name`/`slug`. Obtenido: total «RD$ 10,000,000,000,000,000.00» con desborde horizontal en la cotización (cuando se sobrepasa el ancho); total negativo «RD$ -1,500.00»; la línea sin nombre se pinta. No hubo caída ni XSS (el nombre `<img onerror>` se muestra como texto; JSON roto, `null`, `[]`, áreas ausentes y líneas nulas se manejan bien). Esperado: acotar cantidad a 1..99 y precio >= 0 al leer (`loadCarts` solo filtra `price` numérico y `qty > 0`). Solo afecta a quien edita su propio navegador.
- Evidencia: `capturas/err-ls-qtyEnorme-390.jpg`; pruebas `localstorage / *`.

**E-14. Sin JavaScript la página queda en blanco y sin aviso**
- Pasos: abrir `/` con JavaScript desactivado. Obtenido: cuerpo vacío; no hay `<noscript>`. Esperado: un mensaje. Evidencia: `capturas/err-sin-js.jpg`.

**E-15. En escritorio, el anillo de foco de las tarjetas de `/buscar` queda parcialmente bajo la cabecera fija**
- Pasos: 1440 px, `/buscar?q=nike`, Tab hasta la 22.ª parada («Nike Free Crema Size 6.5»). Obtenido: la tarjeta queda en y=35..240 y la cabecera ocupa y=0..76, así que el borde superior del anillo (y el inicio de la foto) se cortan. Esperado: foco visible completo. `/maquillaje` a 1440 no lo reproduce en 60 paradas. Evidencia: `capturas/err-foco-tapado-buscar-1440.jpg`.

**E-16. Una URL con `%` mal formado (`/p/%E0%A4%A`, `/%E0%A4%A`) devuelve 404 con cuerpo vacío (no concluyente)**
- Pasos: abrir `/%E0%A4%A`. Obtenido: HTTP 404, página vacía, un error de red en la consola. Es el comportamiento de `vite preview` (decodifica la ruta antes del reescrito a `index.html`). En producción (Render con `/* -> /index.html`) puede ser distinto: NO probado allí. Evidencia: `capturas/err-slug-percentRoto-390.jpg`.

## Observaciones para Dot (diseño; no se cuentan como errores)

1. A partir de 768 px no hay buscador global en la cabecera (`.mobile-search` solo existe en móvil); en escritorio solo se busca con el filtro de cada área. La prueba `buscar-formulario-cabecera-1440` queda en «falla» por eso.
2. Teléfono apaisado (844x390): la cabecera de escritorio ocupa 136 px de 390 (35 %) y es fija. `capturas/movil-apaisado-maquillaje.jpg`.
3. `/norexos` se muestra dentro del marco de la tienda (marca MACGEN, buscador «Buscar productos», barra inferior de áreas y carrito): una página de software dentro de la tienda de maquillaje. `capturas/norexos-390.jpg`.
4. Los 5 botones deshabilitados de Norexos no reciben foco con Tab; el aviso `aria-describedby` solo se oye si el lector recorre en modo lectura. El texto del aviso sí es visible.
5. Los títulos largos de las tarjetas se cortan con puntos suspensivos a 2 líneas («Nike Free Crema y Morado Size…»); la ficha muestra el nombre completo. Cierto texto largo (103 caracteres) en 390 px no desborda en ninguna de las 963 fichas.
6. Contraste y alto contraste: ver sección «Lo que sí pasó». No hay CSS propio para `forced-colors` ni `prefers-contrast`, pero el render en modo forzado se ve legible (`capturas/forced-inicio-390.jpg`).

## Lo que sí pasó (resumen de pruebas verdes)

- Flujos (128 pruebas, 3 áreas x 2 anchos): lista de 12, «Cargar más» hasta el final con foco al aviso final, sin tarjetas duplicadas, filtros por categoría y búsqueda con totales correctos, retorno desde la ficha con foco en la tarjeta de origen y misma posición de desplazamiento (+/- 40 px) con 36 tarjetas, añadir desde ficha y tarjeta, sumar al repetir, cantidades 5/99/2.7/-3, persistencia al recargar, ida a cotización y vuelta al ancla del carrito, validación de nombre y teléfono, «configuración pendiente» con números de prueba, Mi espacio abre y cierra devolviendo el foco, consola vacía. Variantes: no se agrega sin elegir, la agotada bloquea, el precio centinela RD$ 123,456.78 de la API en vivo aparece (control positivo), dos variantes del mismo producto son 2 líneas pero 1 producto distinto, límite de 20 productos distintos y rechazo del 21.º.
- Entradas hostiles: sin XSS ni pantallas en blanco en 13 textos hostiles x 2 formularios x 2 anchos, 12 variantes de slug (inexistente, MAYÚSCULAS y barra final resuelven a la ficha, espacio final y `%` no), 17 rutas desconocidas, 15 combinaciones de parámetros y anclas raras.
- Red: API en vivo con 503, 429, 500, lenta (6 s), colgada, JSON corrupto, vacío, `{}`, HTML y estructura incorrecta cae siempre al respaldo estático (4.4 s en lenta y colgada; ~0.12 s en el resto), sin error visible. Fotos 404: «Sin foto» en lista, ficha y cotización sin desborde. Fotos colgadas no bloquean la interacción. Sin conexión con catálogo ya cargado: la navegación sigue; recarga sin conexión: página de error del navegador (la tienda no tiene service worker).
- Carga (Chromium, 4 CPU, medianas de 3 corridas, móvil 390 px, sin caché): Inicio con tarjetas visibles en 0.15 s sin limitar; Fast 3G 1.5 s (CPU x1), 1.7 s (x4), 2.2 s (x6); Slow 3G 4.8 s (x1), 5.4 s (x4), 5.5 s (x6); CLS 0 en todos; TBT <= 150 ms. Montar el área completa (404 tarjetas): 6 711 nodos, heap 4 a 17 MB, 2.3 s de 33 clics. Desplazamiento rápido de 34 351 px (1440) y 97 902 px (390): p95 de fotograma 33 ms y 17 ms. Las cifras son de esta máquina y no sustituyen a un móvil real; la compresión de `catalog.json` (392 KB) la aplicó `vite preview`, no está verificada en el hosting final.
- Consola: 0 errores y 0 avisos en 17 rutas x 2 anchos x 2 builds, y en las 963 fichas a 390 px (una vez una carga no apareció en 8 s en una primera corrida; el script se endureció y la repetición completa dio 963/963 sin fallos; no se reprodujo, lo registro como intermitente sin causa confirmada) y en 121 fichas a 1440. Los únicos mensajes son los «Failed to load resource» que el navegador imprime a propósito cuando se simula un 503/429/404.
- Teclado y accesibilidad: primer Tab = «Saltar al contenido», anillo de foco visible en todas las paradas de 9 pantallas x 2 anchos, orden lógico, menú móvil abre con Enter, Escape lo cierra y devuelve el foco, panel cerrado sin enlaces tabulables, navegar mueve el foco al h1, radios de variante con flechas y Espacio añade, todos los botones/enlaces/campos con nombre, 0 imágenes sin `alt`, 1 solo `main`, sin ids duplicados. Contraste calculado (4 temas de color x 7 pantallas x 2 anchos = 56 mediciones): 0 textos bajo 4.5:1 (3:1 grande). Movimiento reducido: 0 animaciones en curso (sin reducción solo corre `platform-glow`).

## Lo que NO pude probar

- Producción real: `vite preview` no aplica la CSP, las cabeceras ni los rewrites de `render.tienda.yaml`. Por inspección de ese archivo: `connect-src 'self'` bloquearía la API en vivo (`VITE_CATALOG_API_URL`) hasta añadir su origen (el propio archivo lo anota) y `img-src 'self' data:` bloquearía fotos absolutas de un producto solo-en-vivo. No reproducido.
- La API real `/api/public/catalog`: solo una API falsa mía con el mismo contrato; CORS real no probado.
- Lectores de pantalla reales (NVDA, VoiceOver, TalkBack), dispositivos reales, Safari/iOS (barra inferior del navegador, teclado en pantalla), Firefox, WebKit, Android, impresión.
- WhatsApp real: solo se comprueba que el enlace se arma (nada se envió). Transferencia y pago por internet: están apagados por bandera.
- Contraste sobre fondos con degradado o imagen: 7 a 8 elementos en Inicio y 19 en Cotización no son medibles con mi método (quedan sin verificar). El contraste del texto sobre las fotos de producto no se midió.
- Caso de fotos que se cuelgan en la ficha (estado «Cargando imagen del producto» indefinido): solo comprobé que no bloquea la lista.
- Memoria en dispositivos de gama baja y en sesiones largas (solo `JSHeapUsedSize` en Chromium de escritorio), batería, red real.
- Zoom de página del navegador al 400 %, modo oscuro del sistema fuera del alto contraste forzado, `prefers-contrast`.
- Cargas de la API real con >963 productos (la API falsa tiene modo `big` pero no lo ejecuté en la interfaz).
- Pruebas vitest nuevas: no escribí (los scripts Playwright cubren lo pedido); no cambié ninguna prueba existente.

## Cómo repetirlo

Ver `apps/tienda/qa/errores/README.md`: build por defecto, dos builds instrumentados (API falsa y contacto Norexos), `vite preview --strictPort` en 4174/4175/4176, `node qa/errores/fake-api.mjs`, y `bash qa/errores/run-all.sh`.
