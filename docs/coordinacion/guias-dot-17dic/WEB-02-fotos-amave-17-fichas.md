# WEB-02 · Fotos AMAVÉ en la tienda: 17 fichas (`claude/amave-17-fotos` f82648ab1)

Rama de trabajo: solo verificación (`dot/amave-verificacion`, sin cambios de código salvo fallo). Lee `00-LEEME-REGLAS-Y-ORDEN.md`.

## Qué es

5 fotos nuevas que cubren 17 fichas de AMAVÉ en la tienda; los bytes ya se cotejaron con `Mapa-17.csv`. Las fotos del PR #49 ya están publicadas (tienda en vivo `342d4e6`); esta rama agrega lo que falta.

## Pasos

1. Localiza `Mapa-17.csv` (búscalo en el árbol de la rama) y, para **cada una de las 17 fichas**, comprueba: el `variantId`/producto del mapa existe en el catálogo público; la foto asignada es la del producto correcto (compara nombre, tono y presentación; **no confíes solo en el nombre del archivo**); el hash del archivo coincide con el del mapa.
2. Verifica cada imagen: formato WebP/JPEG, peso razonable (reporta las > 300 KB), dimensiones, y que cargue desde la tienda construida (no 404, ruta correcta con mayúsculas/minúsculas: el servidor es Linux). `alt` en español descriptivo.
3. En la tienda construida y a 320/768/1280 px: cada ficha muestra su foto, sin saltos de diseño (CLS 0: la imagen reserva su espacio con ancho/alto) y sin imagen rota.
4. Confirma que **ningún precio, nombre ni stock cambió** respecto a `nexora-cloud` (compara el JSON del catálogo antes y después: solo deben cambiar campos de imagen).
5. Reporta fichas sin foto o con foto dudosa; **no sustituyas imágenes por tu cuenta**.

## No hacer

No toques precios ni inventario. No muevas esta rama.

## Hecho cuando

Tabla de 17 filas: ficha · producto · foto · hash ✔/✘ · observación. Más el resultado del diff del catálogo (solo imágenes).
