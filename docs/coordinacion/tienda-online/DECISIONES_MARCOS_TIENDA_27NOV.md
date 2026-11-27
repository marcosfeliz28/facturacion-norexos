# Decisiones de Marcos sobre la tienda MACGEN (27-nov-2026)

Mandan sobre la rúbrica y el checklist en estos tres puntos.

## 1. Círculos de colores de la cabecera: SÍ, selector de tema
Sirven para que el cliente ponga la pantalla al color que le guste (más cómodo al comprar). Cuatro temas: violeta (por defecto, MACGEN), verde, azul y amarillo.
- Cambian solo el color de acento (botones secundarios, subrayados, brillos, bordes); la estructura y el botón de compra siguen igual.
- Cada tema debe pasar contraste AA en todos sus textos y botones (el amarillo necesita texto oscuro).
- La elección se guarda en el navegador del cliente (localStorage con try/catch) y se respeta al volver; sin cuenta ni servidor.
- Botón accesible: etiqueta «Cambiar color de la pantalla», cada círculo con nombre del color, toque ≥ 44 px.

## 2. Icono de usuario: SE QUEDA y habrá cuentas de cliente (decisión ampliada, 27-nov)
- El cliente puede comprar **como anónimo** (como hoy) o **crear su usuario**.
- Si crea usuario con su correo, completa sus datos y **autoriza recibir publicidad**, gana **puntos** que se acumulan. La forma de canjearlos la decide Marcos después.
- Mientras no exista el servidor de cuentas, el icono abre «Mi espacio» local (cotizaciones, carritos, color) y el botón «Crear mi cuenta» queda visible pero marcado «Próximamente».
- Diseño de las pantallas (registro, entrar, mi cuenta, mis puntos): lo hace ChatGPT/Dot. La parte de servidor, base de datos y seguridad: Claude nube (ver `PLAN_CUENTAS_Y_PUNTOS.md`).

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
