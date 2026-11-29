# Rúbrica de revisión del diseño MACGEN (consolidado DeepSeek + Gemini, 27-nov)

Para: Dot/ChatGPT (quien diseña y construye) y Claude nube (quien revisa). Referencia: `referencia/MACGEN_DISENO_PRINCIPAL.jpg`. Cuando DeepSeek y Gemini difieren, manda lo marcado aquí.

## Criterios obligatorios (escritorio 1440 px)
- Contenedor 1280–1360 px, margen lateral 24 px. Cabecera 64–72 px.
- Hero 460–540 px de alto: en 1440×900 deben verse hero + barra de categorías sin scroll. Texto 38–42 % / composición de productos 58–62 %. Producto central ~15 % más grande.
- Barra de categorías 56–64 px, radio 14–16 px, solapa el hero −24 a −32 px.
- Tarjetas: 5 columnas, gap 16 px, radio 12–14 px, padding 12–16 px, foto `contain` (35–40 % de la tarjeta), altura uniforme, nombre a 2 líneas, **precio RD$ y estado de disponibilidad visibles** (el catálogo real los tiene).
- Franja de confianza: 5 columnas, divisores 1 px, iconos 32 px.
- Tipos: H1 44–52 px (800, line-height 1.08); subtítulo 16–18 px; nav y categorías 14 px; marca 11–12 px; nombre 13–14 px bold; botón 14 px bold. Fuentes **autoalojadas** (la CSP bloquea Google Fonts), solo los pesos usados, `font-display: swap`.
- Colores: oscuro #1E1838–#2D2254; violeta #7C3AED / brillo #9D6BFF (marca #6d28d9); fondo claro #ECE8F8–#F7F5FC; texto #1E1B3A / #524D70.
- **Botón verde con contraste AA**: verde oscuro **#15803D** (o validado ≥4.5:1) con texto blanco bold; hover más oscuro. No usar #22C55E/#34B349 con texto blanco.
- Estados: hover tarjeta (−2 px y sombra suave), foco visible 2 px #9D6BFF, «Pocas unidades» ámbar #D97706, «Agotado» atenuado con botón deshabilitado.

## Celular (390 px)
- Cabecera 56 px: logo, menú hamburguesa 44×44 y carrito con contador de los 3 carritos. Buscador como barra sticky de 44 px debajo de la cabecera.
- Hero apilado: texto y botones arriba (≥44 px), productos debajo 180–220 px (una imagen compuesta), sin foto de fondo del gimnasio.
- Categorías y destacados: carrusel horizontal con scroll-snap o 2 columnas; nunca 5 columnas apretadas. Franja de confianza en 2 columnas o carrusel. Cero scroll horizontal.

## Rendimiento y accesibilidad
- Lighthouse móvil **≥ 90**, LCP ≤ 2.5 s, CLS ≤ 0.05, página de inicio ≤ 600 KB.
- Hero: **una sola imagen .webp pre-renderizada** de la composición (1200w y 600w, ≤180 KB / ≤120 KB) con `fetchpriority="high"`; nada de Three.js ni 5 PNG sueltos.
- `backdrop-filter` solo en la barra de categorías en escritorio; en celular fondos semitransparentes sólidos. Fondo con gradientes CSS.
- WCAG AA en todo texto (sobre lavanda claro poner fondo oscuro detrás del texto), toques ≥44 px, teclado completo con foco visible, enlace «saltar al contenido», `prefers-reduced-motion`.

## Negocio (no negociable)
- 3 áreas visibles (maquillaje, suplementos, fajas y tenis): el hero y las categorías cambian por área; el inicio no puede ser solo de suplementos.
- Datos solo de `/catalog.json`; 3 carritos y cotización por WhatsApp intactos; no tocar api.ts, cart.ts, orders.ts, types.ts.
- Fotos reales del producto exacto; sin foto → tarjeta con marca y nombre.

## Decisiones de Marcos (27-nov): ver `DECISIONES_MARCOS_TIENDA_27NOV.md` (círculos = selector de tema; icono de usuario se queda como «Mi espacio» local; textos de confianza aprobados). Lista original:
- Función de los **4 círculos de colores** de la cabecera (¿selector de área?).
- **Icono de usuario**: la tienda no tiene cuentas (cotiza por WhatsApp); ¿se quita?
- Textos del hero y de la franja de confianza: «Suplementos originales, seleccionados con criterio», «Productos originales y de marcas líderes», «Selección experta con criterio científico», «Envío seguro y confiable», «Atención especializada para tu objetivo», «Compra segura y protección de datos». Hasta que apruebe, usar solo «Cotización directa por WhatsApp».

## Rúbrica (1–10, aprobar con ≥8 en todos)
| Eje | 6 | 8 | 10 |
|---|---|---|---|
| 1. Fidelidad a MACGEN | violeta/verde parecidos, pierde jerarquía o vidrio | fiel en 1440 px con diferencias menores | estética MACGEN exacta sin sobrecarga |
| 2. Simetría y alineación | alturas o márgenes desiguales | rejillas alineadas en 1440 y 390 | alineación milimétrica, sistema de 8 px |
| 3. Celular 390 px | sin scroll horizontal pero hero alto o buscador escondido | cabecera limpia, buscador arriba, carruseles | ergonomía a una mano, toques ≥44 px |
| 4. Rendimiento | Lighthouse 75–84 o hero >200 KB | 85–89, hero ≤150 KB, CLS ≤0.08 | ≥90, LCP ≤2.5 s, CLS ≤0.05 |
| 5. Accesibilidad | contraste justo o sin foco | AA en principales y teclado funcional | 100 % AA (incluido botón verde), reduced-motion |
| 6. Negocio real | esconde un área o datos inventados | 3 áreas, RD$, estados, 3 carritos | integración total y sin promesas no aprobadas |
| 7. Fotos y placeholders | fotos sin cortar casi todas | `contain` en todas y placeholder uniforme | ninguna cortada, carga diferida, placeholder elegante |
| 8. Microinteracciones | estados básicos | hover, foco, stock y skeletons | transiciones 150–200 ms, feedback al agregar |
