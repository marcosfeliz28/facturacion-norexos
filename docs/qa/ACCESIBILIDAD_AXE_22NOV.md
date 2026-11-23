# Accesibilidad axe 22-nov (Q4)

Estado: **bloqueada.** La corrida no llegó a evaluar axe porque las pantallas responden 503 antes.

## Qué se cambió

- `tests/e2e/accesibilidad.spec.ts` (línea 307): el bucle de anchos pasa a `[390, 1280, 1366]`. Antes solo cubría el ancho de celular y de escritorio; ahora incluye 1366 px, que es el ancho más común en las cajas.
- El cambio no altera la lógica de axe ni los criterios de paso.

## Corrida

- Entorno: API local (127.0.0.1:3001) contra la base de prueba `fitstore` en PostgreSQL 17.11.
- Resultado: **6 pruebas fallan**.
- Causa observada: las llamadas a `dashboard/summary` responden **503 `DB_UNAVAILABLE`** después de unos 2 s. Por eso las pantallas no cargan y axe no se ejecuta sobre contenido real.
- Los fallos no son hallazgos de accesibilidad. No hay violaciones axe registradas porque la página no llegó a renderizar los datos.

## Diagnóstico

- El mismo 503 aparece fuera del navegador (con `curl`-like llamadas de script) en `dashboard/summary`, `cash-sessions/:id/cuadre` y `close`.
- Prisma registra la consulta enviada pero no recibe respuesta; PostgreSQL no registra errores.
- Persiste tras reiniciar la API y en la copia restaurada de la base (ver `RESPALDO_22NOV.md`).
- Relación posible con el hallazgo 9 de QA: `isDatabaseUnavailable` (`apps/api/src/database-errors.ts`) trata `PrismaClientUnknownRequestError` como base no disponible. **No confirmado**; la causa raíz sigue abierta.

## Lo que no se hizo

- No se corrigió el 503. Está fuera de la tarea de accesibilidad y toca lógica de la API.
- No se generó un listado de violaciones axe; no hay datos que listar.

## Para desbloquear

1. Resolver el 503 de `dashboard/summary` (ver `CARGA_LOCAL_22NOV.md`).
2. Volver a correr `tests/e2e/accesibilidad.spec.ts` con los tres anchos.
3. Anotar aquí las violaciones reales, si las hay.
