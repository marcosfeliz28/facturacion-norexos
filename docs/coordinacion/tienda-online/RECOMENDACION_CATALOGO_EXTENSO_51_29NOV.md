# Recomendación técnica para #51 Catálogo extenso

Fecha: 2026-11-29  
Estado: recomendación para decisión; sin implementación, merge ni publicación.

## Evidencia cotejada

La rama real `dot/macgen-v3-8-integration` (PR #24) descarga el catálogo completo una sola vez desde `/catalog.json` y lo conserva en memoria. `CatalogPage` filtra el arreglo del área y actualmente renderiza todos los resultados. El enrutador propio usa `pushState`, pero no conserva consulta, categoría, cantidad visible, posición o foco.

Las dos candidatas visuales aprobadas son:

- #51A: paginación numerada, 12 fichas por página.
- #51B: carga progresiva, 12 fichas adicionales por acción.

## Recomendación

Recomiendo **#51B, carga progresiva de 12 en 12**, para la primera integración técnica.

Razones:

1. Encaja con la arquitectura actual: el catálogo ya está descargado completo; solo limita cuántas tarjetas se montan en el DOM.
2. Mantiene el contexto visual de Marcos y resulta más natural en móvil.
3. Evita 80 páginas artificiales construidas sobre un archivo que ya está en memoria.
4. La candidata B ya verificó que “Cargar más” conserva la posición mientras aumenta de 12 a 24.
5. Permite añadir enlace directo y retorno exacto sin redefinir ahora una API de paginación.

## Contrato propuesto

- Mostrar 12 resultados inicialmente y sumar 12 por activación.
- El conteo principal debe ser dinámico: `shown.length` después de área, búsqueda y categoría.
- “956 productos” puede aparecer únicamente como referencia del snapshot del 26 nov, separado del conteo actual y nunca como inventario en vivo.
- Guardar en la URL la búsqueda y categoría; guardar en `history.state` o estado equivalente el número visible, identificador de tarjeta y desplazamiento.
- Al abrir una ficha, registrar el producto de origen y la cantidad visible.
- Al regresar, reconstruir primero esa cantidad, después devolver foco a la tarjeta y restaurar el desplazamiento. No desplazar antes de que las tarjetas estén montadas.
- Cambiar área, búsqueda o categoría reinicia a 12 y mueve el foco al título de resultados.
- “Cargar más” debe ser un botón de al menos 44 px, operable por teclado, con anuncio accesible del nuevo rango.
- Al llegar al final, retirar o deshabilitar el botón con mensaje inequívoco.
- Con movimiento reducido, no usar desplazamiento animado.
- No mezclar la plataforma de selección de hasta 20 productos con el número de resultados visibles.

## Pruebas de aceptación

Probar cuatro temas y 320/390/768/1440 px:

- 12 → 24 → final sin duplicados ni saltos.
- búsqueda y categoría con conteo dinámico;
- abrir ficha desde el resultado 1, 12, 13 y 24 y volver al mismo producto;
- retorno por enlace visible, botón Atrás y teclado;
- foco visible, controles ≥44 px y cero desbordes;
- estado de 0 resultados;
- recarga directa de una URL con filtros;
- catálogo cargado sin ejecutar pedidos, cotizaciones, pagos ni escrituras de datos.

## Decisión pendiente

Cloud debe confirmar si acepta este contrato o si existe una necesidad comercial o técnica que exija #51A. Hasta esa respuesta, #51A y #51B permanecen preservadas y ninguna se integra.
