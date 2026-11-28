-- Licencias del instalado, PASOS 2 a 4 (docs/producto/DECISIONES_LICENCIAS_28NOV.md, decisión 2):
-- plazo de prueba de 7 días. Aditiva e idempotente: sólo CREATE ... IF NOT EXISTS, sin FK a
-- "Tenant" y sin tocar tablas existentes. Mismas reglas RLS que LICENCIAS_PASO1.md.
--
-- LicenseTrialRegistry: registro CENTRAL (tabla de plataforma, tenantId = centinela, como las
--   cuatro del paso 1). Una fila por equipo (deviceHash): reinstalar en el mismo equipo no
--   reinicia el plazo. No lleva tokens, claves ni licencias.
-- LocalTrialStart: copia EN LA BASE del inicio de la prueba de la instalación local (la otra copia
--   vive en un archivo fuera de la base). tenantId = la empresa de la instalación; el rol de
--   empresa sólo puede leerla (no puede reiniciar su propia prueba).

CREATE TABLE IF NOT EXISTS "LicenseTrialRegistry" (
  "id" uuid PRIMARY KEY,
  "tenantId" uuid NOT NULL CONSTRAINT "LicenseTrialRegistry_platform_scope" CHECK ("tenantId" = '00000000-0000-0000-0000-000000000000'::uuid),
  "deviceHash" text NOT NULL CHECK ("deviceHash" ~ '^[0-9a-f]{64}$'),
  "installationId" text NOT NULL CHECK (length(btrim("installationId")) BETWEEN 1 AND 200),
  "firstSeenAt" timestamp(3) NOT NULL,
  "lastSeenAt" timestamp(3) NOT NULL,
  "contacts" integer NOT NULL DEFAULT 1 CHECK ("contacts" >= 1),
  CONSTRAINT "LicenseTrialRegistry_seen_order" CHECK ("lastSeenAt" >= "firstSeenAt")
);
CREATE UNIQUE INDEX IF NOT EXISTS "LicenseTrialRegistry_deviceHash_key" ON "LicenseTrialRegistry"("deviceHash");

CREATE TABLE IF NOT EXISTS "LocalTrialStart" (
  "tenantId" uuid PRIMARY KEY,
  "installationId" text NOT NULL CHECK (length(btrim("installationId")) BETWEEN 1 AND 200),
  "startedAt" timestamp(3) NOT NULL,
  "createdAt" timestamp(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);

DO $$ DECLARE t text; BEGIN
 FOREACH t IN ARRAY ARRAY['LicenseTrialRegistry', 'LocalTrialStart'] LOOP
  EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
  EXECUTE format('DROP POLICY IF EXISTS tenant_isolation ON %I', t);
  EXECUTE format('CREATE POLICY tenant_isolation ON %I FOR SELECT TO nexora_tenant_runtime USING ("tenantId" = nullif(current_setting(''app.tenant_id'', true), '''')::uuid AND "tenantId" <> ''00000000-0000-0000-0000-000000000000''::uuid)', t);
  EXECUTE format('REVOKE ALL ON %I FROM nexora_tenant_runtime', t);
  EXECUTE format('GRANT SELECT ON %I TO nexora_tenant_runtime', t);
 END LOOP;
END $$;
