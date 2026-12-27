-- H02 (auditoría D1–D6): si la clave ya estaba en la cola, DO NOTHING no
-- esperaba al limpiador que la estaba retirando y el archivo quedaba suelto.
-- DO UPDATE espera su candado y, si la fila se fue, la vuelve a insertar.
-- Solo cambia la función; sin datos ni tablas.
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
    VALUES (OLD."tenantId", old_key) ON CONFLICT ("tenantId", "objectKey")
    DO UPDATE SET "nextAttemptAt" = LEAST("TenantObjectDeletion"."nextAttemptAt", EXCLUDED."nextAttemptAt");
  END IF;
  RETURN NULL;
END $$;
