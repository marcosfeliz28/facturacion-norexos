-- Auditoría de rendimiento (18-dic-2026): índices para las columnas por las
-- que la API filtra y ordena listados y reportes por sucursal. Cada uno se
-- comprobó contra una consulta real de apps/api/src (ver
-- tests/auditoria-rendimiento.test.ts, que también exige que schema.prisma
-- declare los mismos @@index con el nombre que Prisma genera).
--
-- Seguro en una base viva (docs/MIGRACIONES_SEGURAS.md):
-- - Sólo añade índices: no reescribe tablas, no cambia datos.
-- - Una sentencia por índice, sin DO … EXCEPTION (falla en voz alta).
-- - CREATE INDEX (sin CONCURRENTLY, que no puede ir en la transacción de la
--   migración) bloquea las escrituras de esa tabla mientras se construye. Con
--   el volumen de una tienda son segundos; en una base grande, crear antes
--   cada índice a mano con CREATE INDEX CONCURRENTLY (mismo nombre) y esta
--   migración no hace nada (IF NOT EXISTS).
-- - Idempotente: se puede volver a ejecutar con psql.

-- Ventas: reportes y listados por sucursal y fecha, con o sin estado.
CREATE INDEX IF NOT EXISTS "Sale_branchId_createdAt_idx" ON "Sale"("branchId", "createdAt");
CREATE INDEX IF NOT EXISTS "Sale_branchId_status_createdAt_idx" ON "Sale"("branchId", "status", "createdAt");

-- Productos: catálogo por sucursal/activo ordenado por nombre; filtro por categoría.
CREATE INDEX IF NOT EXISTS "Product_branchId_active_name_idx" ON "Product"("branchId", "active", "name");
CREATE INDEX IF NOT EXISTS "Product_categoryId_idx" ON "Product"("categoryId");

-- Variantes activas de la sucursal (alertas, inventario, almacenes, tasa US$).
CREATE INDEX IF NOT EXISTS "Variant_branchId_active_idx" ON "Variant"("branchId", "active");

-- Clientes activos por nombre.
CREATE INDEX IF NOT EXISTS "Customer_branchId_active_name_idx" ON "Customer"("branchId", "active", "name");

-- Cajas por sucursal y apertura / cierre.
CREATE INDEX IF NOT EXISTS "CashSession_branchId_openedAt_idx" ON "CashSession"("branchId", "openedAt");
CREATE INDEX IF NOT EXISTS "CashSession_branchId_closedAt_idx" ON "CashSession"("branchId", "closedAt");

-- Gastos por sucursal y fecha.
CREATE INDEX IF NOT EXISTS "Expense_branchId_date_idx" ON "Expense"("branchId", "date");

-- Bitácora por sucursal y fecha, y por acción.
CREATE INDEX IF NOT EXISTS "AuditLog_branchId_createdAt_idx" ON "AuditLog"("branchId", "createdAt");
CREATE INDEX IF NOT EXISTS "AuditLog_branchId_action_createdAt_idx" ON "AuditLog"("branchId", "action", "createdAt");

-- Cobros de crédito (entryType «installment») por fecha.
CREATE INDEX IF NOT EXISTS "Payment_entryType_createdAt_idx" ON "Payment"("entryType", "createdAt");

-- Compras, pagos a proveedores y conteos por sucursal y fecha.
CREATE INDEX IF NOT EXISTS "PurchaseOrder_branchId_createdAt_idx" ON "PurchaseOrder"("branchId", "createdAt");
CREATE INDEX IF NOT EXISTS "SupplierPayment_branchId_createdAt_idx" ON "SupplierPayment"("branchId", "createdAt");
CREATE INDEX IF NOT EXISTS "InventoryCount_branchId_createdAt_idx" ON "InventoryCount"("branchId", "createdAt");
