# Auditoría completa de Nexora POS web · 18 de diciembre de 2026

Rama: `claude/auditoria-pos-web` (sale de `nexora-cloud` en 6bc3ab1). Nada de esto está unido a `nexora-cloud` ni publicado: producción quedó intacta.

## En una línea

La app está sana en lo grande (permisos cerrados por defecto, totales cuadran), pero encontré dos fallos de dinero reales que ya quedan arreglados en la rama, varios ajustes de seguridad y rendimiento, y tres puntos que necesitan una decisión del dueño.

## Qué se hizo

1. **Recorrido en vivo (solo lectura)** de https://nexora-pos-web.onrender.com: Resumen y menú con sesión abierta, luego como visitante sin sesión. No se creó, editó, aprobó ni anuló nada.
2. **Revisión del código** de `apps/api`, `apps/web` y `packages/shared`.
3. **1678 pruebas nuevas** en 8 archivos, todas corriendo contra copias locales (Postgres embebido), nunca contra producción.
4. **Arreglos seguros y reversibles** en la rama, cada uno con su prueba.

## Resultado de las pruebas

| Corrida | Archivos | Pruebas | Fallan |
|---|---|---|---|
| Antes de tocar nada | — | 1889 pasan, 10 omitidas | 2 (entorno, portabilidad) |
| Después, suite completa | 203 + 1 omitido | **3569 pasan**, 10 omitidas | **0** |

Archivos nuevos y cuántas pruebas aporta cada uno:

| Archivo | Pruebas |
|---|---|
| `tests/auditoria-api-puras.test.ts` | 365 |
| `tests/auditoria-dinero-shared.test.ts` | 361 |
| `tests/auditoria-web.test.ts` | 334 |
| `tests/auditoria-permisos.test.ts` | 242 |
| `tests/auditoria-seguridad.test.ts` | 124 |
| `tests/auditoria-dinero-postgres.test.ts` | 107 |
| `tests/auditoria-reportes-postgres.test.ts` | 82 |
| `tests/auditoria-rendimiento.test.ts` | 63 |
| **Total** | **1678** |

Los hallazgos que siguen abiertos están escritos como `it.fails` con un comentario «HALLAZGO»: pasan hoy porque documentan el fallo, y empezarán a fallar el día que alguien lo corrija, para que se cambie la prueba.

`tsc --noEmit` limpio en web y API. `vite build` de la web correcto.

## Arreglado en la rama

### Dinero (commit d2c5826)

- **A1 · Anular una venta pagada en dos cajas:** el reverso de cada cobro iba a la caja de la venta, no a la caja donde entró el cobro. Ahora cada pago se devuelve en su propia sesión de caja, con bloqueo de filas (`apps/api/src/sales.ts`, `voidSaleTx`).
- **M1 · Tarjeta anulada después del cierre:** el cuadre de tarjeta quedaba descuadrado. Ahora se ajusta lo contado en tarjeta y se guarda la diferencia original (`closeDetails.countedCardAtClose`, `cardVoidedAfterClose`).
- **Rótulo del estado de resultados:** decía «Ganancia bruta» sin aclarar que es sin ITBIS. Ahora: «Ganancia bruta (ventas sin ITBIS − costo)» (`apps/api/src/reports.ts`).
- **Fechas de reportes:** el rango usa la zona UTC−4 y una fecha inválida devuelve 400 en vez de un error 500.
- **Redondeos:** `splitCents` ya no da partes negativas, `money()` no devuelve −0, el precio en dólares usa la tasa correcta y `parseInvoiceNumber` respeta el separador decimal.
- Descargas de PDF (recibo, nota de crédito, reportes) con `Cache-Control: private, no-store`.

### Seguridad (commit 17e7743)

- `Cross-Origin-Opener-Policy: same-origin` en la web.
- Respuestas de la API con `Cache-Control: no-store` por defecto; exportes de inventario, incentivos, GV y caja con `private, no-store`.
- **Reuso de token de renovación:** si alguien usa un token ya gastado (pasados 30 s de gracia), se cierra esa sesión, se responde 401 y queda en la bitácora como `refresh_token_reused`.
- Registros de error sin datos sensibles: nuevo `apps/api/src/safe-log.ts`, usado en alertas, asistente y uso de IA.
- Límite de largo en nombre de usuario (120) y categoría de gasto (80).

### Rendimiento (commit 915dbdb)

- Consultas N+1 quitadas en importación de inventario, categorías, matriz de variantes (`createManyAndReturn`) y vigilante de GV.
- **15 índices nuevos** en columnas de búsqueda y orden: `apps/api/prisma/migrations/202612180001_perf_indexes_auditoria/migration.sql`. Usa `CREATE INDEX IF NOT EXISTS`; al desplegar se crean en el paso de migración y pueden bloquear escrituras unos segundos en tablas grandes. Conviene desplegar fuera de horas de venta.
- Caché de 30 s para la configuración que lee el guardia de sesión, que se invalida sola cuando se cambia la configuración.

### Web (commit 463a2d4)

- Imágenes fuera de pantalla con carga diferida (POS, Gestión, Catálogo, Tienda; los recibos impresos quedan inmediatos).
- Pantallas por partes (`React.lazy`): POS, Resumen, Incentivos y Asistente cargan al inicio; Gestión se precarga 2 s después de entrar.
- El tablero se refresca agrupando avisos (400 ms) en vez de recargar con cada uno.
- Botones de alertas con UI optimista y vuelta atrás si falla (nunca en ventas, cobros, cuadres ni anulaciones).
- Montos de caja en GV validados antes de enviar; errores de red atrapados en Gestión, Mercancía y cierre de sesión.
- Rótulo del Resumen: «Ganancia bruta (con ITBIS)», para que no se confunda con el estado de resultados.
- El logo ya no se lee dos veces con lector de pantalla.

## Abierto: necesita una decisión

1. **M2 · ¿En qué mes cuenta una devolución?** Hoy se resta en el mes de la venta original. `docs/DECISIONES.md` (punto 13) dice lo contrario. Hay que elegir una regla y dejar el código y el documento iguales.
2. **A2 · Correcciones de conteo:** se clasifican leyendo el texto libre del motivo. Un error de escritura cambia el reporte. Propongo un campo de motivo con opciones fijas.
3. **`/auth/pin` sin equipo registrado:** el PIN se acepta desde cualquier equipo. Probé exigir `@RequireTerminal` y rompe 5 suites y puede cambiar el flujo de las cajeras, así que lo dejé como hallazgo documentado.

## Abierto: técnico, sin decisión de producto

- **Número de factura por sucursal:** el número es único en toda la base pero el contador es por sucursal; la primera venta de una segunda sucursal chocaría. No afecta hoy con una sola sucursal.
- **Catálogo público** (`/api/public/catalog`): devuelve la cantidad exacta en existencia de cada producto y notas internas de carga en la descripción (código anterior, nombre del Excel). Si la tienda en línea solo necesita «disponible / pocas / agotado», conviene quitar la cantidad y limpiar esas notas. También pesa unos 470 KB sin paginar (tiene caché y tope, así que no es urgente).
- Categorías sin filtro por sucursal en `GET /categories`.
- Contraseñas de cajeras de 6 dígitos y entrada desde equipo no aprobado: riesgo medio.
- Sin `limit_req` en nginx; `style-src 'unsafe-inline'` en la política de contenido.
- `post-deploy-check` podría vigilar también los 15 índices nuevos.
- El paquete inicial de la web sigue en ~1.05 MB.
- La suite de pruebas reescribe citas en `docs/sistema/*` al correr; conviene separarlo para que las pruebas no cambien archivos.

## Recorrido en vivo como visitante

- La página de entrada carga bien.
- `/api/sales` sin sesión → 401 «Inicia sesión para continuar.»
- `/api/health` → solo `{"status":"ok"}`, sin datos internos.
- `/.env` → devuelve la app (no existe el archivo), sin filtración.
- Las 227 rutas de la API están cerradas por defecto; las 23 públicas son las esperadas.

El resto de pantallas con sesión no se recorrió en vivo: la sesión del navegador había terminado y entrar con la cuenta del dueño necesita su permiso. Esas pantallas sí quedaron cubiertas por el código y las pruebas.

## Para unir y desplegar

1. Revisar y unir `claude/auditoria-pos-web` a `nexora-cloud`.
2. Desplegar fuera de horas de venta (migración de índices).
3. Después del despliegue nadie tiene que volver a entrar: las sesiones abiertas siguen sirviendo.
