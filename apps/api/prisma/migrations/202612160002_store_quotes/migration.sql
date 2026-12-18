-- Cotizaciones guardadas de las cuentas de la tienda (fases 2 a 4).
-- Aditiva y apagada por banderas: no copia pedidos, pagos ni ventas del POS.

ALTER TABLE "StoreAccount" ADD COLUMN IF NOT EXISTS "consentText" TEXT;
ALTER TABLE "StoreAccount" ADD COLUMN IF NOT EXISTS "consentVersion" TEXT;
ALTER TABLE "StoreAccount" ADD COLUMN IF NOT EXISTS "consentAt" TIMESTAMP(3);

CREATE TABLE IF NOT EXISTS "StoreQuote" (
    "id" UUID NOT NULL,
    "tenantId" TEXT NOT NULL DEFAULT 'main',
    "branchId" TEXT NOT NULL DEFAULT 'main',
    "accountId" UUID NOT NULL,
    "number" TEXT NOT NULL,
    "area" TEXT NOT NULL,
    "total" DECIMAL(12,2) NOT NULL,
    "consentText" TEXT,
    "consentVersion" TEXT,
    "consentAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "StoreQuote_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "store_quote_area_valid" CHECK ("area" IN ('maquillaje', 'suplementos', 'fajas-tenis')),
    CONSTRAINT "store_quote_total_valid" CHECK ("total" >= 0)
);

CREATE TABLE IF NOT EXISTS "StoreQuoteLine" (
    "id" UUID NOT NULL,
    "tenantId" TEXT NOT NULL DEFAULT 'main',
    "branchId" TEXT NOT NULL DEFAULT 'main',
    "quoteId" UUID NOT NULL,
    "productId" UUID,
    "variantId" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "variantLabel" TEXT,
    "quantity" INTEGER NOT NULL,
    "unitPrice" DECIMAL(12,2) NOT NULL,
    CONSTRAINT "StoreQuoteLine_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "store_quote_line_quantity_valid" CHECK ("quantity" BETWEEN 1 AND 99),
    CONSTRAINT "store_quote_line_price_valid" CHECK ("unitPrice" >= 0)
);

CREATE UNIQUE INDEX IF NOT EXISTS "StoreQuote_tenantId_number_key" ON "StoreQuote"("tenantId", "number");
CREATE INDEX IF NOT EXISTS "StoreQuote_accountId_createdAt_idx" ON "StoreQuote"("accountId", "createdAt");
CREATE INDEX IF NOT EXISTS "StoreQuoteLine_quoteId_idx" ON "StoreQuoteLine"("quoteId");

DO $$ BEGIN
  ALTER TABLE "StoreQuote" ADD CONSTRAINT "StoreQuote_accountId_fkey"
    FOREIGN KEY ("accountId") REFERENCES "StoreAccount"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE "StoreQuoteLine" ADD CONSTRAINT "StoreQuoteLine_quoteId_fkey"
    FOREIGN KEY ("quoteId") REFERENCES "StoreQuote"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

ALTER TABLE "StoreQuote" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "StoreQuoteLine" ENABLE ROW LEVEL SECURITY;

DO $$ BEGIN
  CREATE POLICY "StoreQuote_tenant" ON "StoreQuote"
    USING (coalesce(current_setting('app.tenant_id', true), '') = '' OR "tenantId" = current_setting('app.tenant_id', true))
    WITH CHECK (coalesce(current_setting('app.tenant_id', true), '') = '' OR "tenantId" = current_setting('app.tenant_id', true));
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  CREATE POLICY "StoreQuoteLine_tenant" ON "StoreQuoteLine"
    USING (coalesce(current_setting('app.tenant_id', true), '') = '' OR "tenantId" = current_setting('app.tenant_id', true))
    WITH CHECK (coalesce(current_setting('app.tenant_id', true), '') = '' OR "tenantId" = current_setting('app.tenant_id', true));
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
