# Lighthouse de /venta/ (22-nov-2026)

Medido desde la PC de Claude PC con Lighthouse 12 y Chrome local en modo headless. Solo lectura: una petición GET por corrida a https://nexora-saas-web.onrender.com/venta/. No se tocó producción ni Render.

## Notas

| Vista | Rendimiento | Accesibilidad | Buenas prácticas | SEO |
|---|---|---|---|---|
| Móvil (perfil de Lighthouse, Moto G) | 100 | 100 | 100 | 100 |
| PC (preset escritorio) | 100 | 100 | 100 | 100 |

Nota de método: el ancho exacto de 390 px y 1366 px no se fijó; se usaron los perfiles estándar de Lighthouse. Repetir con viewport exacto si la dueña lo pide.

## Auditorías por debajo de 0,9 (todas las que aparecen)

Solo hay cuatro. No hay diez problemas principales porque las notas ya están en 100.

1. **label-content-name-mismatch** (0, ambas vistas): hay elementos cuyo texto visible no coincide con su nombre accesible. Revisar qué enlaces o botones de /venta/ tienen texto distinto en el nombre accesible (p. ej. un icono con etiqueta diferente).
2. **network-dependency-tree-insight** (0, ambas vistas): el árbol de dependencias de red tiene cadenas largas de carga. Informativa, no afecta la nota.
3. **render-blocking-insight** (0,5, ambas vistas): hay recursos que bloquean el primer render. Revisar hojas de estilo y scripts en el `<head>`.
4. **max-potential-fid** (0,84, solo PC, 150 ms): retraso potencial de la primera interacción. Dentro de un rango aceptable.

Recomendación: la auditoría 1 es la única que conviene corregir antes de la campaña; las demás son de optimización.
