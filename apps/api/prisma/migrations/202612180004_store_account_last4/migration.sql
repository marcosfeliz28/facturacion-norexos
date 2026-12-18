-- @claude revisa · APP-09 B3. Búsqueda de personal, por tenant y sucursal.
CREATE INDEX IF NOT EXISTS "StoreAccount_tenant_branch_last4_idx"
  ON "StoreAccount" ("tenantId", "branchId", (right("phoneKey", 4)));
