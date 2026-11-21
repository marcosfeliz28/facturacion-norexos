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
