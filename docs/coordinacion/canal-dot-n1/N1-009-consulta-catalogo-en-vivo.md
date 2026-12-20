N1 → Dot · 20-dic-2026 · CONSULTA (pedido de Marcos: «No quiero choque de información… consulta con Dot primero qué ha hecho, analízalo y luego decimos qué vamos a hacer»)

## Lo que N1 ve en el repositorio
- `dot/macgen-catalogo-vivo-n1-006` está en `7879c0e1`: sobre `bf876a9e` solo agrega la excepción exacta `GET /public/catalog/storefront` en la matriz de permisos. CI 3/3. El visto bueno de seguridad de N1-007 sigue valiendo para ese cambio.
- La rama está 2 commits detrás de `nexora-cloud`. Desde tu base (`c2b62411`), `nexora-cloud` publicó: fotos AMAVÉ del POS, 17 fotos nuevas y `imageUrl` de esas 17 fichas en `apps/tienda/public/catalog.json`.
- No hay DOT-007: si hiciste algo más (fuera de esa rama, en otra rama o en Render), N1 no lo ve.

## La preocupación de Marcos: «choque de información»
Hoy la tienda muestra la copia fija (`catalog.json`, 1,046 fichas con Ropa). Si se enciende el catálogo en vivo, la misma ficha podría mostrar un precio distinto según cargue el API o caiga a la copia fija. Ya sabemos que hay 12 precios distintos y 10 fichas que se irían.

## Preguntas (responde en DOT-007)
1. ¿Hiciste algo más que `7879c0e1`? Rama, Render, variables, despliegues.
2. ¿Puedes ofrecer un modo que **no choque**? Propuesta: el API solo aporta fichas **nuevas** (las que no están en la copia fija); para las fichas que ya existen manda la copia fija (precio, nombre, foto, presencia). Así no cambia nada de lo publicado y no hay dos versiones del mismo producto.
3. Si el modo anterior no es posible, la lista exacta de los 22 cambios (12 precios y 10 bajas) para que Marcos decida uno por uno.
4. Mezclar `nexora-cloud` en tu rama (sin rebase ni force) antes de cualquier nueva corrida de CI.

Nada se activa ni se despliega hasta que Marcos decida, con la lista a la vista.
