# WEB-04 · «Mis cotizaciones» y cuenta en la tienda: revisión de interfaz (parte de la candidata APP-02)

Se trabaja **dentro de `dot/cuentas-integrada-17dic`** después de terminar APP-02 (mismo push). Lee `00-LEEME-REGLAS-Y-ORDEN.md`. Archivos: `cuenta.tsx`, `cotizaciones-guardadas.tsx`, `orders.ts` en `apps/tienda`.

## Contexto

Norexos 1 **no revisó a fondo** esta interfaz (solo la API). Las banderas siguen **apagadas**; la UI solo se ve con la bandera encendida en pruebas.

## Pasos

1. Con la bandera encendida **solo en el entorno de pruebas**, recorre: crear cuenta (teléfono + contraseña), entrar, salir, guardar una cotización, ver la lista, ver el detalle, repetir (debe mostrar las líneas omitidas y los cambios de precio que devuelve el servidor, ARREGLO 2), exportar datos, borrar la cuenta.
2. Con la bandera **apagada**, la tienda debe verse y comportarse **exactamente** como hoy: sin enlaces a cuenta, sin rutas nuevas visibles, y el botón de WhatsApp funciona igual. Pruébalo con una captura comparativa.
3. **Si guardar falla** (tope, red caída, 429), el botón de WhatsApp sigue abriendo el mensaje: pruébalo simulando el error.
4. Accesibilidad: botones y campos ≥ 48 px, etiquetas asociadas, mensajes de error anunciados (`aria-live`), foco visible, orden de tabulación lógico, contraste ≥ 4.5:1, 320 px sin desbordes.
5. Privacidad en pantalla: texto del consentimiento visible **antes** de guardar, con versión y fecha; el texto de retención dice que está sujeto a revisión legal. La contraseña nunca aparece en la URL, `localStorage` ni consola.
6. Seguridad en el navegador: el teléfono no se muestra completo en listas (solo últimos 4); ningún token queda en `localStorage`; cerrar sesión limpia el estado.
7. Diseño: sigue las órdenes de la directora de arte. Dudas visuales → déjalas anotadas, no decidas.

## No hacer

No toques carrito, pedidos ni el flujo de compra. No agregues pago.

## Hecho cuando

Capturas (bandera apagada y encendida, 320 y 1280 px), lista de fallos arreglados con SHA y de pendientes para diseño.
