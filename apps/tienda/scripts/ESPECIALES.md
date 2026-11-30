# Especiales: cómo se cargan

Un especial es una foto con una lista de productos. **No lleva precios ni descuentos**: la tienda lee el
precio y la disponibilidad de cada producto del catálogo, por slug, en el momento de mostrar.

## Qué entrega Marcos (por cada especial)
1. La **foto** (jpg, png o webp, hasta 15 MB). El nombre del archivo es el id del especial, en minúsculas y con
   guiones: `dia-de-las-madres.jpg`.
2. Los **productos** que salen en esa foto (nombre o SKU; Norexos 1 los traduce a slug del catálogo) y, si quiere,
   una nota corta y el último día del especial.

## Qué prepara Norexos 1
En `apps/tienda/incoming/` (no se sube a git) deja, por especial, la foto y un archivo con el mismo nombre y `.json`:

```
incoming/dia-de-las-madres.jpg
incoming/dia-de-las-madres.json
```
```json
{ "titulo": "Especial Día de las Madres", "productos": ["labial-mate-abc123", "base-liquida-def456"], "nota": "Hasta agotar existencias", "hasta": "2026-05-31" }
```
`nota` y `hasta` (AAAA-MM-DD, inclusive, hora de Santo Domingo) son opcionales. Cualquier otro campo (por ejemplo `precio`) se rechaza.

## Correr
```
node scripts/build-especiales.mjs --dry-run     # solo valida
node scripts/build-especiales.mjs               # convierte y escribe public/especiales/
node scripts/build-especiales.mjs --quitar dia-de-las-madres   # retira uno
```
Opciones: `--incoming DIR`, `--out DIR`, `--catalog FILE`.

Requiere **ImageMagick** (`magick`, o `convert` fuera de Windows) para pasar a webp, ancho máximo 1200 px y sin metadatos
(GPS del teléfono). No se añadió ninguna dependencia npm.

## Qué valida (si algo falla, sale con error y NO escribe nada)
- Todos los slugs existen en `public/catalog.json` (no se toca ese archivo).
- Cada foto tiene su `.json` con al menos un producto (máx. 12), título (máx. 80) y nota (máx. 200).
- La foto original es una imagen real y pesa 15 MB o menos; el webp final pesa 400 KB o menos.
- `hasta` es una fecha real y no está vencida.
- No hay campos de precio ni descuento.

Después de una corrida buena, **vacía `incoming/`**: cada corrida reprocesa lo que quede ahí (un especial ya vencido en esa carpeta haría fallar la siguiente, y `--quitar` falla si su foto sigue ahí).

Después de correrlo: revisar `git diff`, probar `/especiales` y commit de `public/especiales/`.
Un especial vencido no se muestra, pero sigue en el JSON hasta que se quite con `--quitar` (el script avisa).
