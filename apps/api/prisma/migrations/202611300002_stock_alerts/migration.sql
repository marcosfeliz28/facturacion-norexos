-- Avisos de reposición de la tienda (docs/tienda/AVISOS_REPOSICION.md).
-- ADITIVA: dos tablas nuevas, sin tocar ninguna existente; se puede correr
-- dos veces. Sin datos: nacen vacías y la función está apagada por defecto
-- (STOCK_ALERTS_ENABLED).
--
-- Regla del repo: toda tabla nueva lleva "tenantId" y RLS. Esta línea de la
-- base (tienda) no tiene tabla "Tenant", así que "tenantId" es un uuid sin
-- llave foránea (sin valor por defecto: el servidor siempre lo fija) y la MISMA política que la rama
-- producto-nexora ("app.tenant_id" por transacción, rol nexora_tenant_runtime).
-- El servidor lo fija desde STOCK_ALERT_TENANT_ID; el cliente jamás lo envía.

-- Rol de ejecución con RLS (mismo nombre que producto-nexora). Si el usuario de
-- la base no puede crear roles, se omite sin romper la migración: la política
-- sigue vigente para todo rol que no sea el dueño de la tabla.
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'nexora_tenant_runtime') THEN
    CREATE ROLE nexora_tenant_runtime NOLOGIN;
  END IF;
EXCEPTION WHEN insufficient_privilege THEN
  RAISE NOTICE 'No se pudo crear nexora_tenant_runtime; RLS queda activa sin ese rol.';
END $$;

DO $$ BEGIN
  BEGIN
    EXECUTE 'GRANT nexora_tenant_runtime TO CURRENT_USER';
  EXCEPTION WHEN insufficient_privilege OR invalid_grant_operation THEN
    RAISE NOTICE 'No se pudo conceder nexora_tenant_runtime a CURRENT_USER.';
  END;
END $$;

-- Solicitudes «Avísame cuando llegue». Una por (tenant, correo, variante).
CREATE TABLE IF NOT EXISTS "StockAlertRequest" (
  "id" uuid NOT NULL,
  "tenantId" uuid NOT NULL,
  "email" text NOT NULL,
  "productId" uuid NOT NULL,
  "variantId" uuid NOT NULL,
  -- pendiente (sin confirmar) | confirmado | enviado | baja
  "status" text NOT NULL DEFAULT 'pendiente',
  "consentAt" timestamp(3) NOT NULL,
  "consentVersion" text NOT NULL DEFAULT 'v1',
  "confirmToken" text NOT NULL,
  "unsubscribeToken" text NOT NULL,
  -- Se incrementa cada vez que la solicitud se rearma (nueva confirmación o
  -- nuevo ciclo de espera); con la clave única de aviso evita duplicados.
  "cycle" integer NOT NULL DEFAULT 1,
  "confirmSentAt" timestamp(3),
  "confirmedAt" timestamp(3),
  "sentAt" timestamp(3),
  "unsubscribedAt" timestamp(3),
  "createdAt" timestamp(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" timestamp(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "StockAlertRequest_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "StockAlertRequest_status_check" CHECK ("status" IN ('pendiente', 'confirmado', 'enviado', 'baja'))
);
CREATE UNIQUE INDEX IF NOT EXISTS "StockAlertRequest_tenant_email_variant_key" ON "StockAlertRequest" ("tenantId", "email", "variantId");
CREATE UNIQUE INDEX IF NOT EXISTS "StockAlertRequest_confirmToken_key" ON "StockAlertRequest" ("confirmToken");
CREATE UNIQUE INDEX IF NOT EXISTS "StockAlertRequest_unsubscribeToken_key" ON "StockAlertRequest" ("unsubscribeToken");
CREATE INDEX IF NOT EXISTS "StockAlertRequest_tenantId_idx" ON "StockAlertRequest" ("tenantId");
CREATE INDEX IF NOT EXISTS "StockAlertRequest_variant_status_idx" ON "StockAlertRequest" ("variantId", "status");

-- Cola de salida (outbox): lo que se va a enviar o se guardó sin enviar.
CREATE TABLE IF NOT EXISTS "StockAlertNotice" (
  "id" uuid NOT NULL,
  "tenantId" uuid NOT NULL,
  "requestId" uuid NOT NULL,
  -- confirm (doble confirmación) | restock (la mercancía llegó)
  "kind" text NOT NULL,
  "cycle" integer NOT NULL DEFAULT 1,
  "toEmail" text NOT NULL,
  "subject" text NOT NULL,
  "body" text NOT NULL,
  "unsubscribeUrl" text,
  -- queued | sent | failed | expired | cancelled
  "status" text NOT NULL DEFAULT 'queued',
  "attempts" integer NOT NULL DEFAULT 0,
  "nextAttemptAt" timestamp(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "lastError" text,
  "createdAt" timestamp(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "sentAt" timestamp(3),
  CONSTRAINT "StockAlertNotice_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "StockAlertNotice_kind_check" CHECK ("kind" IN ('confirm', 'restock')),
  CONSTRAINT "StockAlertNotice_status_check" CHECK ("status" IN ('queued', 'sent', 'failed', 'expired', 'cancelled'))
);
-- Un solo aviso de cada tipo por solicitud y ciclo: nunca se duplica.
CREATE UNIQUE INDEX IF NOT EXISTS "StockAlertNotice_request_kind_cycle_key" ON "StockAlertNotice" ("requestId", "kind", "cycle");
CREATE INDEX IF NOT EXISTS "StockAlertNotice_tenantId_idx" ON "StockAlertNotice" ("tenantId");
CREATE INDEX IF NOT EXISTS "StockAlertNotice_status_next_idx" ON "StockAlertNotice" ("status", "nextAttemptAt");

-- Un aviso pertenece a su solicitud: se borra con ella (baja de cliente).
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'StockAlertNotice_requestId_fkey') THEN
    ALTER TABLE "StockAlertNotice" ADD CONSTRAINT "StockAlertNotice_requestId_fkey"
      FOREIGN KEY ("requestId") REFERENCES "StockAlertRequest"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $$;

-- RLS: solo se ven y se escriben filas del tenant fijado en la transacción
-- (set_config('app.tenant_id', ..., true)). Sin él, la política no deja pasar nada
-- a ningún rol que no sea el dueño de la tabla. Las políticas se crean solo si
-- faltan (sin DROP: repetir la migración no toca lo que ya está).
ALTER TABLE "StockAlertRequest" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "StockAlertNotice" ENABLE ROW LEVEL SECURITY;
DO $$ DECLARE t text; BEGIN
  FOREACH t IN ARRAY ARRAY['StockAlertRequest', 'StockAlertNotice'] LOOP
    IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = t AND policyname = 'tenant_isolation') THEN
      EXECUTE format('CREATE POLICY tenant_isolation ON %I USING ("tenantId" = nullif(current_setting(''app.tenant_id'', true), '''')::uuid) WITH CHECK ("tenantId" = nullif(current_setting(''app.tenant_id'', true), '''')::uuid)', t);
    END IF;
  END LOOP;
END $$;

DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'nexora_tenant_runtime') THEN
    GRANT USAGE ON SCHEMA public TO nexora_tenant_runtime;
    GRANT SELECT, INSERT, UPDATE, DELETE ON "StockAlertRequest" TO nexora_tenant_runtime;
    GRANT SELECT, INSERT, UPDATE, DELETE ON "StockAlertNotice" TO nexora_tenant_runtime;
  END IF;
EXCEPTION WHEN insufficient_privilege THEN
  RAISE NOTICE 'No se pudieron conceder permisos a nexora_tenant_runtime.';
END $$;
