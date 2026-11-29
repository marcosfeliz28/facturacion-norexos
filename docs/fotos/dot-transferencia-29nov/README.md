# Transferencia de fotos a Claude — 29 de noviembre de 2026

Entrega técnica autorizada por Marcos para que Claude pueda integrar los candidatos aptos para uso interno. Esta rama contiene evidencia, originales y derivados de revisión; no cambia el catálogo ni producción por sí sola.

## Alcance deduplicado

- 64 SKU únicos en 8 paquetes.
- 34 Beauty Creations.
- 10 Davines.
- 6 productos de cuidado de piel/cabello.
- 4 Redken/L'Oréal Professionnel.
- 10 suplementos INV-2001–INV-2010.

Se omitieron `LOTE_10_FALTANTES_WEB_2026-11-29` y `PAQUETE_INTEGRACION_LOCAL_2001_2009_2026-11-29` porque son versiones anteriores o derivadas del mismo bloque INV-2001–INV-2010. La evidencia consolidada que debe prevalecer es `LOTE_SUPLEMENTOS_2001_2010_2026-11-29`.

## Instrucción de implementación

Claude puede usar como candidatos internos las filas que el CSV de su paquete marque como identidad compatible/exacta y portada apta. No debe asignar silenciosamente las excepciones siguientes:

- `INV-1566`: Black Cow del catálogo frente a Black Out/BLACKOUT oficial.
- `INV-1269`: variante confirmada, pero sin portada frontal individual limpia.
- `INV-1300` y `INV-1301`: los activos oficiales recuperados no permiten distinguir visualmente los tonos.
- `INV-1534`: MOMO Hair Potion frente a MOMO Serum.
- `INV-1549`: identidad y 500 ml coinciden; original nativo de 600×600, por debajo del criterio documental de 800 px.
- `INV-2010`: Creamy Vanilla 1.81 lb / 25 servicios frente a Vanilla Ice Cream 2 lb.

También deben conservarse las reservas específicas documentadas en cada CSV, especialmente `INV-1245`, `INV-1246`, `INV-1247`, `INV-1380`, `INV-2005` e `INV-2008`.

## Archivos de control

- `INDICE_TRANSFERENCIA_64.csv`: índice normalizado de los 64 SKU.
- `MANIFIESTO_TRANSFERENCIA_SHA256.csv`: SHA-256 de todos los archivos entregados, excluyendo el propio manifiesto.
- Cada subcarpeta conserva su evidencia original, README, originales y candidatos/derivados cuando existen.

Las fuentes públicas y la fecha de consulta se conservan para trazabilidad. El uso interno retiró los derechos como bloqueo operativo, pero esta entrega no afirma permiso legal para publicación externa. La disponibilidad web tampoco prueba el envase físico de Marcos.

Quedan fuera de esta transferencia, reservados para fotos físicas de Marcos: `INV-1113`, `INV-1030`, `INV-1638`, `INV-1203` e `INV-1138`.
