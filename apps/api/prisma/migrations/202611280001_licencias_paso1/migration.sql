-- Licencias del instalado, PASO 1 (docs/producto/DISENO_SERVIDOR_LICENCIAS.md §2.5):
-- registro del servidor de licencias. Aditiva e idempotente: sólo CREATE ... IF NOT EXISTS,
-- sin FK a "Tenant" y sin tocar tablas existentes. Sin claves privadas ni texto de licencia.
--
-- RLS (respuesta a la pregunta abierta del diseño): el repo EXIGE tenantId + RLS en toda
-- tabla pública salvo "Tenant" (tests/product-tenants-postgres.test.ts, exportModels() de
-- tenant-export.ts, inventory() de tenant-backup.ts). No existe lista de excepciones de
-- plataforma. Se cumple la convención así: cada tabla lleva "tenantId" = centinela de
-- plataforma (nunca es una empresa de la nube), sin default, forzado por CHECK; la política
-- tenant_isolation excluye expresamente el centinela, así que nexora_tenant_runtime no ve ninguna fila.
-- El UUID de la empresa del cliente instalado va en otra columna ("customerTenantId"): no
-- puede ir en "tenantId" porque el instalado usa por defecto el UUID de la empresa demo.
-- Patrón de "PlatformPayment": REVOKE ALL + GRANT SELECT (la exportación lee todas las tablas).

CREATE TABLE IF NOT EXISTS "LicenseSigningKey" (
  "kid" text PRIMARY KEY CHECK ("kid" ~ '^[A-Za-z0-9][A-Za-z0-9_.-]{0,63}$'),
  "tenantId" uuid NOT NULL CONSTRAINT "LicenseSigningKey_platform_scope" CHECK ("tenantId" = '00000000-0000-0000-0000-000000000000'::uuid),
  "publicKeyPem" text NOT NULL CONSTRAINT "LicenseSigningKey_public_only" CHECK ("publicKeyPem" LIKE '-----BEGIN PUBLIC KEY-----%' AND "publicKeyPem" NOT LIKE '%PRIVATE%'),
  "fingerprint" text NOT NULL CHECK ("fingerprint" ~ '^[0-9a-f]{64}$'),
  "state" text NOT NULL DEFAULT 'active' CHECK ("state" IN ('active','retired','compromised')),
  "createdAt" timestamp(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "retiredAt" timestamp(3)
);
CREATE UNIQUE INDEX IF NOT EXISTS "LicenseSigningKey_fingerprint_key" ON "LicenseSigningKey"("fingerprint");

CREATE TABLE IF NOT EXISTS "LicenseCustomer" (
  "id" uuid PRIMARY KEY,
  "tenantId" uuid NOT NULL CONSTRAINT "LicenseCustomer_platform_scope" CHECK ("tenantId" = '00000000-0000-0000-0000-000000000000'::uuid),
  "customerTenantId" uuid NOT NULL,
  "name" text NOT NULL CHECK (length(btrim("name")) > 0),
  "contact" text,
  "notes" text,
  "createdAt" timestamp(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE UNIQUE INDEX IF NOT EXISTS "LicenseCustomer_customerTenantId_key" ON "LicenseCustomer"("customerTenantId");

CREATE TABLE IF NOT EXISTS "LicenseInstallation" (
  "id" uuid PRIMARY KEY,
  "tenantId" uuid NOT NULL CONSTRAINT "LicenseInstallation_platform_scope" CHECK ("tenantId" = '00000000-0000-0000-0000-000000000000'::uuid),
  "customerId" uuid NOT NULL REFERENCES "LicenseCustomer"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  "installationId" text NOT NULL CHECK (length(btrim("installationId")) BETWEEN 1 AND 200),
  "deviceHash" text NOT NULL CHECK ("deviceHash" ~ '^[0-9a-f]{64}$'),
  -- sha256 del token de renovación; nunca el token.
  "renewTokenHash" text CHECK ("renewTokenHash" ~ '^[0-9a-f]{64}$'),
  "createdAt" timestamp(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "lastSeenAt" timestamp(3)
);
CREATE UNIQUE INDEX IF NOT EXISTS "LicenseInstallation_installationId_key" ON "LicenseInstallation"("installationId");
CREATE INDEX IF NOT EXISTS "LicenseInstallation_customerId_idx" ON "LicenseInstallation"("customerId");

-- Sólo inserción. No guarda el texto entregado ni claves: únicamente su sha256.
CREATE TABLE IF NOT EXISTS "IssuedLicense" (
  "id" uuid PRIMARY KEY,
  "tenantId" uuid NOT NULL CONSTRAINT "IssuedLicense_platform_scope" CHECK ("tenantId" = '00000000-0000-0000-0000-000000000000'::uuid),
  "installationRef" uuid NOT NULL REFERENCES "LicenseInstallation"("id") ON DELETE RESTRICT ON UPDATE RESTRICT,
  "kid" text NOT NULL REFERENCES "LicenseSigningKey"("kid") ON DELETE RESTRICT ON UPDATE RESTRICT,
  "issuedAt" timestamp(3) NOT NULL,
  "supportUntil" timestamp(3) NOT NULL,
  "branches" integer NOT NULL CHECK ("branches" BETWEEN 1 AND 1000),
  "boxes" integer NOT NULL CHECK ("boxes" BETWEEN 1 AND 1000),
  "users" integer NOT NULL CHECK ("users" BETWEEN 1 AND 1000),
  "status" text NOT NULL CHECK ("status" IN ('active','revoked')),
  "operation" text NOT NULL CHECK ("operation" IN ('emision','renovacion','mejora','reemision','revocacion')),
  "operationId" uuid NOT NULL,
  "operator" text NOT NULL CHECK (length(btrim("operator")) > 0),
  "reason" text,
  "sha256" text NOT NULL CHECK ("sha256" ~ '^[0-9a-f]{64}$'),
  "createdAt" timestamp(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "IssuedLicense_support_after_issue" CHECK ("supportUntil" > "issuedAt"),
  CONSTRAINT "IssuedLicense_revoke_reason" CHECK ("operation" <> 'revocacion' OR (status = 'revoked' AND length(btrim(coalesce("reason", ''))) > 0))
);
CREATE UNIQUE INDEX IF NOT EXISTS "IssuedLicense_operationId_key" ON "IssuedLicense"("operationId");
CREATE UNIQUE INDEX IF NOT EXISTS "IssuedLicense_installationRef_issuedAt_key" ON "IssuedLicense"("installationRef", "issuedAt");
CREATE INDEX IF NOT EXISTS "IssuedLicense_supportUntil_idx" ON "IssuedLicense"("supportUntil");

-- RLS + permisos del rol de empresa (idéntico en las cuatro tablas).
DO $$ DECLARE t text; BEGIN
 FOREACH t IN ARRAY ARRAY['LicenseSigningKey', 'LicenseCustomer', 'LicenseInstallation', 'IssuedLicense'] LOOP
  EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
  EXECUTE format('DROP POLICY IF EXISTS tenant_isolation ON %I', t);
  EXECUTE format('CREATE POLICY tenant_isolation ON %I FOR SELECT TO nexora_tenant_runtime USING ("tenantId" = nullif(current_setting(''app.tenant_id'', true), '''')::uuid AND "tenantId" <> ''00000000-0000-0000-0000-000000000000''::uuid)', t);
  EXECUTE format('REVOKE ALL ON %I FROM nexora_tenant_runtime', t);
  EXECUTE format('GRANT SELECT ON %I TO nexora_tenant_runtime', t);
 END LOOP;
END $$;

-- IssuedLicense es SÓLO INSERCIÓN para todos, incluso el dueño de la tabla (patrón de PlatformPayment).
CREATE OR REPLACE FUNCTION nexora_issued_license_immutable() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'El registro de licencias emitidas es inmutable.' USING ERRCODE = '42501';
END $$ LANGUAGE plpgsql;
DROP TRIGGER IF EXISTS issued_license_immutable ON "IssuedLicense";
CREATE TRIGGER issued_license_immutable BEFORE UPDATE OR DELETE ON "IssuedLicense"
  FOR EACH ROW EXECUTE FUNCTION nexora_issued_license_immutable();
-- TRUNCATE de una base vacía (restaurar un respaldo en una base nueva) sigue permitido.
CREATE OR REPLACE FUNCTION nexora_issued_license_no_truncate() RETURNS trigger AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM "IssuedLicense") THEN
    RAISE EXCEPTION 'El registro de licencias emitidas es inmutable.' USING ERRCODE = '42501';
  END IF;
  RETURN NULL;
END $$ LANGUAGE plpgsql;
DROP TRIGGER IF EXISTS issued_license_no_truncate ON "IssuedLicense";
CREATE TRIGGER issued_license_no_truncate BEFORE TRUNCATE ON "IssuedLicense"
  FOR EACH STATEMENT EXECUTE FUNCTION nexora_issued_license_no_truncate();
