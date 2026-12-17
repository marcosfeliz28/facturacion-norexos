# WEB-01 · Cotización MACGEN: QA móvil y accesibilidad (`claude/tienda-cot-mezcla` df5873ce5)

Rama: `dot/tienda-cot-qa` desde `claude/tienda-cot-mezcla`. Lee `00-LEEME-REGLAS-Y-ORDEN.md`. Código en `apps/tienda`.

## Qué es

La cotización de la tienda arma un mensaje de WhatsApp **por área** (asesora/teléfono según el área) y un **PDF proforma**. No guarda nada en servidor (eso es APP-02, apagado). La forma de comprar y facturar **no se cambia**.

## Pasos

1. Compila y corre la tienda en local. Prueba con Playwright en 320, 375, 768 y 1280 px: sin desbordes horizontales, botones ≥ 48 px de alto, foco visible con teclado, contraste ≥ 4.5:1 (calcula con las variables CSS reales).
2. **WhatsApp por área:** una cotización con productos de dos áreas genera mensajes separados, cada uno al número correcto; el texto no pierde tildes ni «ñ»; el enlace `wa.me` codifica bien (`&`, `#`, saltos de línea, comillas); un carrito vacío no abre nada. Comprueba que los números salen de la configuración y no están repetidos en varios archivos.
3. **PDF proforma:** abre con datos de ejemplo; totales = suma de líneas; precios **con ITBIS incluido** como en la tienda (nunca restes ni sumes ITBIS por tu cuenta); el nombre del archivo no tiene caracteres raros; nombres largos de producto no se cortan ni rompen el diseño; funciona en iPhone Safari y Android Chrome (si no puedes probar en dispositivo real, di que no).
4. **Número de pedido** `WEB-aammdd`: hoy lo inventa el navegador; confirma que dos cotizaciones el mismo día no se confunden en el PDF y el mensaje. No lo cambies (es de APP-02).
5. **Casos límite:** producto agotado, variante sin precio (precio 0 **no** debe cotizarse como gratis: muestra «consultar»), 50 líneas, nombre con comillas, cantidad 0 o negativa.
6. Arregla solo fallos reales de forma mínima, con prueba que falle antes y pase después. Cambios visuales: solo lo que mande la directora de arte («MacGen: rediseño visual»).

## No hacer

No toques precios, carrito, pedidos, inventario ni facturación. No agregues datos de pago.

## Hecho cuando

Reporte con capturas por ancho de pantalla, lista de fallos encontrados y arreglados (SHA), y lo que no se pudo probar (dispositivos reales).
