-- Rendimiento del producto (port de 915dbdbb de la tienda, 21-dic-2026):
-- índices para los listados y reportes que la API filtra por sucursal.
--
-- Diferencia con la tienda: cada índice empieza por "tenantId". En el producto
-- todas las empresas tienen la sucursal «main» y cada consulta lleva la
-- empresa (filtro y RLS); un índice que empieza por "branchId" recorre las
-- «main» de todas las empresas. Ensayo con datos sintéticos de 41 empresas
-- (docs/producto/QA-rendimiento-915dbdbb.md): mismos resultados y, por ejemplo,
-- los 30 últimos cierres de caja leen 3 bloques en vez de 1 167.
--
-- Seguro en una base viva (docs/MIGRACIONES_SEGURAS.md):
-- - Sólo añade índices: no reescribe tablas, no cambia datos ni políticas.
-- - Una sentencia por índice, sin DO … EXCEPTION (falla en voz alta).
-- - CREATE INDEX (sin CONCURRENTLY, que no cabe en la transacción de la
--   migración) bloquea las escrituras de esa tabla mientras se construye. En
--   una base grande, crear antes cada índice con CREATE INDEX CONCURRENTLY
--   (mismo nombre y columnas) y esta migración no hace nada (IF NOT EXISTS).
-- - Idempotente: se puede volver a ejecutar con psql.

-- Ventas: reportes y listados por sucursal y fecha, con o sin estado.
CREATE INDEX IF NOT EXISTS "Sale_tenantId_branchId_createdAt_idx" ON "Sale"("tenantId", "branchId", "createdAt");
CREATE INDEX IF NOT EXISTS "Sale_tenantId_branchId_status_createdAt_idx" ON "Sale"("tenantId", "branchId", "status", "createdAt");

-- Productos: catálogo por sucursal/activo ordenado por nombre; filtro por categoría.
CREATE INDEX IF NOT EXISTS "Product_tenantId_branchId_active_name_idx" ON "Product"("tenantId", "branchId", "active", "name");
CREATE INDEX IF NOT EXISTS "Product_categoryId_idx" ON "Product"("categoryId");

-- Variantes activas de la sucursal.
CREATE INDEX IF NOT EXISTS "Variant_tenantId_branchId_active_idx" ON "Variant"("tenantId", "branchId", "active");

-- Clientes activos por nombre.
CREATE INDEX IF NOT EXISTS "Customer_tenantId_branchId_active_name_idx" ON "Customer"("tenantId", "branchId", "active", "name");

-- Cajas por sucursal y apertura / cierre.
CREATE INDEX IF NOT EXISTS "CashSession_tenantId_branchId_openedAt_idx" ON "CashSession"("tenantId", "branchId", "openedAt");
CREATE INDEX IF NOT EXISTS "CashSession_tenantId_branchId_closedAt_idx" ON "CashSession"("tenantId", "branchId", "closedAt");

-- Gastos por sucursal y fecha.
CREATE INDEX IF NOT EXISTS "Expense_tenantId_branchId_date_idx" ON "Expense"("tenantId", "branchId", "date");

-- Bitácora por sucursal y fecha, y por acción.
CREATE INDEX IF NOT EXISTS "AuditLog_tenantId_branchId_createdAt_idx" ON "AuditLog"("tenantId", "branchId", "createdAt");
CREATE INDEX IF NOT EXISTS "AuditLog_tenantId_branchId_action_createdAt_idx" ON "AuditLog"("tenantId", "branchId", "action", "createdAt");

-- Cobros de crédito (entryType «installment») por fecha.
CREATE INDEX IF NOT EXISTS "Payment_tenantId_entryType_createdAt_idx" ON "Payment"("tenantId", "entryType", "createdAt");

-- Compras, pagos a proveedores y conteos por sucursal y fecha.
CREATE INDEX IF NOT EXISTS "PurchaseOrder_tenantId_branchId_createdAt_idx" ON "PurchaseOrder"("tenantId", "branchId", "createdAt");
CREATE INDEX IF NOT EXISTS "SupplierPayment_tenantId_branchId_createdAt_idx" ON "SupplierPayment"("tenantId", "branchId", "createdAt");
CREATE INDEX IF NOT EXISTS "InventoryCount_tenantId_branchId_createdAt_idx" ON "InventoryCount"("tenantId", "branchId", "createdAt");
