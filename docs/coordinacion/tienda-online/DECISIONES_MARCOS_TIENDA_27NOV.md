# Decisiones de Marcos sobre la tienda MACGEN (27-nov-2026)

Mandan sobre la rúbrica y el checklist en estos tres puntos.

## 1. Círculos de colores de la cabecera: SÍ, selector de tema
Sirven para que el cliente ponga la pantalla al color que le guste (más cómodo al comprar). Cuatro temas: violeta (por defecto, MACGEN), verde, azul y amarillo.
- Cambian solo el color de acento (botones secundarios, subrayados, brillos, bordes); la estructura y el botón de compra siguen igual.
- Cada tema debe pasar contraste AA en todos sus textos y botones (el amarillo necesita texto oscuro).
- La elección se guarda en el navegador del cliente (localStorage con try/catch) y se respeta al volver; sin cuenta ni servidor.
- Botón accesible: etiqueta «Cambiar color de la pantalla», cada círculo con nombre del color, toque ≥ 44 px.

## 2. Icono de usuario: SE QUEDA
La tienda no tiene cuentas (cotiza por WhatsApp), así que el icono debe tener una función real sin login: abre «Mi espacio» con lo guardado en este navegador — mis cotizaciones enviadas (resumen), mis carritos por área y el color elegido — y un acceso para hablar por WhatsApp. Nada de formulario de contraseña ni datos personales en el servidor.

## 3. Textos de confianza: decididos por Claude nube con DeepSeek y Gemini
Marcos delegó la decisión. Criterio común de las tres revisiones: publicar solo lo que es verdad hoy y se puede comprobar; nada de promesas legales o de servicio no confirmadas.

**Aprobados:**
- Hero (subtítulo): «Maquillaje, suplementos, fajas y tenis en un solo lugar».
- Franja de confianza (5):
  1. «Cotización directa por WhatsApp» — te responde la asesora de cada área.
  2. «Precios en RD$ con ITBIS incluido».
  3. «Disponibilidad al día» — tomada de nuestro inventario.
  4. «Tienda física en Plaza Lope de Vega» — Santo Domingo.
  5. «Atención personalizada» — asesoras por área.

**No se publican** (sin confirmar o sin forma de comprobarlo): «Suplementos/Productos originales», «seleccionados con criterio», «criterio científico», «Envío seguro y confiable», «Compra segura y protección de datos». Si Marcos confirma alguno más adelante, se agrega.
