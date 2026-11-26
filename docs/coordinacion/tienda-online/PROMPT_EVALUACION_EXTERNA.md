# Prompt para evaluación externa (DeepSeek / Gemini)

Copia todo lo de abajo en el modelo. No incluye datos privados. Adjunta las capturas (móvil 390 px y escritorio 1440 px) y, si quieres, la guía `GUIA_DOT_DISENO_V2.md` pegada al final.

---

Eres un director de diseño y experto en ecommerce de belleza y suplementos, con criterio de rendimiento web y accesibilidad. Evalúa de forma crítica y concreta el diseño actual de una tienda online y la guía de rediseño que se le entregó al diseñador.

## Contexto
- Tienda de catálogo en República Dominicana (precios en RD$, ITBIS incluido). No hay pago en línea: el cliente arma un carrito y pide una cotización por WhatsApp. Cuatro grupos de producto: maquillaje, suplementos (marcas como Optimum Nutrition, MuscleTech, Dymatize), fajas y tenis.
- Tecnología: sitio estático (Vite + React), 930 productos en un archivo JSON, fotos locales WebP (cerca de 530 productos con foto, 400 sin foto). Cada producto tiene una sola variante; las tallas y tonos son productos separados.
- Restricciones técnicas: política de seguridad estricta (sin scripts, estilos ni imágenes de terceros, fuentes autoalojadas), sin servidor propio para búsqueda.
- Problemas reportados por el dueño: se ve demasiado sencillo, sin detalle; las tarjetas de producto son enormes (2 por fila en móvil, títulos grandes de hasta 5 líneas, tarjeta de unos 630 px de alto); falta un buscador destacado arriba con sugerencias en vivo; las fotos se recortan (frascos y etiquetas cortados) y algunas no corresponden al producto; quiere calidad premium.
- Medidas actuales: lista de suplementos de 89 600 px de alto en móvil (279 tarjetas montadas de golpe), cuadro de búsqueda sin sugerencias, filtro solo por categoría, fotos con recorte tipo "cover", marcas vacías en 425 productos.

## Qué evaluar
1. El diseño actual (capturas adjuntas) por pantalla: Inicio, Catálogo, Ficha, Carrito.
2. La guía de rediseño V2 (texto adjunto): ¿es completa, realista y medible? ¿qué falta o sobra?

## Qué entregar (en este formato, en español)
A. **Puntuación 1 a 10 por eje**, con una línea de justificación cada uno, para el diseño actual y, aparte, para lo que promete la guía:
 Primera impresión y marca; jerarquía visual; tarjetas de producto; búsqueda y filtros; navegación; ficha de producto; carrito y proceso de cotización; fotografía y recorte; accesibilidad; rendimiento percibido y real; confianza (señales que invitan a pedir); SEO básico; móvil; coherencia y detalle visual.
B. **Diez mejoras priorizadas** (de mayor a menor impacto), cada una con: qué cambiar, por qué, esfuerzo (bajo/medio/alto) y cómo medir que funcionó.
C. **Riesgos**: los cinco mayores riesgos del rediseño (técnicos, de datos, de marca, de rendimiento, de seguridad) y cómo mitigarlos.
D. **Lo que la guía debería cambiar**: lista corta de ajustes concretos al texto de la guía (criterios que faltan, metas poco realistas, reglas ambiguas).
E. **Referencias**: 3 tiendas que sirvan de modelo para este nivel (belleza y suplementos) y qué copiar de cada una (patrón, no el diseño literal).
F. **Veredicto**: una frase: ¿está lista la guía para entregarse al diseñador? Sí / Sí con cambios / No, y por qué.

## Reglas
- Sé específico (números, tamaños, ejemplos), evita generalidades.
- Si no puedes verificar algo con las capturas, dilo en vez de suponer.
- No propongas cobro en línea, cuentas de usuario ni backend nuevo: están fuera de alcance.
- No pidas ni inventes datos privados del negocio.
- Máximo 1 500 palabras.
