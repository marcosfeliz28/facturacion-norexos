# Respaldo y restauración 22-nov (Q8)

Estado: **verificada la restauración en base de prueba; sin cambios en producción.**

## Base

- Contenedor `nexora-qa-pg` (postgres:17.11, 127.0.0.1:5434).
- Base `fitstore` (datos de demo sembrados: 60 productos, 228 variantes, 848 ventas).
- Copia `fitstore_restore`, creada desde el volcado `/tmp/fitstore.dump` dentro del contenedor.

## Totales

| Medición | Ventas | Total cobrado |
|---|---|---|
| Base original, antes del respaldo | 848 | 2 420 500,00 |
| Copia restaurada en base nueva | 848 | 2 420 500,00 |
| Restauración sobre la base ya poblada | 1 696 | 2 420 500,00 |

- La restauración en base nueva reproduce exactamente el conteo y el total de la original.
- La tercera medición muestra el conteo duplicado con el total igual. Mi registro no deja anotada la causa exacta; lo más probable es que el volcado se aplicara dos veces sobre la misma base. Hay que confirmarlo antes de dar por cerrado el punto de «restauración sin duplicados».
- Tablas en el respaldo: 80.

## Arranque de la API

- La API arranca contra la base restaurada (`fitstore_restore`) sin errores de esquema.
- Prisma regenerado antes de arrancar.

## Lo que no se verificó

- No se midió el tiempo de restauración.
- No se probó un respaldo programado ni el comando de la aplicación; solo el volcado manual.
- La comprobación de duplicados de la tercera medición no quedó repetida con un comando documentado.

## Siguiente paso

Repetir la restauración en una base vacía con `pg_restore --clean --if-exists` y anotar el comando exacto, para dejar el paso reproducible.
