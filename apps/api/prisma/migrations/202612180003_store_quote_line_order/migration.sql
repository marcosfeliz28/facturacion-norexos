-- @claude revisa · APP-09 B1. No se puede inferir el orden de captura
-- anterior. Las líneas antiguas conservan NULL y se desempatan por id.
ALTER TABLE "StoreQuoteLine" ADD COLUMN IF NOT EXISTS "position" SMALLINT;
