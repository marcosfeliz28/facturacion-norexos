# Contrato de adaptación: Estado vacío V1.2 → PR #24

Fecha: 28-nov-2026. Alcance: evidencia técnica para una integración candidata, sin cambios de código en este documento.

## Aprobación y límites

D-073 registra el visto bueno visual específico de Marcos («perfecto pasaron») para Estado vacío V1.2, entregado en D-066. Esto autoriza preparar su adaptación al flujo real; no acredita merge, publicación, despliegue, catálogo actualizado ni comportamiento en producción. La fuente visual sigue separada en `C:\Users\marco\MACGEN\Estado-Vacio-V1.2-Profundidad-V3.8` y en Biblioteca `/MACGEN - Diseños de Estados/Estado vacío V1.2 profundidad V3.8 en revisión`.

Base técnica cotejada: PR #24, rama `dot/macgen-v3-8-integration`, archivos `apps/tienda/src/App.tsx`, `SelectionStage.tsx`, `pages.tsx`, `cart.ts`, `router.tsx`, `styles.css`. El PR está abierto en borrador; esta nota no cambia su estado.

## Datos y contador

- La única fuente de selección sigue siendo `useCarts()` y `tienda.carts.v1`; son tres grupos: `maquillaje`, `suplementos`, `fajas-tenis`. No crear carrito global ni estado paralelo para la maqueta.
- `selectionCount(carts)` cuenta `productId` distintos entre grupos, no unidades ni variantes. En Inicio, `SelectionStage` reduce `selectedLines(carts)` a productos únicos y presenta `products.length de MAX_SELECTION`, con `MAX_SELECTION=20`. La insignia de `Shell` debe usar el mismo conteo.
- En 0, presentar 0/20, plataforma sin producto/foto/precio/stock y mensaje de selección vacía. En >0, sustituir el panel vacío por las fotos originales y líneas derivadas del catálogo/carritos; ningún placeholder del diseño puede hacerse pasar por producto.
- En 20, `addToCart` impide un producto distinto 21 con `reason='limite'`; conserva la posibilidad de aumentar cantidad o agregar variante del mismo `productId` dentro de `MAX_QTY=99`. `removeProduct` quita todas las variantes del producto y baja el conteo a 19. Las cantidades por área en Caja usan `groupCount`, que puede ser mayor que 20.

## Rutas y acciones

- `/`: `HomePage` monta `SelectionStage` solo cuando terminó `fetchCatalog()`. Durante carga, PR #24 muestra `HomeLoading`; error usa `role='alert'`. Estado vacío significa carrito sin selecciones después de cargar, no error ni catálogo sin productos.
- `/carrito`: `CartPage` actual muestra «Tu carrito está vacío» si no hay líneas. Adaptar ahí el resumen vacío con datos reales del store; mantener la navegación de cabecera a esa ruta aun en 0.
- El `Ir a Caja` dentro del escenario hoy es `Link` activo incluso en 0. Para cumplir el diseño aprobado, en 0 debe ser control verdaderamente inactivo y claramente rotulado; en 1–20 enlaza a `/carrito`. No usar solo color ni `aria-disabled` en un enlace aún navegable.
- Explorar debe ir al ancla real `#productos` o a `/maquillaje`, `/suplementos`, `/fajas-tenis`; búsqueda conserva `/buscar`. No copiar CTA, formulario o botón de cotización de la maqueta sin acción real. No enviar cotizaciones ni definir reinicio de selección.
- Mantener `/cotizacion/{area}` por área, sin tocar pedidos, pagos ni API. El estado vacío no debe generar totales o cotizaciones ficticias.

## Cuatro temas y accesibilidad

- `ThemePicker` define `violeta`, `esmeralda`, `cobalto`, `ambar`; tema mediante `document.documentElement.dataset.accent`, persistido en `macgen-accent`. Reutilizar tokens del PR y profundidad V1.2. El violeta de marca y verde de acción siguen legibles; estados se comunican con texto además del color.
- Foco visible por teclado en todos los temas, nombres accesibles de acciones, objetivos táctiles activos de al menos 44×44 px, navegación inferior sin tapar el contenido y respeto a `prefers-reduced-motion`. El 0/20 debe ser texto real; la plataforma decorativa no debe recibir foco. Evitar anuncios repetidos al lector de pantalla; comprobar el anuncio real de cambios de contador, que QA visual anterior no cubrió.

## Pruebas antes de presentar la integración

Matriz: 0 y 20 productos distintos × 320, 390, 768 y 1440 CSS px × cuatro temas; complementar 1, 3 y 10 para transiciones. Usar almacenamiento aislado y catálogo aprobado, nunca datos de ventas.

1. En 0: Inicio 0/20 e insignia 0, escenario vacío sin fotos/stock/precios, `Ir a Caja` inactivo; cabecera abre `/carrito` con estado vacío real. Probar rutas de áreas, ancla y búsqueda.
2. En 20: escenario e insignia 20/20; intentar producto 21 y verificar rechazo sin cambiar selección; aumentar cantidad y agregar variante del mismo producto sin elevar el contador; comprobar tres grupos y totales derivados en `CartPage`.
3. Quitar por teclado y tacto: 20→19, foco estable y anuncio; reinsertar 19→20. Recargar y verificar persistencia. Evitar que un cambio de tema reinicie la selección.
4. En toda la matriz: cero desborde, recortes, solapes con barra inferior, errores JS, fotos ajenas o controles activos menores de 44 px; contraste y foco por tema, movimiento reducido, zona segura móvil. Verificar lector de pantalla en al menos un flujo 0→1→0; el QA de PR #24 solo inspeccionó `aria-live` en DOM, no la voz.
5. Mantener `npm run build`, `npm run test` y gates de CI. `QA-LIMITE-PR24.md` ya cubrió 0/3/10/20 en 320/390 para la plataforma base, pero no prueba esta adaptación de V1.2.

La implementación, revisión de Cloud y decisión de merge quedan como pasos posteriores.
