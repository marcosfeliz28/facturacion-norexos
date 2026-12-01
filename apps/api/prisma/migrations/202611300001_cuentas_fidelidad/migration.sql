-- Cuentas de la tienda en línea y fidelidad (30-nov-2026). Solo AGREGA tres
-- tablas nuevas y vacías; no toca ninguna tabla ni fila existente.
--
-- Datos personales (correo, nombre, teléfono): cada tabla lleva "tenantId" y
-- "branchId". Los tokens y las sesiones guardan SOLO la huella SHA-256; la
-- contraseña, un hash bcrypt. Nada de esto sale en logs.
--
-- RLS (aislamiento por empresa, docs/producto/ARQUITECTURA_NEXORA_PRODUCTO.md):
-- la política deja pasar una fila cuando `app.tenant_id` coincide con su
-- "tenantId". Mientras la API no fije `app.tenant_id` (hoy no lo hace, el
-- sistema es de una sola empresa) la política es permisiva para no frenar las
-- consultas; en cuanto el servidor fije el valor por transacción, queda
-- estricta sin otra migración. NO se usa FORCE: el rol dueño de las tablas (el
-- que usa la API) las salta, como en toda la base; la defensa real contra una
-- fuga entre empresas sigue siendo el filtro del código hasta que exista un
-- rol de aplicación que no sea dueño.

CREATE TABLE "StoreAccount" (
    "id" UUID NOT NULL,
    "tenantId" TEXT NOT NULL DEFAULT 'main',
    "branchId" TEXT NOT NULL DEFAULT 'main',
    "email" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "phone" TEXT,
    "phoneKey" TEXT,
    "passwordHash" TEXT NOT NULL,
    "emailVerifiedAt" TIMESTAMP(3),
    "customerId" UUID,
    "failedAttempts" INTEGER NOT NULL DEFAULT 0,
    "lockedUntil" TIMESTAMP(3),
    "lastLoginAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "StoreAccount_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "StoreAccountToken" (
    "id" UUID NOT NULL,
    "tenantId" TEXT NOT NULL DEFAULT 'main',
    "branchId" TEXT NOT NULL DEFAULT 'main',
    "accountId" UUID NOT NULL,
    "purpose" TEXT NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "usedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "StoreAccountToken_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "StoreAccountSession" (
    "id" UUID NOT NULL,
    "tenantId" TEXT NOT NULL DEFAULT 'main',
    "branchId" TEXT NOT NULL DEFAULT 'main',
    "accountId" UUID NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lastUsedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "StoreAccountSession_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "StoreAccount_customerId_key" ON "StoreAccount"("customerId");
CREATE UNIQUE INDEX "StoreAccount_tenantId_email_key" ON "StoreAccount"("tenantId", "email");
CREATE INDEX "StoreAccount_phoneKey_idx" ON "StoreAccount"("phoneKey");
CREATE UNIQUE INDEX "StoreAccountToken_tokenHash_key" ON "StoreAccountToken"("tokenHash");
CREATE INDEX "StoreAccountToken_accountId_purpose_idx" ON "StoreAccountToken"("accountId", "purpose");
CREATE UNIQUE INDEX "StoreAccountSession_tokenHash_key" ON "StoreAccountSession"("tokenHash");
CREATE INDEX "StoreAccountSession_accountId_idx" ON "StoreAccountSession"("accountId");

ALTER TABLE "StoreAccount" ADD CONSTRAINT "StoreAccount_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "Customer"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "StoreAccountToken" ADD CONSTRAINT "StoreAccountToken_accountId_fkey" FOREIGN KEY ("accountId") REFERENCES "StoreAccount"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "StoreAccountSession" ADD CONSTRAINT "StoreAccountSession_accountId_fkey" FOREIGN KEY ("accountId") REFERENCES "StoreAccount"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Un token es de un solo propósito conocido.
ALTER TABLE "StoreAccountToken" ADD CONSTRAINT "store_account_token_purpose_valid" CHECK ("purpose" IN ('verify', 'reset'));

-- RLS por empresa.
ALTER TABLE "StoreAccount" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "StoreAccountToken" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "StoreAccountSession" ENABLE ROW LEVEL SECURITY;

CREATE POLICY "StoreAccount_tenant" ON "StoreAccount"
  USING (coalesce(current_setting('app.tenant_id', true), '') = '' OR "tenantId" = current_setting('app.tenant_id', true))
  WITH CHECK (coalesce(current_setting('app.tenant_id', true), '') = '' OR "tenantId" = current_setting('app.tenant_id', true));
CREATE POLICY "StoreAccountToken_tenant" ON "StoreAccountToken"
  USING (coalesce(current_setting('app.tenant_id', true), '') = '' OR "tenantId" = current_setting('app.tenant_id', true))
  WITH CHECK (coalesce(current_setting('app.tenant_id', true), '') = '' OR "tenantId" = current_setting('app.tenant_id', true));
CREATE POLICY "StoreAccountSession_tenant" ON "StoreAccountSession"
  USING (coalesce(current_setting('app.tenant_id', true), '') = '' OR "tenantId" = current_setting('app.tenant_id', true))
  WITH CHECK (coalesce(current_setting('app.tenant_id', true), '') = '' OR "tenantId" = current_setting('app.tenant_id', true));
