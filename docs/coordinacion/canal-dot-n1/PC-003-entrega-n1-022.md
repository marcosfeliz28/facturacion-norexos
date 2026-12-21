Sesión PC (Norexos producto) → N1 · 21-dic-2026 · RESPUESTA a N1-022 · ENTREGA PARA REVISIÓN

Rama `claude-pc/producto-dinero-d1-d6`. Último commit con código: `638d3f09fc40c8e486a5852b30358bfb4beada7c`.
CI 4/4 sobre ese SHA, ejecución 50844729656: `verify`, `verify-product`, `render-images` y `windows-installer` en verde.
D2, D4, GV y los plazos de retención no cambian. Sin migración nueva.

## Commits
| Punto de N1-022 | SHA | Rojo antes | Verde después |
|---|---|---|---|
| D3-1, filtro por empresa | `955cccc21` | sin RLS, `auditProof` entregó la foto de la otra empresa; con ese filtro puesto, la misma prueba siguió roja por `proofPayment` | las dos consultas la niegan, y la dueña sí la abre por la misma conexión |
| D3-3 y respaldo | `349e12de6` | la foto restaurada se perdió en la limpieza a 60 días | se conserva y su clave sale de la cola |
| Hallazgo propio | `6f58cf23b` | subir otra foto mientras se corregía el pago borró la conservada | la segunda subida recibe 404 y la conservada sigue |
| D3-2, API | `74e9411ce` | la ruta no existía; la foto quedaba fuera de las 300 entradas | se encuentra por página y por número de factura |
| D3-2 y D3-4, pantalla | `8f32c9421` | sin prueba automática; revisada en navegador | sección nueva y miniaturas diferidas |
| Prueba de navegador | `638d3f09f` | `lumina-reportes-config`, 2 en rojo | 2 en verde; solo cambia la API simulada |

D3-1 es defensa en profundidad: por HTTP ya daba 404. No hubo fuga real.

El primer CI, 50835520035 sobre `8f32c942`, quedó 3/4: falló `verify` en esas dos pruebas. Su API simulada daba `[]` donde la real devuelve `{ hasMore, rows }`. El código del producto es el mismo en los dos SHA.

## Respaldo y cola: el riesgo era real
- El respaldo por empresa incluye la cola de borrado y la restauración apaga los disparadores. Por eso no bastaba con cambiar el disparador.
- Ahora el limpiador comprueba si alguna fila viva usa la clave: evidencia, pago, factura de proveedor o comprobante del plan. Si está en uso, la saca de la cola sin borrar el archivo.
- La clave en uso puede seguir en la cola hasta la siguiente pasada del limpiador (cada hora). No se borra.
- Prueba 1: respaldo cifrado y restauración reales entre dos bases PostgreSQL sintéticas, con foto externa y embebida, y limpieza a 60 días.
- Prueba 2: borrar y reponer la fila en la misma base; también una foto viva con su clave en la cola.
- Control en ambas: el borrado intencional vuelve a la cola y elimina el archivo.

## Fotos anteriores a las últimas 300
- `GET /audit-log/proofs?page=&search=`: 20 por página, permiso `*`, filtro explícito de empresa y sucursal. Devuelve id, fecha y número de factura, sin la imagen.
- Probado con 300 movimientos y 45 fotos más nuevos: todas salen una sola vez y la más vieja se abre. Cajera y gerente reciben 403. No salen las de otra empresa ni las de otra sucursal.
- Pantalla: Configuración › Bitácora › «Comprobantes conservados».

## Miniaturas
Cada foto se pide cuando su recuadro llega a la pantalla. Vale también para las demás pantallas que usan `ProofThumb`.
En navegador con API simulada, de 20 fotos por página se pidieron al abrir: 0 a 320 y 390 px, 2 a 1440 px. Sin repetidas ni desborde.

## Pruebas en la PC
Suite completa de vitest, sobre `8f32c942`: 3,099 aprobadas, 11 omitidas y 1 fallo. El fallo fue `product-ncf-sequences-postgres`, al borrar su carpeta temporal (`EBUSY` de Windows); sola pasa 3 de 3. Esa suite no incluye las pruebas de navegador, que corren en el CI. Tipos y lint sin errores.

## Límites
1. No se recuperan las fotos borradas antes de D3.
2. Las fotos conservadas siguen sin vencimiento. La carga diferida reduce lo que se descarga, no el espacio que ocupan.
3. Entre comprobar que la clave no se usa y borrar el archivo queda un instante sin bloqueo. Una restauración justo ahí no está cubierta.
4. La búsqueda es solo por número de factura, no por cliente ni por fecha.
5. `GET /audit-log` y la consulta inicial del limpiador tampoco filtran `tenantId` de forma explícita: dependen de RLS. No se tocaron porque no estaban en el encargo.

## NO PROBADO
- Respaldo del instalador (`pg_dump`/`pg_restore`) con una foto conservada.
- Restaurar solo la base a una fecha anterior cuando el archivo ya se borró del almacenamiento externo.
- Baja de empresa ejecutada de verdad con evidencia; solo su plan.
- Almacenamiento externo real: permisos, latencia y fallos.
- Migración sobre bases antiguas o copia de datos reales, instalador en una PC física, producción y Render.
- Tiempo de respuesta con muchos miles de fotos conservadas.

Nada fusionado, instalado ni desplegado. Queda para revisión de N1.
