# Inventario de fotos reales para la tienda online (26-nov-2026)

Hecho solo con GET al sistema y lectura del repositorio. Marcos confirmó que tiene los derechos de las fotos.

## Fuentes halladas

| Fuente | Conteo |
|---|---|
| Sistema real (`/products`, GET): productos activos | 987 (956 publicados en catalog.json) |
| ...con `imageUrl` | 518 (338 archivos distintos; los 518 se bajaron de `/products/fotos/...`, público, 0 fallos). No hay campo `images`/adjuntos: solo `imageUrl` |
| ...con foto en sistema pero sin foto en catálogo | 2 (Alikka polvo INV-1401/1402, quitadas a propósito por `foto-quitar.csv`) |
| Productos del sistema no publicados con foto | 2 (Isopure INV-1943, Maybelline 1652) |
| Repo, 771 ramas remotas, carpetas de fotos | 812 imágenes únicas (por contenido) de 58 904 apariciones |
| ...ya en tienda o sistema (por hash perceptual) | 651 |
| ...sin igual en tienda/sistema | 161: casi todo contactos, originales o capturas de pantalla de diseño; ninguna de maquillaje |
| CSV/MD de asignación foto→producto | 74 CSV (docs/fotos/**, lote-1..5, asignacion*.csv, candidatas_*, lote22) |
| `apps/tienda` hoy | 302 archivos en `public/products/fotos` |

Conclusión: casi todo lo que ya tenemos ya está en la tienda. Lo único aprovechable salió de dos lugares: (1) fotos de tenis por modelo/color que se publicaron solo en algunas tallas, y (2) el lote 22 de suplementos (9 fotos en Git sin asignar). **Maquillaje: no existe ninguna foto sin usar; hay que fotografiar.**

## Cruce (399 sin foto)

| Resultado | Cantidad |
|---|---|
| Exactas, calidad aceptable (`foto-overrides-real.csv`) | 42 (39 tenis, 3 suplementos) |
| ...tenis: misma foto del mismo modelo y color en otra talla (el sistema los tiene como productos separados por talla); se reutiliza el archivo que ya está en `/products/fotos/tenis/` | 39 |
| ...suplementos: INV-1997, INV-1998, INV-1992 → archivos nuevos `real-INV-xxxx.webp` (800x800, 37-64 KB) | 3 |
| Dudosas / baja calidad (`real_dudosas.csv`) | 23 |
| ...línea (otro tono): INV-1659, 1305, 1401, 1402 | 4 |
| ...dudosa por peso/sabor distinto: INV-1991, 1993, 1994, 1995, 1996, 1999 | 6 |
| ...exacta pero descartada por resolución (<500 px lado corto; foto horizontal de 413-464 px, ya publicada en otras tallas): NB 530 azul y negro, Nike P6000 azul y gris-plateado, Ocloud negro-blanco | 13 |
| Sin ninguna candidata | 334 (357 sin foto menos los 23 listados como dudosos o descartados, excepto 4 dudosos que cuentan aparte) |

Calidad: lado corto ≥500 px, varianza del Laplaciano ≥40 (las 42 pasan con >190), sin texto de otro vendedor (revisadas las 9 de suplementos a ojo). Las 3 nuevas ya son 800x800 sobre blanco, ≤200 KB. Las genéricas por línea ya publicadas (misma foto para varios tonos): Amave liquid foundation (7), Huda FauxFilter (7), L'Oréal Fresh Wear (6), Maybelline Skin Tint (6), Amave compact (4), Melu lip oil (3), entre otras; conviene reemplazarlas por foto por tono.

## Productos sin foto tras el cruce

| Área | Antes | Ahora |
|---|---|---|
| Maquillaje | 284 | 284 |
| Fajas y tenis | 101 | 62 |
| Suplementos | 14 | 11 |
| **Total** | **399** | **357** |

## Marcas con más huecos (fotos nuevas con el celular)

- Maquillaje: Maybelline 36, L'Oréal Paris 18, NYX 17, Beauty Creations 15, AMUSE 10, Davines 10, Alikka 9, Macrilan 9, Nabi 8, Moroccanoil 6, Pincel 5, Sarias 5, Atenea 4.
- Tenis: New Balance 23, Ocloud 21 (varios colores sin ninguna foto), Nike Free 5, Jordan 4, Nike P6000 3. Fajas: Corset Génesis 3, Chaleco con brasier 2.
- Suplementos: Carnivor Shred, Gold Standard y ISO100 (6 dudosas por peso/sabor), más INV-1030, 1138, 1638, 1113, 1203 (foto del envase real).

## Cómo fotografiar (5 líneas)

1. Fondo blanco liso (cartulina o papel) y el producto al centro, sin cortar bordes.
2. Luz de ventana de lado, sin sol directo y sin flash; nada de sombras duras.
3. Foto cuadrada 1:1, producto ocupando ~80 % del cuadro, celular a la altura del producto.
4. Etiqueta de frente, legible y limpia; maquillaje: una foto por tono (con el tono visible).
5. Nombre del archivo = SKU (ej. `1306.jpg`), sin filtros ni edición.

## Para N1 / Marcos

- `build-catalog-snapshot.mjs` solo lee `foto-overrides.csv` y `foto-overrides-web.csv`: hace falta una línea para leer también `foto-overrides-real.csv` (no lo cambié).
- Las 6 dudosas de suplementos viven en la rama `claude/zealous-pascal-92z3jo`; Marcos decide si se usan con la diferencia de peso/sabor.
- No hubo fotos que vivan solo en la PC de la tienda y no se puedan bajar: las 518 del sistema se descargaron por URL pública.
