# Carga local 22-nov (Q7): 50 cajas durante 5 minutos

Estado: **ejecutada; resultado negativo.** La prueba no llegó a validar el cuadre al centavo, porque el cierre de caja también respondió 503.

## Entorno

- API local (`http://127.0.0.1:3001/api`), base de prueba `fitstore` en PostgreSQL 17.11 (contenedor `nexora-qa-pg`, 127.0.0.1:5434). Nada de producción, Render ni datos reales.
- Script: `scripts/qa-carga-cajas.mjs` (se niega a correr fuera de 127.0.0.1/localhost o si la base no es `fitstore`).
- Argumentos: 50 cajas, 300 s.
- Rama: `claude-pc/qa-regresion`, base `origin/producto-nexora` 81f4111c.

## Resultado

| Medida | Valor |
|---|---|
| Cajas creadas y abiertas | 50 de 50 |
| Duración real de la carga | 5,03 min |
| Ventas aceptadas (201/200) | 3 537 |
| Ventas rechazadas | 3 370 |
| Ventas por minuto (aceptadas) | 703,2 |
| Latencia p50 / p95 / p99 | 2 016 ms / 3 355 ms / 3 775 ms (7 311 peticiones de venta) |
| Cierres que cuadran al centavo | 0 de 50 |
| Cierres que no cuadran o fallan | 50 de 50 |

## Errores

- Todas las ventas rechazadas que aparecen en la muestra responden **503** con el mensaje «El servidor está ocupado y no pudo comprobar tu sesión».
- Los 50 cierres (`POST /cash-sessions/:id/close`) fallaron. La respuesta no trae campo de diferencia (claves: `statusCode`, `message`, `code`), así que el cuadre no pudo medirse.
- El mismo 503 `DB_UNAVAILABLE` ya se reproducía fuera de la carga en `dashboard/summary` y en `cash-sessions/:id/cuadre`, después de unos 2 s. Ver el bloqueo en el informe de Q4.

## Lectura

1. Bajo carga de 50 cajas, la API deja de responder útilmente después de pocos segundos: más de la mitad de las ventas (48 %) se rechazan con 503. Es un límite real del entorno local, no un fallo de una caja concreta.
2. La causa probable es el pool de Prisma (`connectionLimit` 10, `poolTimeout` 20 s según `apps/api/src/database-pool.ts`) junto con el mapeo de `isDatabaseUnavailable`, que trata `PrismaClientUnknownRequestError` como «base no disponible» (hallazgo 9). **No está confirmada**: no se encontró la causa raíz en los registros de PostgreSQL ni en el log de Prisma.
3. El cuadre al centavo **no se pudo verificar**. Para cerrarlo falta resolver el 503 de cierre/cuadre.

## Qué no se hizo

- No se comparó el monto cobrado contra el esperado por caja (depende del cierre).
- No se midió con más de 50 cajas ni con una segunda pasada.
- No se cambió código de la API para evitar el 503; eso queda para decidir con la dueña.

## Siguiente paso propuesto

Investigar el 503 de `cash-sessions/:id/cuadre` y `close` con el pool de Prisma (subir `connectionLimit` o revisar tiempos de espera), y volver a correr la carga con la misma línea de comandos para comparar.
