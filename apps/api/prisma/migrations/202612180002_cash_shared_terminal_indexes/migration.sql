-- @claude revisa · APP-09 A. Sin cambios de datos ni de unicidad.
-- Igual que batchKey en cash.ts: minúsculas Unicode ANTES de quitar
-- espacios de ECMAScript, puntos, barras, guiones bajos y guiones.
-- Sin normalización NFC. Comparación exacta, conservando ceros iniciales.
CREATE INDEX IF NOT EXISTS "CashSession_branch_batch_key_idx"
  ON "CashSession" ("branchId", (translate(lower(("closeDetails"->>'batchNumber') COLLATE "und-x-icu"),
    U&'\0009\000A\000B\000C\000D\0020\00A0\1680\2000\2001\2002\2003\2004\2005\2006\2007\2008\2009\200A\2028\2029\202F\205F\3000\FEFF\002E\002F\005C\005F\002D', '') COLLATE "C"))
  WHERE "closedAt" IS NOT NULL;

-- La búsqueda de otro grupo que reserva una caja debe funcionar incluso
-- con distinto lote o sin lote. ?| busca por identificadores de integrante.
CREATE INDEX IF NOT EXISTS "CashSession_shared_members_idx"
  ON "CashSession" USING GIN (("closeDetails" #> '{sharedTerminal,withSessionIds}'))
  WHERE "closedAt" IS NOT NULL AND "closeDetails"->'sharedTerminal' IS NOT NULL;

-- Usar el mismo predicado literal que GET shared-terminal.
CREATE INDEX IF NOT EXISTS "CashSession_branch_shared_pending_idx"
  ON "CashSession" ("branchId")
  WHERE "closedAt" IS NULL OR ("closeDetails" #> '{sharedTerminal,pending}') = 'true'::jsonb;

-- Respaldo para versiones de ICU con distintas tablas de mayúsculas.
-- Sólo lotes no ASCII. No se pierde la comparación exacta de batchKey.
CREATE INDEX IF NOT EXISTS "CashSession_branch_batch_unicode_idx"
  ON "CashSession" ("branchId", (regexp_replace(("closeDetails"->>'batchNumber') COLLATE "C", '[^0-9]', '', 'g')))
  WHERE "closedAt" IS NOT NULL AND octet_length("closeDetails"->>'batchNumber') <> length("closeDetails"->>'batchNumber');
