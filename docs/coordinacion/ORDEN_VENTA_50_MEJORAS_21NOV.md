# Orden: 50 mejoras de la página de venta (Marcos, 21-nov-2026)

Página: `apps/web/public/venta/index.html` en `producto-nexora` (en vivo: nexora-saas-web.onrender.com/venta/).
Reglas: solo diseño y texto de /venta/. Sin API, base de datos ni dinero. Sin scripts en línea (CSP: usar /venta/*.js). Precios = los 4 planes de la API (RD$1,250 / 2,000 / 4,000 / 7,000). Claude nube revisa y publica con los CI en verde y el sí de Marcos.

## Estado medido hoy (N1)
Ya hay: H1 «Vende con claridad. Decide con datos.», ES/EN, prefers-reduced-motion, 1 acordeón.
Falta: og:image/og:title, favicon, datos estructurados, lazy loading, plan «Más popular», «Nexora» aparece 3 veces (debe ser Norexos), queda 1 «[FALTA DATO]».

## Lote 1 (primero, en una rama)
- **ChatGPT nube** (`chatgpt-nube/venta-lote1`): 2 (Nexora→Norexos), 11–12 (titular y subtítulo), 17, 19, 23 (cómo funciona en 3 pasos), 29 (FAQ: precios, IA, pagos, soporte, migración), 31 (plan recomendado con «Más popular»), 34, 35 (piloto 60 días), 37 (pago en 3 pasos), 49 (title, description, og, favicon, JSON-LD), quitar [FALTA DATO].
- **Dot** (`dot/venta-lote1`): 1 (tokens), 4–8 (paleta violeta #6d28d9, Inter/Manrope, fondo del hero, radios, sombras), 13 (captura real del tablero en marco de navegador), 18 (navbar translúcida), 20, 21–22 (bento), imagen OG 1200×630.
- **Claude nube**: 46–48 medir antes y después (peso, LCP, contraste AA, teclado) y revisar.

## Lote 2
3, 9, 10, 14, 16 (video de 60 s), 24, 32, 33, 36, 41–45.

## No se hace sin datos reales (no inventar)
25 métricas, 26 testimonios, 27 logos, 28 caso de éxito: solo con clientes piloto reales y su permiso.
40 urgencia: solo si Marcos fija cupos o fecha real.

## Espera decisión de Marcos
15, 38, 39 (número de WhatsApp de ventas), 50 (qué analítica).

## Revisión N1 de chatgpt-nube/venta-lote1 (398878c5, CI verde) — 22-nov
Aprobada en contenido (marca, precios = billing-plans.ts, IA 100/250/600/1500, sin scripts en línea, sin datos inventados). Antes de publicar:
1. **ChatGPT nube:** en `datos-estructurados.js` lowPrice/highPrice como número sin coma: `"1250"` y `"7000"`.
2. **ChatGPT nube:** og:image con URL absoluta (`https://nexora-saas-web.onrender.com/venta/og.png`) apuntando a la imagen de Dot; añadir og:image:width 1200 y height 630.
3. **Dot:** entregar `apps/web/public/venta/og.png` 1200×630 (B2).
4. Espera a Marcos: ¿prueba de 7 días, piloto de 60 días o ambos? y número de WhatsApp (va en `whatsapp.js`).

## Lote 1b para ChatGPT nube (segunda lista de Marcos, 22-nov) — sobre `chatgpt-nube/venta-lote1-n1`
Datos reales, no inventar (fuente `apps/api/src/billing-plans.ts` y `platform-ai-packs.ts`):
1. **Diferenciar planes** en cada tarjeta: Autoservicio 1 sucursal · 1 caja · 2 usuarios · 100 IA; Básico 1 · 2 · 3 · 250; Pro 2 · 6 · 10 · 600; Premium 5 · 20 · 30 · 1,500. Una micro-línea distinta por plan.
2. **Precios**: «Precios en RD$, mensuales» y `font-variant-numeric: tabular-nums` en todos los montos.
3. **Paquetes extra de IA**: RD$399 = 100 (RD$3.99 c/u) y RD$999 = 300 (RD$3.33 c/u, ahorra 17 %); botón «Pedir paquete» con WhatsApp prellenado; vigencia: solo el mes en que se acreditan.
4. **Al agotar la IA**: «Te avisamos; el resto del sistema sigue funcionando igual y puedes pedir un paquete extra.»
5. **Qué hace la IA**: 3 ejemplos (qué se vende más, resumen del día, alertas de margen bajo).
6. **Navegación con anclas**: Planes · Paquetes IA · Pagos · Preguntas · Contacto.
7. **Pagos** como 3 tarjetas (transferencia, efectivo, tarjeta en local) y frase positiva en vez de «esta página no captura tarjetas».
8. **WhatsApp prellenado por plan** con el nombre y el monto del plan.
9. **Pie** en columnas (Marca, Secciones, Contacto, Legal). Sin correo ni dominio hasta que Marcos los fije.
10. Bloque corto «¿Necesitas más sucursales o integración? Habla con ventas».
No: testimonios, logos, cifras de clientes ni urgencia (sin datos reales).

## Decisiones de Marcos (22-nov) y orden de calidad para ChatGPT nube + Dot
1. **Solo prueba de 7 días.** Quitar la sección «Piloto acompañado de 60 días» y toda mención al piloto. CTA principal: «Probar 7 días gratis».
2. **WhatsApp de ventas: 18296101655** (RD +1 829-610-1655). Ponerlo en `whatsapp.js` (`WHATSAPP_NUMERO = "18296101655"`) o directo en los enlaces `https://wa.me/18296101655?text=...`. Botón flotante de WhatsApp en móvil.
3. **Marcos no aprueba el diseño actual: quiere más calidad.** Rehacer el visual (sobre `venta-lote1-n1` + lote 1b), nivel SaaS B2B de primera (referencia de estilo: Linear, Stripe, Vercel; sin copiar):
   - Héroe en 2 columnas: texto + CTA a la izquierda; a la derecha una **captura real del tablero de Norexos** (Dot la toma de la app con datos de demostración) en marco de navegador, perspectiva ligera y sombra suave.
   - Sistema de diseño: violeta #6d28d9 como acento, neutros oscuros con más profundidad (fondo con malla de gradiente sutil o grid fino), Inter/Manrope, radios 16 px, bordes 1 px, sombras multicapa.
   - Funciones en **bento** asimétrico, cada bloque con un mini visual propio (ticket, gráfico de ventas, alerta de margen, inventario), no solo íconos.
   - Planes: tarjetas con alturas iguales, botón alineado abajo, plan Pro elevado con «Más popular», montos grandes con tabular-nums.
   - Microinteracciones suaves (150–250 ms), revelado al hacer scroll, respetando prefers-reduced-motion.
   - Imagen OG 1200×630 en `/venta/og.png`.
   - Entregar capturas en celular (390 px) y computadora (1366 px) antes de pedir revisión.
   Reglas igual: sin scripts en línea, sin API/BD/dinero, sin testimonios ni cifras inventadas.

## Orden de Marcos (22-nov): /venta/ en 3D y súper alta definición — ChatGPT nube + Dot
Capturas de todas las versiones (revisadas por N1) en `docs/coordinacion/evidencia-venta-calidad-n1/`. Base: `chatgpt-nube/venta-calidad` (ac355ff7). Nueva rama: `chatgpt-nube/venta-3d`.
1. **Héroe en 3D**: el tablero de Norexos como objeto 3D (pantalla/laptop flotando con perspectiva, reflejo y sombra realista), con parallax suave al mover el mouse o al hacer scroll. Hecho con CSS 3D transforms o una imagen 3D renderizada (WebP/AVIF); **sin librerías pesadas** (nada de three.js > 150 KB). Con prefers-reduced-motion: imagen fija.
2. **Súper alta definición**: todas las imágenes a 2x y 3x (`srcset`), la captura del tablero nítida a 2880 px de ancho, íconos en SVG, imagen OG 1200×630 nítida.
3. **Captura del tablero con datos de ejemplo**, no en cero: ventas de hoy RD$48,350 · 37 facturas, 3 cajas abiertas, 4 alertas de inventario, gráfico del año lleno. Empresa y personas ficticias. Quitar el recuadro de foco visible en el banner morado.
4. Bloques de funciones (bento) con mini visuales en 3D ligero (ticket, gráfico, alerta de margen, caja).
5. Peso: página inicial ≤ 600 KB sin contar imágenes diferidas; LCP < 2.5 s en móvil. Lazy loading para todo lo que no está en el primer pantallazo.
6. Entregar capturas 390 y 1366 px y un video corto (o GIF) del efecto 3D antes de pedir revisión.
Reglas igual: sin scripts en línea, sin API/BD/dinero, sin testimonios ni cifras de clientes inventadas.

## Orden de Marcos (22-nov, tarde): /venta/ a nivel de inversión millonaria

Estado: `chatgpt-nube/venta-3d` (con arreglo de N1 `81f4111c`) se publica hoy como base. `chatgpt-nube/venta-3d-b` tiene el tablero nítido en celular, pero el botón flotante de WhatsApp lo tapa.

Marcos pide: «extremadamente profesional, actualizado, animado y con diseños que parezcan de inversiones millonarias».

Para ChatGPT/Dot (rama nueva `chatgpt-nube/venta-premium` desde `producto-nexora`):
1. Referentes de nivel: Stripe, Linear, Vercel, Ramp, Mercury. Tipografía grande y precisa, mucho aire, una sola idea por bloque.
2. Animación con propósito: entrada del hero, tablero 3D con parallax suave, números que cuentan, secciones que se revelan al hacer scroll, microinteracciones en botones y tarjetas. Todo apagado con `prefers-reduced-motion`.
3. Tablero nítido en 390/1366/2880 (tomar lo bueno de `venta-3d-b`), sin que nada lo tape; WhatsApp flotante aparece solo después del hero.
4. Sección «Cómo funciona» con 3 pasos animados; bento de funciones con mini-visuales vivos (caja, inventario, IA, reportes).
5. Planes: tarjeta recomendada destacada, comparación clara, paquetes IA, 7 días gratis, WhatsApp 18296101655.
6. Rendimiento: ≤ 600 KB inicial, LCP < 2.5 s en celular, sin librerías > 150 KB, sin scripts en línea (CSP), español/inglés.
7. Prohibido: testimonios, logos de clientes, métricas o urgencia inventados; tocar API, base de datos o dinero.
8. Entrega: capturas 390 y 1366, video corto, 3 CI en verde. N1 revisa y publica con el sí de Marcos.

## Orden de Marcos (22-nov, noche): arreglos visuales del Inicio de la tienda (celular)

Rama `chatgpt-nube/inicio-visual` desde `nexora-cloud` **después** de que se mezcle `claude/inicio-portales` (las tarjetas ya abren su desglose; no quitar eso). Solo CSS/maquetación; sin API, base de datos ni dinero. Capturas de Marcos a 390 px (nexora-pos-web, 22-nov 15:26).

1. **Títulos con letras pegadas**: «Así van tus ventas» se lee «Asívan»; igual, más leve, «Accesos rápidos», «Cada categoría cuenta», «Pequeñas decisiones.». Corregir el espaciado entre letras de los títulos.
2. **Hueco en la cuadrícula**: «Alertas de inventario» queda sola en su fila con un espacio vacío a la derecha. Que ocupe el ancho completo o se reacomode la tira.
3. **Botón flotante «Mercancía» tapa contenido**: cubre el final de cada tarjeta al bajar. Dejar espacio inferior en la página (o reducir/ocultar el botón al desplazarse) para que nada quede debajo.
4. **Contenido bajo la barra del celular**: al bajar, el texto de las tarjetas pasa detrás de la hora y la batería. Respetar la zona segura (`env(safe-area-inset-top)`) o dar fondo opaco a la barra superior.

Entrega: capturas 390×844 antes/después de cada punto y los 3 CI verdes. Claude nube revisa y publica con el sí de Marcos.
