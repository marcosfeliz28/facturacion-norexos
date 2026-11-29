# MACGEN · contrato de recorrido de Mi espacio

Fecha: 29 nov 2026. Estado: **especificación de revisión, sin integración**. Base: visto bueno visual D-137 de #81 V1, #82 V1.1, #83 V1.1, #84 V1.2, #85 V1.1, #86 V1.2 y #87 V1; auditoría de solo lectura D-135. Este documento fija criterios verificables para una candidata técnica aislada. No activa cuentas, correo, puntos, compras ni cotizaciones.

## Contratos existentes que se preservan

- Tres carritos independientes: Maquillaje, Suplementos y Fajas/tenis. El estado local observado usa `tienda.carts.v1`; no cambiar su formato sin migración y pruebas específicas.
- El color compartido usa `macgen-accent`, con violeta, esmeralda, cobalto y ámbar. Las maquetas aprobadas de #82/#83/#85/#86 ya usan esta clave; no escribir claves preview o legacy.
- Rutas observadas en checkout V3.7: `/carrito` y `/cotizacion/{maquillaje|suplementos|fajas-tenis}`. #81 es una maqueta independiente con enlaces previstos; antes de integrar, verificar que estos destinos sigan siendo vigentes.
- El recorrido como invitado permanece disponible. `Crear cuenta`, `Entrar con correo` y `Mis puntos` son únicamente conceptos «Próximamente». No montar formularios activos, enviar correos, calcular puntos ni guardar consentimiento a partir de estas maquetas.
- Catálogo, fotos, variantes, precios, existencias y pedidos no se modifican en este trabajo.

## Criterios para una candidata técnica aislada

### 1. Entrada a Mi espacio

El icono de cuenta en la cabecera debe tener un nombre accesible claro, objetivo táctil mínimo de 44 px y foco visible. Ratificar con Cloud la ruta exacta antes de implementarla. Al activar el icono con Enter, Espacio o toque, debe abrir la vista aprobada #81 conservando el color y sin exigir sesión. `Crear mi cuenta · Próximamente` permanece deshabilitado. No afirmar que existen cuenta, saldo o sincronización.

**Prueba:** a 320, 390, 768 y 1440 px, en cuatro temas, abrir/cerrar desde cabecera con teclado y toque; el foco debe entrar a un título o control lógico y volver al disparador al cerrar. No debe haber desborde horizontal.

### 2. Destino del carrito por área

Las tres áreas necesitan un destino estable en `/carrito#h-{area}`, incluso si una está vacía. El ancla y su título deben existir antes de usarla; si el catálogo o la página se montan de forma asíncrona, el desplazamiento y foco deben aplicarse cuando el destino esté disponible. Usar espacio de desplazamiento suficiente bajo la cabecera sticky. No trasladar artículos de un carrito a otro.

**Prueba:** abrir los tres enlaces de #81 por navegación interna y URL directa, con área vacía y con artículos. Tras cargar, el título del área correcta debe estar visible y enfocado, no a 900–1250 px fuera de pantalla. Repetir con recarga y botón Atrás, sin alterar conteos.

### 3. Ir a Cotización y volver

Desde cada carrito, «Pedir cotización» debe abrir `/cotizacion/{area}` del área correcta. Tras navegar, foco al encabezado de la página o primer control contextual; nunca a BODY. Mostrar un retorno visible «Volver al carrito» que preserve el área, las cantidades y la selección local. La navegación y sus pruebas no deben enviar la cotización.

**Prueba:** Enter y toque en las tres áreas, ida y vuelta con enlace y botón Atrás, a 320/390/768/1440 y cuatro temas. Comprobar foco, scroll, color, estado y que no hubo solicitud de envío.

### 4. Ensayo integrado antes de cualquier entrega

En una copia aislada, recorrer cabecera → Mi espacio → carrito de un área → cotización → carrito → Mi espacio. Usar únicamente datos de desarrollo identificados, sin datos personales ni pedido real. Verificar primera visita 0/0/0 y regreso con selecciones de ejemplo por las tres áreas; distinguir visualmente un escenario de prueba de la selección auténtica del usuario. Comprobar `macgen-accent` después de ida/vuelta y recarga. Cubrir 320/390/768/1440, cuatro temas, foco, objetivos táctiles y movimiento reducido. Documentar capturas, resultados, SHA, fallos conocidos y la versión exacta de cada diseño usado.

La prueba de plataforma central de hasta 20 productos distintos y rechazo de un producto 21 debe mantenerse con su contrato previo; no redefinir el reinicio de selección ni tramitar compras en este ensayo.

## Evidencia y límites

Cotejo local adicional (29 nov): `src/router.tsx` implementa `navigate(to)` con `pushState`, evento `tienda-nav` y `window.scrollTo(0, 0)`, sin resolver el hash ni trasladar foco; esto explica el destino fuera de pantalla y el foco en BODY. `src/pages.tsx` filtra `AREAS` por carritos con líneas antes de renderizar `id=\"h-{area}\"`. `QuotePage` sí contiene botones que llaman `submitQuote`; cualquier ensayo automatizado debe impedir esas acciones y verificar que no se emiten solicitudes.

Auditoría fuente: [Recorrido de Mi espacio](https://docs.google.com/document/d/1BbVF0Deimo3ZzcQxA54ijQNl8OqIEiMH/edit). El checkout V3.7 carecía de entrada a Mi espacio; el hash de un área vacía no existía, y con área llena no desplazaba tras montaje asíncrono; al abrir Cotización con Enter el foco terminaba en BODY y faltaba retorno visible. Estas observaciones no constituyen una implementación ni prueba de producción.

D-097 continúa abierto para #51A paginación frente a #51B carga progresiva, retorno desde ficha y origen del conteo. Este contrato no escoge esa alternativa. Cualquier candidata de integración se conserva separada para revisión; sin merge, despliegue, publicación, cambios de API, base, pedidos, pagos o facturación.
