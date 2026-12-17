# APP-01 · Terminal compartido (dinero, prioridad 1)

Rama: `dot/terminal-compartido`, desde `origin/nexora-cloud` actual. Antes de empezar lee `00-LEEME-REGLAS-Y-ORDEN.md`.

## Problema (Marcos, 16-dic)

Cuando dos cajas (Lizbeth y Wendy) usan **el mismo verifón**, se cierra **un solo lote** y el voucher trae la **suma de ambas**. Hoy cada caja se cuadra sola y salen «sobran/faltan en tarjeta» falsos. Además el sistema **rechaza** el mismo lote en dos cajas. Caso real del 14-dic: Wendy +RD$ 1,500 de tarjeta. Regla de Marcos: «ambas juntas, una sola suma».

## Dónde está el código (verificado)

- `apps/api/src/cash.ts`: `closeDifferences` (línea ~239: `card = countedCard − expected.card` por caja), `refreshClosedCash` (~297, recalcula tras ventas offline o transferencia verificada), el cierre (~1526, llama a `closeDifferences`), `batchKey` (~79) y `cashBatchCorrection` (~1869–1930: hoy rechaza si otro cierre de la sucursal ya tiene el mismo `batchNumber`; usa `pg_advisory_xact_lock` por sucursal).
- Otros consumidores de las diferencias que deben usar **la misma cuenta**: `apps/api/src/alerts.ts`, `apps/api/src/reportes/dinero.ts`, el cierre diario `reportes.py` (comandos `diario` y `anomalias`) y cualquier pantalla del cierre en `apps/web` (busca `closeDifferences`, `countedCard`, `batchNumber`).
- Prueba existente de referencia: `tests/cash-batch-correction-unit.test.ts`.

## Paso 0 · Decisión de captura (escribe las opciones; Marcos elige)

Escribe `docs/coordinacion/OPCIONES_TERMINAL_COMPARTIDO.md` con estas opciones, pros, contras y **una recomendación**, y **construye la recomendada detrás de una bandera** (`CASH_SHARED_TERMINAL_ENABLED`, apagada por defecto) para poder cambiar si Marcos elige otra:

- **A (recomendada):** al cerrar, la cajera que cierra el lote declara la tarjeta **total del voucher** y marca «terminal compartido con la caja de X». La otra caja queda con «tarjeta incluida en el lote de X» (contada = no aplica). Diferencia del grupo = voucher − suma de `expected.card` de todas las cajas del lote. Cuenta una sola vez.
- **B:** cada caja declara su parte y gerencia ingresa el total del voucher una vez; el sistema compara la suma de partes y el total. Más captura, más errores de tipeo.
- **C:** marcar el compartido después, por gerencia, con una corrección (extiende `cashBatchCorrection`). No toca el cierre, pero deja la diferencia falsa visible hasta que alguien lo corrija.
  Pregunta abierta para Marcos: ¿puede haber más de dos cajas en un lote? Diseña para N cajas.

## Paso 1 · Modelo y reglas

1. Permitir el mismo `batchKey` en varias cajas cerradas **solo si** el cierre lleva `closeDetails.sharedTerminal = { group: <batchKey>, markedBy, markedAt }`. Sin la marca, el rechazo actual se mantiene **idéntico** (mensaje incluido).
2. Aviso visible en la pantalla de cierre y en el detalle de la caja: «Terminal compartido con la caja de …».
3. Bitácora (`audit`) de quién marcó, cuándo y con qué lote. Sin datos de tarjeta completos.
4. Quién puede marcarlo: el mismo permiso que hoy corrige lotes (revisa `cashBatchCorrection` para ver cómo autoriza, `RequireTerminal` y aprobación del dueño) — no abras un permiso nuevo.
5. Sin migración de esquema si cabe en `closeDetails` (JSON). Si necesitas columna o índice, aditivo e idempotente.

## Paso 2 · Cálculo (una sola función compartida)

Crea **una** función (`groupCardDifference(sessions, expectedBySession)`) y úsala en todos los consumidores de la lista de arriba, para que no existan dos cuentas distintas.

- Diferencia de tarjeta del grupo = tarjeta contada del lote (la de la caja que cerró el lote) − Σ `expected.card` de todas las cajas del grupo. Se reporta **una vez** (asignada a la caja que cerró) y las demás cajas muestran 0 con la etiqueta «incluida en el grupo».
- **Efectivo, transferencia y USD no cambian.** Una caja con lote único calcula **exactamente** como hoy (la prueba lo debe demostrar con las mismas cifras de antes).
- `refreshClosedCash` debe recalcular el grupo entero cuando cambie lo esperado de cualquiera de sus cajas (venta offline sincronizada, transferencia verificada), bajo el mismo bloqueo por sucursal.
- Redondeo con `money()`/`d()` como el resto; nunca `Number` para sumar dinero.

## Paso 3 · Pruebas (PostgreSQL real; deben fallar antes y pasar después)

1. Dos cajas, mismo lote marcado compartido, voucher = suma de esperadas → diferencia de tarjeta 0 en ambas.
2. Mismo caso con faltante real de RD$ 500 → se detecta **una sola vez** (no 2×).
3. Lote único (sin marca) → resultado idéntico al de hoy (compara con valores fijos).
4. Mismo lote en dos cajas **sin** marca → sigue rechazado con el mensaje actual.
5. Regresión del 14-dic: Wendy +RD$ 1,500 tarjeta con terminal compartido no genera sobrante falso.
6. Venta offline sincronizada después del cierre en una de las dos cajas → el grupo se recalcula bien.
7. Efectivo, transferencia, USD y ventas intactos (compara tablas antes/después).
8. Tres cajas en el mismo lote (si el diseño lo permite).
9. Cierre diario `reportes.py diario/anomalias` y `reportes/dinero.ts` muestran la misma cifra que el cierre.

## No hacer

No toques ventas, pagos, precios, inventario ni cajas reales. No ejecutes nada contra producción. No cambies cómo se cuenta efectivo/transferencia/USD.

## Hecho cuando

Rama + SHA + salida de las pruebas antes/después + `OPCIONES_TERMINAL_COMPARTIDO.md` + lista de lo que NO pudiste comprobar (p. ej. pantalla real del cierre en un verifón físico).
