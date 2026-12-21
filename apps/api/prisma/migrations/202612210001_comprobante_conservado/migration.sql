-- D3 (Marcos, 21-dic-2026): la foto de una transferencia corregida a otro medio
-- deja de colgar del pago, pero se conserva para auditoría. Aditiva; sin datos.
-- "paymentId" va sin FK: el pago sobrante de un reemplazo se borra.
CREATE TABLE IF NOT EXISTS "PaymentProofEvidence" (
  "tenantId" uuid NOT NULL,
  "id" uuid NOT NULL,
  "branchId" text NOT NULL,
  "saleId" uuid NOT NULL,
  "paymentId" uuid NOT NULL,
  "proofUrl" text NOT NULL,
  "createdAt" timestamp(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "PaymentProofEvidence_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "PaymentProofEvidence_tenantId_paymentId_idx"
  ON "PaymentProofEvidence"("tenantId", "paymentId");
CREATE INDEX IF NOT EXISTS "PaymentProofEvidence_saleId_idx"
  ON "PaymentProofEvidence"("saleId");
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'PaymentProofEvidence_tenantId_fkey') THEN
    ALTER TABLE "PaymentProofEvidence" ADD CONSTRAINT "PaymentProofEvidence_tenantId_fkey"
      FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'PaymentProofEvidence_saleId_fkey') THEN
    ALTER TABLE "PaymentProofEvidence" ADD CONSTRAINT "PaymentProofEvidence_saleId_fkey"
      FOREIGN KEY ("saleId") REFERENCES "Sale"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
  END IF;
END $$;
DROP TRIGGER IF EXISTS nexora_fk_payment_proof_evidence_sale ON "PaymentProofEvidence";
CREATE TRIGGER nexora_fk_payment_proof_evidence_sale
  BEFORE INSERT OR UPDATE OF "saleId", "tenantId" ON "PaymentProofEvidence"
  FOR EACH ROW EXECUTE FUNCTION nexora_check_tenant_fk('Sale', 'id', 'saleId');
DROP TRIGGER IF EXISTS nexora_assign_tenant ON "PaymentProofEvidence";
CREATE TRIGGER nexora_assign_tenant BEFORE INSERT ON "PaymentProofEvidence"
  FOR EACH ROW EXECUTE FUNCTION nexora_assign_tenant();
ALTER TABLE "PaymentProofEvidence" ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation ON "PaymentProofEvidence";
CREATE POLICY tenant_isolation ON "PaymentProofEvidence" TO nexora_tenant_runtime
  USING ("tenantId" = nullif(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK ("tenantId" = nullif(current_setting('app.tenant_id', true), '')::uuid);
-- Sin UPDATE: la evidencia no se edita; DELETE es para anonimizar y dar de baja.
GRANT SELECT, INSERT, DELETE ON "PaymentProofEvidence" TO nexora_tenant_runtime;

-- Igual que en 202610280007_product_objects, salvo que el archivo de un pago
-- cuya evidencia se conserva no va a la cola de borrado; va cuando se borra la
-- evidencia misma.
CREATE OR REPLACE FUNCTION nexora_enqueue_object_deletion() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE old_key text; old_value text; new_value text;
BEGIN
  IF TG_TABLE_NAME IN ('Payment', 'PaymentProofEvidence') THEN
    old_value := OLD."proofUrl";
    old_key := substring(old_value from '^object:v1:(payment/[0-9a-f-]{36}):image/(png|jpeg|webp):[0-9]{1,8}$');
    IF TG_OP = 'UPDATE' THEN new_value := NEW."proofUrl"; END IF;
  ELSIF TG_TABLE_NAME = 'BillingRequest' THEN
    old_value := OLD."proofObjectKey";
    old_key := old_value;
    IF TG_OP = 'UPDATE' THEN new_value := NEW."proofObjectKey"; END IF;
  ELSE
    old_value := OLD."objectKey";
    old_key := old_value;
    IF TG_OP = 'UPDATE' THEN new_value := NEW."objectKey"; END IF;
  END IF;
  IF TG_TABLE_NAME = 'Payment' AND old_key IS NOT NULL AND EXISTS (
    SELECT 1 FROM "PaymentProofEvidence" e
     WHERE e."tenantId" = OLD."tenantId" AND e."paymentId" = OLD.id AND e."proofUrl" = old_value
  ) THEN
    RETURN NULL;
  END IF;
  IF old_key IS NOT NULL AND old_value IS DISTINCT FROM new_value THEN
    INSERT INTO "TenantObjectDeletion"("tenantId", "objectKey")
    VALUES (OLD."tenantId", old_key) ON CONFLICT ("tenantId", "objectKey") DO NOTHING;
  END IF;
  RETURN NULL;
END $$;
DROP TRIGGER IF EXISTS nexora_payment_evidence_object_deletion ON "PaymentProofEvidence";
CREATE TRIGGER nexora_payment_evidence_object_deletion AFTER DELETE ON "PaymentProofEvidence"
  FOR EACH ROW EXECUTE FUNCTION nexora_enqueue_object_deletion();
