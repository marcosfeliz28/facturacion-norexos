# Licencias, paso 1: tablas y claves de confianza (28-nov-2026)

Alcance: solo el paso 1 de `DISENO_SERVIDOR_LICENCIAS.md` §5.2. Sin emisión, endpoints, panel ni cliente.

## Respuesta a la pregunta abierta: ¿el entorno exige RLS por empresa en tablas nuevas?

**Sí, sin lista de excepciones de plataforma.** Tres compuertas lo hacen cumplir, todas con `Tenant` como única excepción:

1. `tests/product-tenants-postgres.test.ts`: toda tabla pública debe tener `relrowsecurity` y columna `tenantId`; las tablas nuevas, `tenantId` sin default (falla cerrado). Cuenta tablas exactas: 78 antes de este paso, 82 ahora. La cifra de «58» corresponde a las tablas anteriores a `tenantId` en `docs/auditoria/RLS_POR_MIGRACION.md`; la matriz viva es esta.
2. `exportModels()` y `validateTables()` de `tenant-export.ts`: lanzan error si un modelo no tiene `tenantId` o una tabla no tiene RLS, y leen todas las tablas con el rol `nexora_tenant_runtime` (necesita `GRANT SELECT`).
3. `inventory()` de `tenant-backup.ts`: igual, y exige que Prisma y la base coincidan columna por columna. Además `baja.ts` (`GLOBALES`) y `tenant-purge.ts` (`PURGE_KEEP`) clasifican cada tabla.

**Cómo se cumple.** Las 4 tablas llevan `tenantId` = centinela de plataforma `00000000-0000-0000-0000-000000000000` (CHECK; nunca es una empresa), RLS activo, política `tenant_isolation` solo `SELECT` que además excluye el centinela, `REVOKE ALL` + `GRANT SELECT` al rol de empresa (patrón de `PlatformPayment`). Una empresa de la nube no ve ninguna fila. Se añadieron a `GLOBALES` y `PURGE_KEEP`.

**Cambio frente al diseño, con motivo.** El UUID del cliente instalado no puede ir en `tenantId`: `DEFAULT_TENANT` del cliente es la empresa demo (`…0001`) y export, respaldo y purga lo tratarían como suyo. Va en `LicenseCustomer.customerTenantId` (único). `IssuedLicense.installationId` pasa a `installationRef` (FK a `LicenseInstallation.id`, RESTRICT) para no confundirlo con el texto `installationId`.

## Qué se agregó

- `apps/api/prisma/migrations/202611280001_licencias_paso1/migration.sql`: `CREATE ... IF NOT EXISTS`, sin FK a `Tenant`, sin tocar tablas existentes; CHECK de formato (huellas 64 hex, límites 1..1000, estados, `revocacion` exige motivo, la PEM no puede ser privada).
- Modelos Prisma `LicenseSigningKey`, `LicenseCustomer`, `LicenseInstallation`, `IssuedLicense`.
- **`IssuedLicense` solo inserción**: trigger de fila que rechaza UPDATE y DELETE (error `42501`, también al dueño de la tabla) y de TRUNCATE si hay filas (se permite vacía, para restaurar). Padres con RESTRICT.
- `apps/api/src/license-trust-keys.ts`: carga `LICENSE_TRUSTED_PUBLIC_KEYS` (JSON `{kid: PEM público}`), solo Ed25519 públicas; rechaza PEM privada, mezcladas o con más de un bloque, kid inválido y claves repetidas; los errores nunca imprimen la clave; huella = sha256 del SPKI (igual a `huellaClaveEmisora`). No usa `LICENSE_SIGNING_KEY_<kid>`: ese nombre del diseño era de la privada, que vive solo en el servicio de firma.

## Pruebas

`tests/license-trust-keys.test.ts` y `tests/licencias-paso1-postgres.test.ts` (migración limpia e idempotente x2 con foto de columnas, restricciones, políticas y triggers; sin deriva con `schema.prisma`; UPDATE/DELETE/TRUNCATE rechazados; rol de empresa sin acceso). Se actualizó el conteo de `product-tenants-postgres` (82). Los tests `*-postgres` fallan como root: correr como usuario sin privilegios.

## Pendiente o sin verificar

- Los `.ps1` de `instalador/tests` no se corrieron (Linux); no listan estas tablas, pero el instalador aplicará la migración.
- Una empresa de la nube no debería poder fijar `app.tenant_id` al centinela; la política lo excluye igualmente.
- Respaldo de estas 4 tablas de plataforma: no entran en el respaldo por empresa; falta decidir el respaldo propio de la base de plataforma (paso 2 o infraestructura).
- El plazo de 7 días gratis (decisión del 28-nov) es del paso 4.
