# Prompt para DeepSeek y Gemini: criterios para revisar el diseño MACGEN que hará ChatGPT

Adjunta la imagen `referencia/MACGEN_DISENO_PRINCIPAL.jpg` y pega el texto de abajo.

---

Eres revisor senior de diseño de e-commerce y de accesibilidad. No vas a diseñar nada: el diseño lo construye otra IA (ChatGPT). Tu trabajo es definir cómo se va a revisar.

La imagen adjunta es el diseño principal aprobado por el dueño para la tienda online MACGEN (República Dominicana; áreas: maquillaje, suplementos, fajas y tenis). La tienda real es una web React + Vite, ligera, que se usa sobre todo en el celular (390 px de ancho) y también en computadora (1440 px). Hay 3 carritos separados por área y la compra termina en una cotización por WhatsApp. No inventes datos del negocio.

Entrega, en este orden:

1. **Inventario de la imagen**: cada elemento que se ve (cabecera, buscador, hero, podios, barra de categorías, tarjetas, botones, franja de confianza), con su propósito en una línea.
2. **Criterios de aceptación medibles** para comparar la implementación de ChatGPT con la imagen: proporciones, alineación y simetría, espacios (en px), tamaños de texto, colores (hex aproximados que veas), estados (hover, activo, agotado), y qué debe pasar en 390 px (qué se apila, qué se oculta, dónde queda el buscador y el carrito).
3. **Checklist de rendimiento y accesibilidad** realista para este hero con vidrio y 3D: Lighthouse móvil, CLS, peso máximo de la imagen del hero, contraste AA del texto sobre el fondo violeta, tamaño mínimo de toque (44 px), navegación con teclado.
4. **Riesgos**: qué partes de la imagen son difíciles o caras de lograr en web sin perder velocidad, y una alternativa ligera para cada una.
5. **Textos que no se deben publicar sin confirmación del dueño**: señala en la imagen cualquier promesa (envío, pago, garantía, “originales”) que necesite su aprobación.
6. **Rúbrica de 1 a 10** con 8 ejes para puntuar cada entrega de ChatGPT contra la imagen, con qué significa un 6, un 8 y un 10 en cada eje.

Sé específico (px, hex, porcentajes). Si algo no se distingue bien en la imagen, dilo en vez de suponer.
