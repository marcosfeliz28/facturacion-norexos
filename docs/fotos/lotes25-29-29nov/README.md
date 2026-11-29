# Lotes 25 a 29 (29-nov-2026): 240 fotos de la tienda online pasadas a la caja

Orden de Marcos (29-nov): «hazlo». Son productos que tenían foto en la tienda online (`apps/tienda/scripts/foto-overrides*.csv` de la rama `claude/tienda-final-integrada`, 15db9771, sesión de la tienda online) y no en la caja. Se copiaron a `apps/web/public/products/fotos/INV-<código>.webp` en 800×800 con fondo blanco. No se tocaron `apps/tienda` ni las ramas de esa sesión.

| Lote | Categoría                                      | Productos | Hoja               |
| ---- | ---------------------------------------------- | --------- | ------------------ |
| 25   | Maquillaje (A–L)                               | 60        | `hoja_lote25.webp` |
| 26   | Maquillaje                                     | 60        | `hoja_lote26.webp` |
| 27   | Maquillaje                                     | 59        | `hoja_lote27.webp` |
| 28   | Tenis (las tallas de un modelo comparten foto) | 52        | `hoja_lote28.webp` |
| 29   | Suplementos 2001–2009                          | 9         | `hoja_lote29.webp` |

Total: 240. Origen, CSV de origen, coincidencia («exacta» en maquillaje y tenis) y sha256 de cada foto: `lista.csv`.

Revisión de Norexos 1: las 5 hojas, mirando cada foto contra su nombre. Algunas tienen fondo gris o de color de la marca, pero siguen siendo foto del producto.

**Estado:** aprobadas por Marcos el 29-nov («aprobado»). Publicadas en la web `f23c6412` (14:52 UTC) y asignadas las 240, verificadas por 3 caminos y por un verificador independiente.
