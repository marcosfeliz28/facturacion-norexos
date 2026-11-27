# Checklist maestro de aprobación — MACGEN (React + Vite)

Origen: propuesta de DeepSeek/Gemini (27-nov) tras revisar la rúbrica de Claude nube. Uso: filtro de calidad para cada entrega de ChatGPT/Dot. Si falla un punto de la sección 1, se rechaza y se devuelve. Las demás secciones se puntúan con la rúbrica (aprobar con ≥8 en los 8 ejes). Complementa `RUBRICA_REVISION_MACGEN.md`.

**Ajustes de Claude nube al texto original:**
- Botón verde: `#15803D` o `#1E7E34` con texto blanco bold, o texto negro; en cualquier caso medido ≥ 4.5:1.
- «Cero desbordamiento horizontal» se comprueba midiendo (`scrollWidth == innerWidth` a 390 px); no vale tapar el problema con `overflow-x: hidden` en el body.
- Fuentes autoalojadas (la CSP bloquea Google Fonts).

## 1. Rechazo automático (no negociables)
- [ ] Sin 3D real ni `backdrop-filter: blur()` en celular: podios y vidrio con CSS ligero o una imagen .webp estática.
- [ ] Áreas táctiles ≥ 44×44 px a 390 px (botones, iconos de cabecera, chips, buscador).
- [ ] Cero desbordamiento horizontal a 390 px (medido).
- [ ] Foco visible con teclado (`:focus-visible`, contorno 2 px; nunca `outline: none`).
- [ ] Solo los textos de confianza aprobados en `DECISIONES_MARCOS_TIENDA_27NOV.md`; nada de «originales», «criterio científico», «envío seguro» ni «compra segura».
- [ ] LCP < 2.5 s: imagen del hero con `fetchpriority="high"` en WebP/AVIF.

## 2. Negocio real
- [ ] Las 3 áreas visibles y navegables (Maquillaje, Suplementos, Fajas y tenis) desde el hero y la barra de categorías.
- [ ] Los 3 carritos separados con su contador o acceso claro; no hay carrito global.
- [ ] Tarjetas con precio RD$ y estado (Disponible, Pocas unidades, Agotado).
- [ ] Botones de compra llevan al flujo de cotización por WhatsApp (sin pasarela ficticia).
- [ ] Icono de usuario («Mi espacio» local, sin login) y 4 círculos como selector de tema con AA en cada color, según `DECISIONES_MARCOS_TIENDA_27NOV.md`.

## 3. Fidelidad visual (1440 px)
- [ ] Espaciado en múltiplos de 8 px.
- [ ] Hero 460–540 px; H1 44–52 px (800); botón verde primario y secundario de vidrio.
- [ ] Podios: una imagen compuesta .webp < 180 KB; producto central ~15 % más grande; vidrio simulado con CSS.
- [ ] Tarjetas: 5 columnas, gap 16 px, `object-fit: contain`, textos a 2 líneas.
- [ ] Botón verde con contraste AA (ver ajuste arriba).

## 4. Celular (390 px)
- [ ] Buscador visible: barra sticky de 44 px bajo la cabecera o campo en la cabecera (nunca solo una lupa).
- [ ] Carruseles con `scroll-snap-type: x mandatory`, mostrando ~1,5 tarjetas.
- [ ] Cabecera: logo, menú hamburguesa y carrito con contador.
- [ ] Hero apilado: texto y botones arriba (≥ 44 px), imagen de podios abajo (≤ 220 px).
- [ ] Franja de confianza en 2 columnas o carrusel.

## 5. Accesibilidad y rendimiento extra
- [ ] Enlace «saltar al contenido».
- [ ] `aria-live` al agregar al carrito.
- [ ] Hero ≤ 120 KB en celular (srcset); peso inicial < 600 KB.
- [ ] CLS ≤ 0.05 (imágenes con width/height o aspect-ratio).
- [ ] `prefers-reduced-motion` desactiva animaciones.

## 6. Rúbrica (1–10)
| # | Eje | 6 | 8 | 10 |
|---|---|---|---|---|
| 1 | Lógica de negocio | ignora áreas o precios/stock | 3 áreas y precios, falla en los 3 carritos | 3 áreas, 3 carritos, RD$, stock y WhatsApp |
| 2 | Fidelidad visual | pierde la jerarquía del hero | fiel en 1440 px, diferencias menores | estética MACGEN exacta sin sobrecarga |
| 3 | Celular | hero alto o buscador/carrito escondidos | cabecera limpia, buscador arriba, carruseles | ergonomía impecable, toques ≥ 44 px |
| 4 | Rendimiento | Lighthouse 75–84 o hero > 200 KB | 85–89, hero ≤ 150 KB, CLS ≤ 0.08 | ≥ 90, LCP ≤ 2.5 s, CLS ≤ 0.05 |
| 5 | Accesibilidad | contraste justo o sin foco | AA y teclado | 100 % AA, aria-live, skip-link, semántica |
| 6 | Calidad de código | estilos en línea o componentes enormes | componentes separados y props/estado correctos | limpio, sin dependencias innecesarias |
| 7 | Microinteracciones | estados básicos | hover, foco y skeletons | transiciones 150–200 ms y feedback al agregar |
| 8 | Textos y promesas | textos de la imagen sin validar | corrige algunos | sin promesas no aprobadas |

Firma: Revisor · Estado (Aprobado / Rechazado + motivo) · Fecha.
