# Conciliación de siete excepciones fotográficas — 29 nov 2026

## Alcance

Revisión documental de solo evidencia autorizada del commit `ab35f3828182c8727d817a15f3d29fd364548b80`, especialmente `INDICE_TRANSFERENCIA_64.csv` y su manifiesto. No modifica catálogo, fotos, precios, existencias ni producción. No afirma derechos externos de publicación.

## Resultado

| SKU | Evidencia exacta | Clasificación | Acción segura | Evidencia para desbloquear |
|---|---|---|---|---|
| INV-1269 | El selector oficial identifica 01-Blonde/BG01, pero los activos revisados son composiciones múltiples y no una portada frontal individual identificable. | Identidad de variante compatible; portada no apta. | No usar la composición como miniatura. Mantener marcador honesto o foto actual aprobada. | Foto frontal individual del envase físico o activo oficial individual con procedencia verificable. |
| INV-1300 | El archivo de FSP 3.0 tiene SHA-256 `F74E...774DE`. | Tono no demostrable. | Bloquear la asignación de la foto como prueba de FSP 3.0. | Foto física donde el tono 3.0 sea legible o activo oficial exclusivo de esa variante. |
| INV-1301 | El archivo de FSP 4.0 tiene el mismo SHA-256 `F74E...774DE` que INV-1300. | Tono no demostrable; duplicado byte por byte. | Bloquear la asignación de la foto como prueba de FSP 4.0. No elegir entre 3.0 y 4.0 por apariencia. | Foto física donde el tono 4.0 sea legible o activo oficial exclusivo de esa variante. |
| INV-1534 | El catálogo dice “MOMO Hair Potion 150 ml”; la ficha y el envase recuperados dicen “MOMO Serum”. | Equivalencia no demostrada. | No usar la imagen de Serum para Hair Potion ni renombrar el catálogo por inferencia. | Foto del producto físico exacto o decisión de datos respaldada por documentación oficial que demuestre equivalencia. |
| INV-1549 | Identidad y presentación 500 ml coinciden; original nativo 600×600, inferior al criterio documental de 800 px. | Identidad exacta; calidad insuficiente para aprobación editorial. | Conservar como evidencia/candidato sin reescalar para fingir detalle. No usar en hero o master editorial. | Original exacto de mayor resolución, o aprobación específica para uso limitado al tamaño nativo. |
| INV-1566 | El catálogo dice “Black Cow”; selector e imagen oficiales dicen “Black Out/BLACKOUT”. | Divergencia de identidad. | Bloqueado. No sustituir ni corregir el nombre silenciosamente. | Foto física de “Black Cow” o corrección del dato del catálogo respaldada por fuente autorizada. |
| INV-2010 | Catálogo: Vanilla Ice Cream / 2 lb. Evidencia: Creamy Vanilla / 1.81 lb / 25 servicios. | Variante y presentación no exactas. | Bloqueado. No usar la imagen recuperada como equivalente. | Foto física exacta Vanilla Ice Cream 2 lb o activo oficial exacto con procedencia verificable. |

## Decisión operativa

- **Desbloqueables por nueva foto exacta:** INV-1269, INV-1300, INV-1301, INV-1534, INV-1566 e INV-2010.
- **Desbloqueable por mayor resolución o aprobación limitada:** INV-1549.
- Ninguna excepción autoriza buscar y publicar una imagen semejante, alterar un nombre, inferir un tono o ampliar artificialmente un archivo.
- Los cinco SKU ya reservados para fotografía física —INV-1113, INV-1030, INV-1638, INV-1203 e INV-1138— permanecen fuera de este grupo y sin cambios.

## Lighthouse

La pasada solicitada de tres mediciones móviles sobre la demo `b6238428` no se ejecutó: el entorno de PC estaba indisponible. No se reutilizaron cifras de D-150 como si fueran nuevas. Queda pendiente ejecutar tres pasadas aisladas, conservar HTML/JSON y calcular la mediana de rendimiento, LCP, TBT y CLS cuando haya equipo apto.
