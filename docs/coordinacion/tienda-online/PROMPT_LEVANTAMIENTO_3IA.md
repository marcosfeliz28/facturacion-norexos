# Prompt para ChatGPT, DeepSeek y Gemini: levantamiento de diseño de la tienda

Copia y pega todo lo que sigue, igual, en las tres IA. Si pueden abrir enlaces, que abran el sitio; si no, adjunta capturas del móvil (390 px) y del computador (1440 px) de: Inicio, cada área, una ficha de producto y el carrito.

---

Eres un director de diseño de e-commerce de lujo (belleza, suplementos y moda deportiva) con experiencia en UX móvil, accesibilidad y conversión. Haz un LEVANTAMIENTO crítico y honesto de esta tienda online en español de República Dominicana.

Sitio: https://norexos-tienda-95ou.onrender.com

CÓMO ENTRAR Y VERIFICAR TODO (no tienes acceso a nuestro sistema interno ni a la base de datos; solo a lo público). Todo lo siguiente es público y de solo lectura:
- Sitio en vivo: https://norexos-tienda-95ou.onrender.com (rutas: /maquillaje, /suplementos, /fajas-tenis, /carrito; si una ruta no carga, entra por el inicio y navega con los enlaces).
- Datos completos del catálogo, en JSON público: https://norexos-tienda-95ou.onrender.com/catalog.json (campos: updatedAt e items[] con id, slug, name, brand, category, area, description, imageUrl y variants[] con label, price y availability). Es la misma fuente que alimenta el sitio.
- Fotos: cada imageUrl se abre como https://norexos-tienda-95ou.onrender.com + la ruta (por ejemplo /products/fotos/INV-2001.webp).
- Velocidad y calidad técnica: ejecuta o simula https://pagespeed.web.dev/analysis?url=https%3A%2F%2Fnorexos-tienda-95ou.onrender.com (móvil y escritorio).
Verifica tú mismo, antes de opinar, estas cifras: 956 productos publicados; 727 con foto y 229 sin foto (por área: maquillaje 170, fajas y tenis 49, suplementos 10); 270 aprox. agotados; descripciones vacías; marca vacía en muchos productos. Si NO puedes abrir el sitio, el JSON o las fotos, dilo claramente al inicio y limita tu análisis a lo que sí viste (capturas que te adjunte el dueño); no inventes lo que no puedas comprobar y marca cada hallazgo como VERIFICADO (lo viste/contaste) o SUPUESTO.
Capturas de apoyo (si las adjunta el dueño): móvil 390 px y escritorio 1440 px de inicio, cada área, ficha y carrito.
Contexto: tienda de catálogo con 3 áreas (Maquillaje, Suplementos, Fajas y tenis), 3 carritos separados, cotización por WhatsApp. Hoy se ve demasiado sencilla: tarjetas muy grandes, sin buscador destacado arriba, sin portada, poco detalle, fotos cortadas, mucha lista sin jerarquía. La meta es que se vea y se sienta LUJOSA, ordenada, simétrica y fácil de usar desde el celular, sin perder velocidad.

Evalúa cada eje con puntuación de 1 a 10, evidencia concreta (qué ves, dónde) y la mejora exacta:

1. Estética y lujo: paleta, tipografía, ritmo, espacios en blanco, sensación de marca premium.
2. Simetría y composición: alineación, rejilla, proporciones, tamaño de tarjetas y fotos.
3. Ergonomía móvil: zona del pulgar, tamaño de toques (≥44 px), barra de búsqueda y filtros, navegación inferior o fija.
4. Búsqueda y descubrimiento: buscador arriba con sugerencias en vivo, filtros por marca/categoría/precio/disponibilidad, orden, chips.
5. Ficha de producto: galería, variantes (tono/talla/sabor), disponibilidad, confianza, productos relacionados.
6. Carrito y cotización: claridad, resumen, envío por WhatsApp, errores y estados vacíos.
7. Calidad de imágenes: recortes, fondos, consistencia, ausencia de foto, carga progresiva.
8. Facilidad y confianza: textos, microcopia, garantías, contacto, accesibilidad (contraste AA, teclado).
9. Velocidad y calidad técnica: peso de página, carga diferida, CLS, Lighthouse móvil objetivo ≥90.
10. Motion y detalles: transiciones, microinteracciones, esqueletos de carga, estados agotado/pocas unidades.

Entrega, en este orden:
A. Puntuación total (promedio) y 3 líneas de diagnóstico.
B. Tabla de los 10 ejes con nota, evidencia y mejora.
C. Las 15 mejoras más importantes priorizadas (impacto alto/medio/bajo, esfuerzo S/M/L).
D. Propuesta de 3 direcciones visuales (1: oscuro y dorado premium; 2: claro, limpio y violeta #6d28d9; 3: colorido y juvenil por área), cada una con paleta (hex), dos tipografías gratuitas de Google Fonts, estilo de tarjeta, estilo de buscador y de botones.
E. Un wireframe en texto del Inicio y de la ficha en móvil.
F. Riesgos y qué NO tocar (precios, stock, carrito y pedidos funcionan; el diseño no debe romperlos).
G. Un prompt final, listo para pegar, que le diga a una IA programadora cómo implementar la mejor dirección con React + Vite, CSS propio ligero y sin librerías pesadas.

Reglas: no inventes datos del negocio; si algo no se puede ver, dilo; no recomiendes cosas de pago sin marcarlas; sé específico (medidas en px, colores hex), no genérico.
