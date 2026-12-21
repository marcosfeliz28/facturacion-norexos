// PROPUESTA N1-031 (no conectada a la app ni a ninguna migración): cierra la
// ventana entre `objectInUse` y `store.delete` de tenant-object-deletion.ts.
// La fila de la cola es el candado de su clave:
//  1. El limpiador la bloquea (FOR UPDATE SKIP LOCKED), comprueba el uso y,
//     si nadie la usa, la marca `claimedAt` y confirma ANTES de tocar el
//     almacenamiento; nunca tiene una transacción abierta durante el borrado.
//  2. Un disparador BEFORE en las 4 tablas que guardan claves retira la fila
//     no reclamada (esperando si el limpiador está decidiendo) y rechaza la
//     escritura si la clave ya fue reclamada: falla a la vista, nunca apunta
//     a un archivo borrado.
// Solo lo aplican las pruebas de tests/propuesta-toctou-postgres.test.ts.
import { Database } from "./common";
import { tenantScope } from "./tenant-context";
import { tenantObjectStore } from "./tenant-object-store";

const HOUR = 3_600_000;

export const PROPUESTA_TOCTOU_SQL = [
  `ALTER TABLE "TenantObjectDeletion"
     ADD COLUMN IF NOT EXISTS "claimedAt" timestamp(3),
     ADD COLUMN IF NOT EXISTS "deletedAt" timestamp(3)`,
  `CREATE OR REPLACE FUNCTION nexora_claim_object_reference() RETURNS trigger
   LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
   DECLARE new_key text;
   BEGIN
     IF TG_TABLE_NAME IN ('Payment', 'PaymentProofEvidence') THEN
       new_key := substring(NEW."proofUrl" from '^object:v1:(payment/[0-9a-f-]{36}):');
     ELSIF TG_TABLE_NAME = 'BillingRequest' THEN
       new_key := NEW."proofObjectKey";
     ELSE
       new_key := NEW."objectKey";
     END IF;
     IF new_key IS NULL THEN RETURN NEW; END IF;
     DELETE FROM "TenantObjectDeletion"
      WHERE "tenantId" = NEW."tenantId" AND "objectKey" = new_key AND "claimedAt" IS NULL;
     IF EXISTS (SELECT 1 FROM "TenantObjectDeletion"
                 WHERE "tenantId" = NEW."tenantId" AND "objectKey" = new_key) THEN
       RAISE EXCEPTION 'nexora_objeto_borrado: el archivo % ya se borra o se borró.', new_key;
     END IF;
     RETURN NEW;
   END $$`,
  `CREATE OR REPLACE TRIGGER nexora_claim_payment_object BEFORE INSERT OR UPDATE OF "proofUrl" ON "Payment"
     FOR EACH ROW EXECUTE FUNCTION nexora_claim_object_reference()`,
  `CREATE OR REPLACE TRIGGER nexora_claim_evidence_object BEFORE INSERT ON "PaymentProofEvidence"
     FOR EACH ROW EXECUTE FUNCTION nexora_claim_object_reference()`,
  `CREATE OR REPLACE TRIGGER nexora_claim_billing_object BEFORE INSERT OR UPDATE OF "proofObjectKey" ON "BillingRequest"
     FOR EACH ROW EXECUTE FUNCTION nexora_claim_object_reference()`,
  `CREATE OR REPLACE TRIGGER nexora_claim_invoice_object BEFORE INSERT OR UPDATE OF "objectKey" ON "InvoiceAttachment"
     FOR EACH ROW EXECUTE FUNCTION nexora_claim_object_reference()`,
];

// Igual que en tenant-object-deletion.ts, pero dentro de la transacción del candado.
async function objectInUse(tx: any, tenantId: string, objectKey: string) {
  const proofUrl = { startsWith: `object:v1:${objectKey}:` };
  const select = { id: true };
  return !!(
    await tx.paymentProofEvidence.findFirst({ where: { tenantId, proofUrl }, select }) ??
    await tx.payment.findFirst({ where: { tenantId, proofUrl }, select }) ??
    await tx.invoiceAttachment.findFirst({ where: { tenantId, objectKey }, select }) ??
    await tx.billingRequest.findFirst({ where: { tenantId, proofObjectKey: objectKey }, select })
  );
}

type Row = { id: string; objectKey: string; attempts: number };

export async function processTenantObjectDeletionsPropuesta(db: Database, tenantId: string, now = new Date(), objectKey?: string) {
  return tenantScope.run({ tenantId }, async () => {
    const due = await db.$queryRaw<Row[]>`
      SELECT id, "objectKey", attempts FROM "TenantObjectDeletion"
       WHERE "tenantId" = ${tenantId}::uuid AND "deletedAt" IS NULL
         AND (${objectKey ?? null}::text IS NULL AND "nextAttemptAt" <= ${now} OR "objectKey" = ${objectKey ?? null}::text)
       ORDER BY "createdAt" LIMIT 100`;
    const store = tenantObjectStore();
    let removed = 0;
    for (const row of due) {
      // Fase 1, solo base: decidir y reclamar bajo el candado de la fila.
      const claimed = await db.$transaction(async (tx: any) => {
        const [locked] = await tx.$queryRaw<{ claimedAt: Date | null }[]>`
          SELECT "claimedAt" FROM "TenantObjectDeletion"
           WHERE id = ${row.id}::uuid AND "deletedAt" IS NULL FOR UPDATE SKIP LOCKED`;
        if (!locked) return false; // Otra escritura la está retirando o ya terminó.
        if (locked.claimedAt) return true; // Reintento de un borrado ya decidido.
        if (await objectInUse(tx, tenantId, row.objectKey)) {
          await tx.$executeRaw`DELETE FROM "TenantObjectDeletion" WHERE id = ${row.id}::uuid`;
          return false;
        }
        await tx.$executeRaw`UPDATE "TenantObjectDeletion" SET "claimedAt" = now() WHERE id = ${row.id}::uuid`;
        return true;
      });
      if (!claimed) continue;
      // Fase 2, fuera de toda transacción: la latencia del almacenamiento no bloquea a nadie.
      try {
        await store.delete(tenantId, row.objectKey);
        await db.$executeRaw`UPDATE "TenantObjectDeletion" SET "deletedAt" = now() WHERE id = ${row.id}::uuid`;
        removed++;
      } catch {
        const attempts = row.attempts + 1;
        const next = new Date(now.getTime() + Math.min(24, 2 ** Math.min(attempts, 5)) * HOUR);
        await db.$executeRaw`UPDATE "TenantObjectDeletion" SET attempts = ${attempts}, "nextAttemptAt" = ${next}
          WHERE id = ${row.id}::uuid`.catch(() => undefined);
      }
    }
    return removed;
  });
}
