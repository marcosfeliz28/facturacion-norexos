import { execFile } from "node:child_process";
import { readFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { createRequire } from "node:module";
import { promisify } from "node:util";
import { randomUUID } from "node:crypto";
import { expect, it } from "vitest";
import { database } from "./setup/product-pg-app";

const root = resolve(import.meta.dirname, "..");
const prismaDir = join(root, "apps/api/prisma");
const migrationFile = join(prismaDir, "migrations/202611280002_licencias_pasos2_a_4/migration.sql");
const apiRequire = createRequire(join(root, "apps/api/package.json"));
const prismaCli = apiRequire.resolve("prisma/build/index.js");
const { PrismaClient } = apiRequire("@prisma/client");
const run = promisify(execFile);
const PLATFORM = "00000000-0000-0000-0000-000000000000";

/** Separa el SQL en sentencias respetando los bloques $$ ... $$ y quitando los comentarios de línea. */
function statements(sql: string) {
  const out: string[] = [];
  let current = "";
  let inDollar = false;
  for (const line of sql.split("\n")) {
    if (!inDollar && /^\s*--/.test(line)) continue;
    current += line + "\n";
    if ((line.match(/\$\$/g) ?? []).length % 2 === 1) inDollar = !inDollar;
    if (!inDollar && line.trimEnd().endsWith(";")) {
      out.push(current.trim());
      current = "";
    }
  }
  if (current.trim()) out.push(current.trim());
  return out;
}

it("licencias pasos 2 a 4: migración aditiva e idempotente, RLS y sin deriva con schema.prisma", async () => {
  const sql = await readFile(migrationFile, "utf8");
  expect(sql).not.toMatch(/\bREFERENCES\s+"Tenant"/i);
  expect(sql).not.toMatch(/DROP\s+TABLE|\bTRUNCATE\s+"|\bINSERT\b|\bUPDATE\s+"|\bDELETE\s+FROM/i);
  expect((sql.match(/CREATE TABLE/g) ?? []).length).toBe((sql.match(/CREATE TABLE IF NOT EXISTS/g) ?? []).length);

  const pg = await database("nexora_lic24_migracion");
  const prisma = new PrismaClient({ datasources: { db: { url: pg.url } } });
  const q = (statement: string, ...params: unknown[]) => prisma.$queryRawUnsafe(statement, ...params) as Promise<any[]>;
  try {
    const migrated = await run(process.execPath, [prismaCli, "migrate", "deploy", "--schema", join(prismaDir, "schema.prisma")],
      { cwd: root, env: { ...process.env, DATABASE_URL: pg.url }, timeout: 120000 });
    expect(migrated.stdout).toContain("202611280002_licencias_pasos2_a_4");

    // Idempotencia: el texto se reejecuta dos veces sobre la base ya migrada sin error ni cambios.
    const snapshot = async () => JSON.stringify([
      await q(`SELECT table_name, column_name, data_type, is_nullable, column_default FROM information_schema.columns WHERE table_schema='public' ORDER BY 1,2`),
      await q(`SELECT conrelid::regclass::text AS t, conname, pg_get_constraintdef(oid) AS d FROM pg_constraint WHERE connamespace='public'::regnamespace ORDER BY 1,2`),
      await q(`SELECT tablename, policyname, cmd, roles, qual FROM pg_policies ORDER BY 1,2`),
      await q(`SELECT indexname, indexdef FROM pg_indexes WHERE schemaname='public' ORDER BY 1`),
    ]);
    expect(statements(sql)).toHaveLength(4); // 2 tablas, 1 índice y el bloque DO de RLS
    const before = await snapshot();
    // Sin depender de psql: el texto se ejecuta sentencia por sentencia con el mismo cliente.
    for (let i = 0; i < 2; i++) for (const statement of statements(sql)) await prisma.$executeRawUnsafe(statement);
    expect(await snapshot()).toBe(before);

    const drift = await run(process.execPath, [prismaCli, "migrate", "diff", "--from-url", pg.url, "--to-schema-datamodel", join(prismaDir, "schema.prisma"), "--script"],
      { cwd: root, env: { ...process.env, DATABASE_URL: pg.url }, timeout: 120000 });
    expect(drift.stdout.split("\n").filter((l) => /LicenseTrialRegistry|LocalTrialStart/.test(l)), drift.stdout).toEqual([]);

    for (const table of ["LicenseTrialRegistry", "LocalTrialStart"]) {
      expect((await q(`SELECT relrowsecurity FROM pg_class WHERE oid=$1::regclass`, `public."${table}"`))[0].relrowsecurity, table).toBe(true);
      expect((await q(`SELECT cmd FROM pg_policies WHERE tablename=$1 AND policyname='tenant_isolation'`, table)), table).toEqual([{ cmd: "SELECT" }]);
      expect((await q(`SELECT privilege_type FROM information_schema.role_table_grants WHERE table_name=$1 AND grantee='nexora_tenant_runtime' ORDER BY 1`, table)), table).toEqual([{ privilege_type: "SELECT" }]);
      expect((await q(`SELECT column_default FROM information_schema.columns WHERE table_name=$1 AND column_name='tenantId'`, table))[0].column_default, table).toBeNull();
    }
    // El registro central sólo acepta el centinela y una huella de 64 hex, y lastSeenAt no puede ir antes de firstSeenAt.
    const insert = (tenant: string, device: string, first = "2026-12-01T00:00:00Z", last = "2026-12-01T00:00:00Z") =>
      q(`INSERT INTO "LicenseTrialRegistry"(id,"tenantId","deviceHash","installationId","firstSeenAt","lastSeenAt") VALUES ($1::uuid,$2::uuid,$3,'inst',$4::timestamp,$5::timestamp)`, randomUUID(), tenant, device, first, last);
    await expect(insert("00000000-0000-0000-0000-000000000001", "a".repeat(64))).rejects.toThrow(/platform_scope|check/i);
    await expect(insert(PLATFORM, "corto")).rejects.toThrow(/check/i);
    await expect(insert(PLATFORM, "b".repeat(64), "2026-12-02T00:00:00Z", "2026-12-01T00:00:00Z")).rejects.toThrow(/check/i);
    await insert(PLATFORM, "a".repeat(64));
    await expect(insert(PLATFORM, "a".repeat(64))).rejects.toThrow(/23505|already exists/i);

    // La copia local de la prueba: el rol de empresa sólo ve la de su propia empresa y no puede escribir.
    const tenantA = randomUUID(), tenantB = randomUUID();
    await q(`INSERT INTO "LocalTrialStart"("tenantId","installationId","startedAt") VALUES ($1::uuid,'inst-a','2026-12-01T00:00:00Z'::timestamp)`, tenantA);
    const asTenant = (tenant: string, statement: string) => prisma.$transaction(async (tx: any) => {
      await tx.$executeRawUnsafe(`SET LOCAL ROLE nexora_tenant_runtime`);
      await tx.$executeRawUnsafe(`SELECT set_config('app.tenant_id', '${tenant}', true)`);
      return tx.$queryRawUnsafe(statement);
    });
    expect(await asTenant(tenantA, `SELECT "installationId" FROM "LocalTrialStart"`)).toEqual([{ installationId: "inst-a" }]);
    expect(await asTenant(tenantB, `SELECT "installationId" FROM "LocalTrialStart"`)).toEqual([]);
    await expect(asTenant(tenantA, `UPDATE "LocalTrialStart" SET "startedAt" = now()`)).rejects.toThrow(/permission denied/i);
    await expect(asTenant(tenantA, `DELETE FROM "LocalTrialStart"`)).rejects.toThrow(/permission denied/i);
    expect(await asTenant(PLATFORM, `SELECT count(*)::int AS n FROM "LicenseTrialRegistry"`)).toEqual([{ n: 0 }]);
  } finally {
    await prisma.$disconnect().catch(() => undefined);
    await pg.stop();
  }
}, 240_000);
