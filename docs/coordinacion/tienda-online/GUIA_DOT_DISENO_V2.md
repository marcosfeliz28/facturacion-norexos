# Guía de diseño V2 de la tienda online (para ChatGPT / Dot)

Autor: Claude nube (cabeza del equipo de diseño). Fecha: 26-nov-2026. Aprueba cada pantalla: Marcos.
Claude nube NO diseña ni implementa diseño (CLAUDE.md, punto 4): esta guía solo fija objetivo, límites y criterios. El diseño lo hace Dot en ramas `dot/*`.

Estado actual medido el 26-nov-2026 (sitio https://norexos-tienda-95ou.onrender.com, capturas 390x844 y 1440x900 de Inicio, 3 áreas, ficha y carrito): ver Anexo A.

## 1. Objetivo
Una tienda que se sienta premium (nivel Norexos: belleza y suplementos de marca), rápida y clara en móvil. Hoy parece una plantilla: tarjetas enormes, sin buscador destacado, sin jerarquía. Meta: que alguien encuentre un producto en menos de 10 segundos y pida su cotización sin dudas.

## 2. Reglas duras (no negociables)
1. No tocar `src/api.ts`, `src/cart.ts`, `src/orders.ts`, `src/types.ts` ni `src/whatsapp.ts`.
2. Nada de dinero, precios, stock, márgenes ni cotizaciones: se muestran tal cual vienen. Precio = `variants[].price` (RD$ con ITBIS incluido). No calcular descuentos ni ofertas.
3. Datos solo de `public/catalog.json` (contrato v1 en `types.ts`). No inventar campos, textos de producto, marcas, reseñas, calificaciones ni "últimas unidades: N" (solo las bandas Disponible / Pocas / Agotado).
4. Sin SKU, costos ni códigos internos en ninguna pantalla.
5. Sin API, base de datos ni backend en las ramas de diseño.
6. Fotos: solo las de `public/products/`. No hotlinking. Si hace falta foto nueva, se pide a Marcos (no se genera ni se sustituye una foto por otra de otro producto).
7. CSP actual (`render.tienda.yaml`): `default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; script-src 'self'; connect-src 'self'; ...`. Prohibido: scripts, estilos, fuentes o imágenes externas (nada de Google Fonts ni CDN). Fuentes: autoalojadas en `public/fonts/` (woff2) y `font-src 'self'` ya cae en `default-src`. Si una idea necesita cambiar la CSP, se propone por escrito (directiva exacta + motivo) y la aprueba Marcos antes de usarla. Casos previsibles:
   - Visor 3D (model-viewer): probablemente `img-src ... blob:` y `worker-src 'self' blob:`; verificar en la rama. Solo si hay un .glb real del producto (hoy no hay ninguno: ver pregunta a Marcos).
   - Nada más debería hacer falta.
8. Dependencias: solo las de la lista aprobada (sección 8) y con permiso por escrito; presupuesto total de JS ≤ 170 KB gzip en la ruta de inicio.
9. No quitar accesibilidad existente (skip link, foco visible, objetivos táctiles ≥ 44 px, `aria-*`). Pruebas actuales (`tienda.test.tsx`, `whatsapp.test.ts`) deben seguir pasando.
10. Textos en español dominicano neutro, sin emojis.

## 3. Dirección visual
- Tono: boutique de belleza/bienestar de lujo accesible. Limpio, mucho aire, tipografía con carácter (un serif display para títulos + sans legible para texto; autoalojadas, 2 familias máximo, `font-display: swap`).
- Paleta: neutros cálidos + un acento de marca (hoy morado `#6d28d9`) y un color de compra distinto; tokens CSS en `:root` (ya existen en `styles.css`: reemplazarlos). Modo claro por defecto; modo oscuro opcional vía `prefers-color-scheme` + selector manual guardado en `localStorage`.
- Profundidad "3D/alta calidad" sin peso: sombras suaves en capas, radios coherentes, fondo de foto con degradado radial suave y sombra de contacto bajo el frasco, hover con elevación de 2-4 px. Nada de efectos pesados en móvil.
- **Hero** (Inicio): titular corto, buscador grande, 3 accesos a áreas con imagen (usar fotos reales ya existentes de cada área), franja de beneficios solo con hechos ciertos (cotizas por WhatsApp; precios con ITBIS incluido; sin inventar envíos ni garantías).
- **Cabecera**: logo, buscador (sticky, siempre visible), carrito con contador. En móvil: una sola fila compacta (≤ 56 px) con menú.
- **Buscador sticky con sugerencias en vivo**: ver 3.1.
- **Tarjetas de producto** (compactas):
  - Móvil: 2 por fila, altura fija ≈ 260-300 px (hoy 633 px). Escritorio: 4 por fila a 1100 px, 5-6 a ≥ 1440 px.
  - Foto cuadrada o 4:5 con `object-fit: contain`, padding interno 8-12 px y fondo suave (nunca `cover`: corta frascos y etiquetas). `width/height` fijos y `aspect-ratio` para CLS 0.
  - Marca (1 línea, mayúsculas pequeñas), nombre máx. 2 líneas con `line-clamp: 2` y tamaño 14-15 px (hoy 18.7 px y 5 líneas), precio en negrita, banda de disponibilidad como punto de color + texto (no solo color).
  - Tarjeta agotada: foto en 60 % de opacidad + etiqueta "Agotado"; sigue visible y se puede abrir.
  - Sin foto: placeholder de marca (inicial de la marca o logotipo, degradado), nunca el texto "Sin foto" en gris. Hoy 401 de 930 productos no tienen foto.
- **Catálogo**: encabezado de área con conteo, chips de categoría (scroll horizontal en móvil), chips/lista de marca (solo marcas con nombre real; ocultar vacías), orden (Relevancia, Nombre A-Z, Precio menor, Precio mayor, solo "Disponibles" como interruptor), contador de resultados, paginación o "Cargar más" de 24 en 24 (hoy se montan 279 tarjetas de golpe: 89 600 px de alto en móvil), restaurar scroll al volver, filtros en URL (`?q=&cat=&marca=&orden=`) para poder compartir.
- **Ficha**: galería (la foto única hoy; preparar el componente para varias, con zoom al toque), nombre, marca, precio, selector de variante como botones, banda de disponibilidad (Disponible / Pocas unidades / Agotado; no mostrar números), botón principal fijo abajo en móvil, bloque "Cómo pedir" (cotización por WhatsApp), productos relacionados (misma categoría y marca, de `catalog.json`), migas de pan, JSON-LD existente intacto.
- **Carrito y Resumen**: agrupado por área como hoy (no cambiar la lógica), miniaturas, cantidad con +/-, resumen claro, estados vacíos con ilustración sencilla y botón "Seguir comprando", confirmación con tono cálido.
- **Microinteracciones** (todas con `prefers-reduced-motion` respetado, 150-250 ms, solo `transform` y `opacity`): hover/press en tarjetas y botones, aparición escalonada de tarjetas (máx. 12), animación del contador del carrito, transición de foto al cargar (desenfoque a nítido con color de fondo), toast "Añadido al carrito".
- **Estados**: esqueletos de carga con las mismas dimensiones que las tarjetas; vacío de búsqueda con sugerencias ("Prueba con otra marca" + chips); error de catálogo con botón Reintentar; 404 con buscador.

### 3.1 Buscador con sugerencias
- Cliente puro: índice en memoria construido una vez desde `catalog.json` (nombre, marca, categoría; normalizar acentos y mayúsculas; tolerar un error tipográfico). Sin servidor.
- Aparece a los 2 caracteres, máx. 8 sugerencias agrupadas (Productos, Marcas, Categorías), con miniatura 40 px, marca y precio "Desde". Debounce ≤ 100 ms.
- Teclado: flechas, Enter, Escape; patrón ARIA combobox (`role="combobox"`, `aria-expanded`, `aria-activedescendant`, lista `role="listbox"`); en móvil se abre a pantalla completa con teclado de búsqueda (`inputmode="search"`).
- Enter lleva a la página de resultados (todas las áreas) con los filtros anteriores. Guardar últimas 5 búsquedas en `localStorage` (con try/catch).
- Candidatas: MiniSearch (MIT, ~6 KB gz) o Fuse.js (Apache-2.0, ~9 KB gz). Una sola.

## 4. Criterios de aceptación (medibles)
Se miden sobre la rama desplegada en vista previa, Lighthouse móvil (Moto G Power, 4G lento) en Inicio, Catálogo (suplementos) y Ficha.
| Eje | Meta |
|---|---|
| Rendimiento móvil | ≥ 90 en las 3 páginas |
| Accesibilidad | 100 en Lighthouse y 0 violaciones graves en axe |
| Mejores prácticas / SEO | ≥ 95 / ≥ 95 |
| LCP | ≤ 2.5 s |
| CLS | ≤ 0.05 |
| INP/TBT | INP ≤ 200 ms; TBT ≤ 200 ms |
| Peso de Inicio | HTML+CSS+JS ≤ 170 KB gzip; imágenes de Inicio ≤ 500 KB |
| Peso de Catálogo | ≤ 24 tarjetas montadas al inicio; ≤ 1 MB de imágenes en la primera carga |
| Contraste | AA: 4.5:1 texto, 3:1 componentes e iconos, también en modo oscuro |
| Teclado | Todo se usa sin ratón: orden de foco lógico, foco visible, buscador completo, sin trampas de foco |
| Táctil | Objetivos ≥ 44 x 44 px; sin zoom horizontal; sin scroll horizontal a 320 px |
| Movimiento | Animaciones desactivadas con `prefers-reduced-motion` |
| Tarjetas | 2 por fila a 390 px, altura ≤ 300 px; 4-6 por fila a 1440 px |
| Fotos | Ninguna recortada (verificar 20 productos al azar); 0 fotos que no correspondan al producto |
| Pruebas y CI | Los 3 CI en verde: `verify`, `windows-installer`, `render-images` |
| Seguridad | CSP sin relajar (salvo lo aprobado), sin recursos externos, sin SKU ni costos en el HTML ni en el JSON público |

## 5. Entregables por pantalla (orden fijo)
1. **Inicio**: hero, buscador, áreas, destacados (hoy "Novedades" son los 8 primeros del archivo, sin criterio: definir criterio solo con datos del catálogo, p. ej. con foto y disponibles).
2. **Catálogo** (y resultados de búsqueda): tarjetas, filtros, chips, orden, paginación.
3. **Ficha de producto**.
4. **Carrito**.
5. **Resumen/Cotización** (`/cotizacion/:area`).
Cada pantalla se entrega con: capturas 390x844 y 1440x900 (claro, y oscuro si existe), resultado de Lighthouse (JSON o captura), nota de qué archivos tocó, y confirmación de que no tocó los archivos prohibidos (`git diff --stat` en la descripción).

## 6. Cómo se entrega
- Rama `dot/tienda-v2-<pantalla>` (una por pantalla; no mezclar). Commits pequeños.
- Pull request a `claude/tienda-snapshot` con las capturas y la tabla de la sección 4 rellenada.
- Claude nube revisa SOLO que no rompa caja, cobro, datos ni seguridad, confirma los 3 CI y publica. No rediseña.
- Marcos aprueba cada pantalla viendo las capturas antes de publicar. Sin su visto bueno no se despliega.
- Si algo choca con una regla dura, Dot lo anota en la PR y espera respuesta; no lo resuelve por su cuenta.

## 7. Datos y fotos: lo que el diseño debe tolerar (sin arreglarlo en código)
- 930 productos, cada uno con 1 sola variante: tallas y tonos aparecen como productos separados ("Cinturilla tipo corset 2XL", "...L", "...M"). El diseño debe aguantar 930 tarjetas; agrupar por modelo requeriría un cambio de datos (pregunta a Marcos, sección de preguntas del informe).
- 425 productos con marca vacía y 267 con marca "Nexora" (genérica): no mostrar marca vacía ni "Nexora" como marca de producto.
- 401 sin foto (maquillaje 286, fajas y tenis 101, suplementos 14). 237 productos comparten 58 fotos (por tono/talla): es normal que un tono comparta foto, pero hay casos en los que la foto es genérica (ej. Alikka Pó Facial N05 y N55 con la misma foto). El diseño no debe esconder esto; el equipo de datos lo corrige.
- Las 930 descripciones están vacías: no reservar un bloque grande de texto en la ficha; mostrar la descripción solo si existe.

## 8. Recursos aprobados para proponer (todos sin instalar hasta que Marcos autorice)
| Recurso | Para qué | Licencia | Tamaño (min+gzip aprox.) |
|---|---|---|---|
| MiniSearch 7.x | Buscador con autocompletado y tolerancia a errores | MIT | ~6 KB |
| Fuse.js 7.x (alternativa) | Búsqueda difusa | Apache-2.0 | ~9 KB |
| Embla Carousel 8.x | Galería y carruseles táctiles | MIT | ~7 KB |
| PhotoSwipe 5.x | Zoom/lightbox de foto en la ficha | MIT | ~17 KB (cargar bajo demanda) |
| Motion (motion.dev) | Microinteracciones (solo si CSS no alcanza) | MIT | ~64 KB gzip completo (bundlephobia); medir antes de usar |
| @formkit/auto-animate 0.9+ | Animar listas al filtrar con 1 línea | MIT | ~2 KB |
| @google/model-viewer 4.x | Visor 3D de un frasco (solo con .glb real) | Apache-2.0 | ~1.07 MB min / ~290 KB gzip: cargar solo al pulsar "Ver en 3D", fuera del presupuesto de Inicio |
Verificado el 26-nov-2026 con el registro de npm (licencia, tamaño) y el tamaño real de `model-viewer.min.js` en jsDelivr. Preferir CSS puro antes que Motion.

## Anexo A. Auditoría del sitio actual (26-nov-2026)
Medido con Playwright en vivo y leyendo `apps/tienda` (rama `claude/tienda-snapshot`, commit 9cf1a4fc).
1. Tarjeta de 633 px de alto en móvil (171 px de ancho), 646 px en 1440; título h3 de 18.7 px hasta 5 líneas. Debe bajar a 260-300 px.
2. Sin buscador destacado: el cuadro "Buscar" solo existe dentro de cada área, sin sugerencias ni búsqueda global, y la cabecera ocupa 3 filas en móvil.
3. Sin jerarquía ni hero: Inicio es un `h1` "Tienda", 3 recuadros con borde morado y "Novedades" = los 8 primeros del JSON (sin criterio; el primero ya sale agotado y sin foto).
4. Fotos recortadas: `object-fit: cover` en `.photo` corta frascos y etiquetas (visibles en MuscleTech, ALLMAX y Force Factor).
5. 401 de 930 productos sin foto (43 %); maquillaje 286 de 372 sin foto; el hueco dice "Sin foto" en gris.
6. Fotos repetidas: 237 productos comparten 58 imágenes (ej. 8 fajas con la misma foto, 7 bases Huda/Amave en un solo tono). Casos de foto genérica: Alikka Pó Facial N05 Banana y N55 Jambo usan la misma `alikka-polvo-facial.webp`.
7. Sin paginación: 279 tarjetas montadas de golpe en Suplementos, 89 607 px de alto en móvil y 265 imágenes.
8. Marca vacía en 425 productos y "Nexora" (genérico) en 267: la tarjeta muestra "· Maquillaje" suelto. Filtros: solo categoría; sin marca, orden, disponibilidad ni conteo.
9. Disponibilidad: etiqueta "Agotado" solo en texto rojo; 270 de 930 agotados (29 %) mezclados con los disponibles; "Pocas unidades" no se ve en la tarjeta, solo en la ficha; sin "avísame".
10. Ficha pobre: una sola foto, selector de variante con radio (todos los productos tienen 1 variante), descripciones vacías en los 930, sin relacionados, sin migas de pan.
Otros: carrito y cabecera sin identidad de marca; botones y enlaces con estilo del navegador (enlaces subrayados morados); sin modo oscuro; sin esqueletos de carga ("Cargando..." en texto).
Rendimiento: JSON de 373 KB cargado completo, fotos WebP 800x800 (14.7 MB en total, máx. 179 KB cada una), `loading="lazy"` también en las primeras fotos (puede retrasar el LCP).
SEO/accesibilidad: es una SPA con `<div id="root">` vacío (Google ve poco sin JS; sin prerender), sin Open Graph, sin favicon, `sitemap.xml` de ejemplo con dominio `tienda.example.com`, sitio cerrado a buscadores (`VITE_INDEXABLE=0`). Bien: `lang="es"`, skip link, foco visible, objetivos de 44 px, JSON-LD de producto.

## Anexo B. Herramientas del equipo
Ya instaladas y recomendadas:
- `frontend-design`, `ecc:frontend-design-direction`, `ecc:taste` / `ecc:taste-application`: dirección estética que no parezca plantilla (Dot, si puede cargarlas; si no, se le pega el resumen de la sección 3).
- `ecc:design-system`: tokens (color, tipografía, espacio) en `:root` coherentes para claro y oscuro.
- `ecc:ui-canvas` / `codesign:*`: bocetos de pantalla para que Marcos apruebe antes de programar.
- `ecc:frontend-a11y` / `ecc:accessibility`: revisión de contraste, teclado y combobox del buscador.
- `ecc:motion-foundations` / `ecc:motion-patterns` / `ecc:make-interfaces-feel-better`: microinteracciones sutiles con `reduced-motion`.
- `ecc:react-performance`, `ecc:vite-patterns`: lista larga, carga diferida, presupuesto de JS.
- `ecc:seo`, `searchfit-seo:technical-seo` / `schema-markup`: prerender, Open Graph, sitemap real (cuando Marcos abra el sitio a Google).
- `ecc:browser-qa`, `webapp-testing`, `auditoria-usuario`: capturas y auditoría como usuario antes de cada entrega.
- Higgsfield (`remove_background`, `upscale_image`, `generate_3d`) y Canva (`remove-background`, `generate-image`): fondo limpio y mejora de fotos reales; NO para inventar fotos de producto; 3D solo con permiso de Marcos y gasto de créditos aprobado.
Faltan:
- Un fotógrafo/proceso de fotos: lo que más sube la calidad percibida son fotos reales sobre fondo uniforme de los 401 productos sin foto; ninguna herramienta de diseño lo reemplaza.
- Modelos 3D (.glb) de frascos: no existen; sin ellos el visor 3D no se justifica.
- Lighthouse CI en el flujo (hoy los 3 CI no miden rendimiento): proponer un 4.º chequeo informativo.
- Tipografías con licencia autoalojadas (woff2): elegir con Marcos (alternativas libres: Fraunces, Inter, DM Sans, Playfair Display, bajo licencia SIL OFL).

## Decisiones de Marcos (26-nov, tarde)
- Quien diseña: Dot/ChatGPT con esta guía; Claude nube revisa y publica lo que Marcos apruebe pantalla por pantalla.
- Estilo: entregar las 3 direcciones como propuestas para elegir (A premium oscuro y dorado; B claro, limpio y violeta #6d28d9; C colorido y juvenil por área). Marcos escoge una.
- Fotos: no se muestran fotos equivocadas; Claude y N2 buscan las correctas (ver CANAL_DOT_CLAUDE.md).
- Sitio vivo (cerrado a Google): https://norexos-tienda-95ou.onrender.com

## ORDEN DE MARCOS (27-nov): diseño principal
El diseño principal de la tienda debe parecerse a `referencia/MACGEN_DISENO_PRINCIPAL.jpg` (hero 3D violeta con productos en podios, cabecera de vidrio con buscador, barra de categorías, tarjetas horizontales con «Comprar ahora» verde, franja de confianza). Detalle completo en `DIRECCION_DISENO_MACGEN.md`. Esta referencia manda sobre las 3 direcciones anteriores.
- Rúbrica de revisión (27-nov): `RUBRICA_REVISION_MACGEN.md`. Cada entrega se puntúa con ella y se aprueba con ≥8 en los 8 ejes.
- Checklist maestro (27-nov): `checklist_aprobacion_chatgpt.md`; la sección 1 es de rechazo automático.
- Decisiones de Marcos 27-nov (tema de color, icono de usuario, textos de confianza): `DECISIONES_MARCOS_TIENDA_27NOV.md`.
