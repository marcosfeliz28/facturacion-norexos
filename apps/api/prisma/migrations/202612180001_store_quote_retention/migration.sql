-- @claude revisa. Índice de lotes por empresa y sucursal, sin borrar datos.
CREATE INDEX IF NOT EXISTS "StoreQuote_tenantId_branchId_createdAt_id_idx"
  ON "StoreQuote" ("tenantId", "branchId", "createdAt", "id");
