# Compatibilidad de Catálogo #51B y Mi espacio

Candidata privada basada en las dos ramas de Claude: #51B `8e8ea49eb` y Mi espacio `3e3ecb231`, sobre la base común `7a5ebad31`. Se conservaron los comportamientos de ambas al resolver los conflictos de `pages.tsx` y `styles.css`.

La combinación inicial falló en Chrome a 390 px al cerrar Mi espacio desde un catálogo filtrado con 24 tarjetas. El catálogo intentaba restaurar un origen previo en la misma navegación en que debía recuperar el foco el botón «Mi espacio».

El catálogo restaura tarjeta y desplazamiento solo cuando el enrutador le cede el foco. Se consume el origen guardado y se conserva la cantidad visible. El cierre explícito de Mi espacio y las anclas válidas tienen prioridad. El menú móvil devuelve el foco a «Menú» al pulsar Escape. El ajuste pendiente de un ancla se cancela si el usuario ya cambió de ruta.

## Verificación local

- 132 pruebas de tienda, compilación de producción y ESLint de los archivos afectados.
- 32/32 escenarios en Chrome con `apps/tienda/scripts/qa-compatibilidad-51b.mjs` (cuatro temas × 320/390/768/1440 × teclado/tacto). Verifica retorno a las tarjetas 1/12/13/24, posición, filtros, un único resultado y cero resultados. También comprueba el cierre de Mi espacio con selección y tema conservados, Escape en menú móvil desde un enlace y desde un color, y retorno de Cotización al área del Carrito.
- QA arranca con `VITE_CATALOG_URL=/catalog.json` y Vite local en el puerto 4191. El script acepta `QA_URL` y `QA_FAST=1` para una repetición rápida a 390 px.

La revisión usa el catálogo del checkout y selecciones ficticias. La prueba bloquea solicitudes de API, pedidos y WhatsApp y no activa el envío de cotización. La candidata queda en el equipo, sin CI remoto ni despliegue.
