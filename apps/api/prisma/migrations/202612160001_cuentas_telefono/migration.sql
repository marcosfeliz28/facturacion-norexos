-- Cuentas de la tienda por teléfono (fase 1). Aditiva: no toca la migración anterior.
-- 1) El correo pasa a opcional (las cuentas por teléfono no lo tienen).
ALTER TABLE "StoreAccount" ALTER COLUMN "email" DROP NOT NULL;

-- 2) phoneKey único por (tenantId, phoneKey). Antes era libre y opcional: si ya hay
--    filas repetidas, se conserva la llave en la cuenta más antigua y se anula en las
--    demás (el teléfono escrito en "phone" no se borra). NULL no choca con NULL.
UPDATE "StoreAccount" a SET "phoneKey" = NULL
 WHERE a."phoneKey" IS NOT NULL
   AND EXISTS (SELECT 1 FROM "StoreAccount" b
                WHERE b."tenantId" = a."tenantId" AND b."phoneKey" = a."phoneKey"
                  AND (b."createdAt", b."id") < (a."createdAt", a."id"));
DROP INDEX "StoreAccount_phoneKey_idx";
CREATE UNIQUE INDEX "StoreAccount_tenantId_phoneKey_key" ON "StoreAccount"("tenantId", "phoneKey");

-- 3) Toda cuenta tiene al menos un identificador.
ALTER TABLE "StoreAccount" ADD CONSTRAINT "store_account_has_identifier" CHECK ("email" IS NOT NULL OR "phoneKey" IS NOT NULL);
