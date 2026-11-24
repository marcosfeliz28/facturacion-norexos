# Diseño: aprobación previa de gastos altos (hallazgo 27)

Estado: **solo diseño, nada implementado**. Decisión de la dueña (23-nov): gastos de RD$ 5,000 o más de quien no es la dueña («*») necesitan su aprobación. Lo que sí está hecho (commit aparte): la **alerta** `expense_high` (severidad alta, solo la ve la dueña) al registrar el gasto, con umbral `expenseAlertLimit` en `Settings.data` (por defecto 5,000). Hoy el gasto se guarda y cuenta de inmediato; este diseño lo cambia a «pendiente» hasta que ella decida. Necesita **migración de base de datos**, por eso va por separado y con visto bueno de la dueña.

## 1. Regla

- Quien no tiene «*» y registra un gasto con `amount >= expenseAlertLimit` crea el gasto en estado `pending_approval`. Por debajo del umbral, o si lo registra la dueña, nace `approved` (igual que hoy).
- Un gasto pendiente **no cuenta** en reportes, presupuesto por categoría, estado de resultados, ganancia neta ni cuadre de caja hasta que se apruebe. Si se rechaza, queda `rejected` y tampoco cuenta nunca.
- Solo la dueña aprueba o rechaza. Ni gerencia ni quien lo registró (no hay autoaprobación; la dueña que lo registra ya nace aprobado).
- Apagado por defecto: `Settings.data.expenseApprovalEnabled` (booleano, `false`). Con `false` todo sigue como hoy y solo hay alerta. Así se puede desplegar el código antes de decidir.

## 2. Estados

`approved` (valor por defecto y de todo lo ya registrado) · `pending_approval` · `rejected`. Se conserva `voided` (anulación posterior) tal como está; un gasto anulado no se aprueba ni se rechaza.

## 3. Migración (aditiva, sin perder datos)

Tabla `Expense` (RLS y `tenantId` ya existen, no se tocan las políticas):

```sql
ALTER TABLE "Expense"
  ADD COLUMN "status"          TEXT NOT NULL DEFAULT 'approved',
  ADD COLUMN "decidedBy"       TEXT,
  ADD COLUMN "decidedAt"       TIMESTAMP(3),
  ADD COLUMN "decisionReason"  TEXT;
ALTER TABLE "Expense" ADD CONSTRAINT "expense_status_valid"
  CHECK ("status" IN ('approved','pending_approval','rejected'));
CREATE INDEX "Expense_tenantId_branchId_status_idx" ON "Expense" ("tenantId","branchId","status");
```

- Todo gasto existente queda `approved` por el `DEFAULT` (no cambia ningún total pasado).
- Actualizar `schema.prisma`, `pnpm db:generate` y la prueba de migraciones (`migraciones-t3-postgres`, conteo de CHECK/índices si lo exige).
- Sin cambios en `Settings` (JSON): `expenseApprovalEnabled` y `expenseAlertLimit` ya viven ahí.

## 4. API

- `POST /expenses`: con la regla de arriba crea `pending_approval`, responde 201 con `status`. Mismo `operationId` (idempotencia) devuelve el mismo gasto. La alerta `expense_high` se reemplaza por `expense_pending` (alta, con enlace al gasto), clave estable `expense-pending:<id>`.
- `GET /expenses?status=pending_approval|approved|rejected`: lista; quien registró ve los suyos, la dueña ve todos.
- `POST /expenses/:id/approve` y `POST /expenses/:id/reject` (`@Permit("*")`): cuerpo `{ reason }` (obligatorio al rechazar, mínimo 10 caracteres). Transacción con bloqueo de la fila; solo desde `pending_approval` (otro estado → 409 «Este gasto ya se decidió»). Guardan `decidedBy/decidedAt/decisionReason`, escriben en la bitácora (`expense_approved` / `expense_rejected`), resuelven la alerta y avisan a quien lo registró.
- Lecturas que hoy suman gastos y deben filtrar `status = 'approved'`: `reports.ts` (agregado ~424 y reporte `expenses`/estado de resultados ~1121), `alerts.ts` (presupuesto por categoría ~452), `GET /expenses` de la pantalla y el asistente (`assistant.ts`, campo `gastos`).
- Anular (`POST /expenses/:id/void`): sin cambios; un gasto `rejected` no se puede anular.

## 5. Pantalla

- Gastos: la fila nueva muestra la etiqueta «Pendiente de aprobación» (o «Rechazado» con el motivo). Quien lo registró ve «Esperando a la dueña» y no puede editarlo.
- Para la dueña: pestaña o filtro «Por aprobar» en Gastos y el aviso en Avisos con botones «Aprobar» y «Rechazar» (el rechazo pide motivo). Contador en la campana.
- Configuración: interruptor «Los gastos altos necesitan mi aprobación» junto al campo «Alerta de gasto alto».
- Textos en español, sin importes de más en el aviso.

## 6. Pruebas (PostgreSQL real, como `tests/antirrobo-postgres.test.ts`)

1. Con el interruptor apagado, un gasto de RD$ 6,000 de gerencia nace `approved` y cuenta (comportamiento actual).
2. Encendido: gerencia registra 6,000 → `pending_approval`; no suma en `/reports/expenses`, `/dashboard/summary` ni el presupuesto de su categoría; hay alerta `expense_pending`.
3. Gerencia con 4,999.99 y la dueña con cualquier monto nacen `approved`.
4. Aprobar: solo «*» (gerencia → 403); pasa a `approved`, empieza a contar, la alerta queda resuelta, queda en la bitácora; aprobar dos veces → 409.
5. Rechazar sin motivo → 400; con motivo → `rejected`, nunca cuenta; no se puede aprobar después.
6. Idempotencia: reenviar el mismo `operationId` no crea otro gasto ni otra alerta.
7. Un gasto anulado no se aprueba ni se rechaza.
8. Migración: los gastos anteriores quedan `approved` y los totales de un mes ya cerrado no cambian; CHECK rechaza un estado inválido.
9. Aislamiento por empresa (RLS): una empresa no ve ni decide gastos de otra.

## 7. Orden y riesgos

1. Migración + lecturas con filtro (sin cambiar comportamiento mientras todo sea `approved`).
2. Endpoints y pruebas 1-9.
3. Pantalla y interruptor.
4. Mezclar a la tienda aparte, con su visto bueno.

Riesgos: olvidar un lugar que suma gastos (por eso la prueba 2 compara reportes, panel y presupuesto); `recurring` hoy es solo una marca (no hay automatización que repita gastos); si se agrega una, sus gastos deben nacer con la misma regla; si la dueña tarda, el gasto urgente queda fuera de los reportes, lo que se acepta a propósito.
Preguntas para la dueña: ¿el umbral es por gasto o por suma del día de la misma persona? ¿Un gasto en efectivo pagado ya de la gaveta debe seguir pidiendo aprobación? ¿Quién avisa a la dueña cuando está fuera: correo/Telegram con el mismo mensaje breve?
