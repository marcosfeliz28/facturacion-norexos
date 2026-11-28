import { execFile } from "node:child_process";
import { createServer } from "node:net";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { createRequire } from "node:module";
import { promisify } from "node:util";
import { randomUUID } from "node:crypto";
import EmbeddedPostgres from "embedded-postgres";
import { expect, it } from "vitest";

const root = resolve(import.meta.dirname, "..");
const prismaDir = join(root, "apps/api/prisma");
const migrationFile = join(prismaDir, "migrations/202611280001_licencias_paso1/migration.sql");
const apiRequire = createRequire(join(root, "apps/api/package.json"));
const prismaCli = apiRequire.resolve("prisma/build/index.js");
const { PrismaClient } = apiRequire("@prisma/client");
const run = promisify(execFile);
const PLATFORM = "00000000-0000-0000-0000-000000000000";
const hex = (c: string) => c.repeat(64);

async function freePort() {
  const server = createServer();
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("Sin puerto");
  await new Promise<void>((done) => server.close(() => done()));
  return address.port;
}

it("licencias paso 1: migración aditiva e idempotente, RLS de plataforma e IssuedLicense sólo inserción", async () => {
  const sql = await readFile(migrationFile, "utf8");
  // Aditiva por texto: sólo crea; nada de DROP TABLE/ALTER sobre tablas existentes ni FK a Tenant.
  expect(sql).not.toMatch(/\bREFERENCES\s+"Tenant"/i);
  expect(sql).not.toMatch(/DROP\s+TABLE|\bTRUNCATE\s+"|\bINSERT\b|\bUPDATE\s+"|\bDELETE\s+FROM/i);
  expect(sql).not.toMatch(/ALTER\s+TABLE\s+(?!%I)/i); // el único ALTER es el de las 4 tablas nuevas, por format(%I)
  expect(sql).not.toMatch(/BEGIN [A-Z ]*PRIVATE KEY-----\n/);
  expect((sql.match(/CREATE TABLE/g) ?? []).length).toBe((sql.match(/CREATE TABLE IF NOT EXISTS/g) ?? []).length);

  const dataDir = await mkdtemp(join(tmpdir(), "nexora-lic1-db-"));
  const port = await freePort();
  const db = new EmbeddedPostgres({
    databaseDir: dataDir, user: "lic_test", password: "lic_test_only", port, persistent: false,
    authMethod: "scram-sha-256", initdbFlags: ["--encoding=UTF8", "--locale=C"],
    postgresFlags: ["-c", "listen_addresses=127.0.0.1", "-c", "timezone=UTC"],
    onLog: () => undefined, onError: () => undefined,
  });
  let client: any;
  let prisma: any;
  try {
    await db.initialise();
    await db.start();
    await db.createDatabase("lic_qa");
    const url = `postgresql://lic_test:lic_test_only@127.0.0.1:${port}/lic_qa`;
    const migrated = await run(process.execPath, [prismaCli, "migrate", "deploy", "--schema", join(prismaDir, "schema.prisma")],
      { cwd: root, env: { ...process.env, DATABASE_URL: url }, timeout: 120000 });
    expect(migrated.stdout).toContain("202611280001_licencias_paso1");
    client = db.getPgClient("lic_qa", "127.0.0.1");
    await client.connect();

    // Idempotencia: el texto de la migración se reejecuta sobre la base ya migrada, dos veces, sin error ni cambios.
    const snapshot = async () => JSON.stringify([
      (await client.query(`SELECT table_name, column_name, data_type, is_nullable, column_default FROM information_schema.columns WHERE table_schema='public' ORDER BY 1,2`)).rows,
      (await client.query(`SELECT conrelid::regclass::text AS t, conname, pg_get_constraintdef(oid) AS d FROM pg_constraint WHERE connamespace='public'::regnamespace ORDER BY 1,2`)).rows,
      (await client.query(`SELECT tablename, policyname, cmd, roles, qual FROM pg_policies ORDER BY 1,2`)).rows,
      (await client.query(`SELECT tgname, tgrelid::regclass::text AS t FROM pg_trigger WHERE NOT tgisinternal ORDER BY 1,2`)).rows,
    ]);
    const before = await snapshot();
    await client.query(sql);
    await client.query(sql);
    expect(await snapshot()).toBe(before);

    // Sin deriva entre las migraciones y schema.prisma.
    const drift = await run(process.execPath, [prismaCli, "migrate", "diff", "--from-url", url, "--to-schema-datamodel", join(prismaDir, "schema.prisma"), "--script"],
      { cwd: root, env: { ...process.env, DATABASE_URL: url }, timeout: 120000 });
    const licenseDrift = drift.stdout.split("\n").filter((l) => /License|IssuedLicense/.test(l));
    expect(licenseDrift, drift.stdout).toEqual([]);

    // RLS: las cuatro tablas, política sólo SELECT, rol de empresa sólo lee y no ve nada.
    const names = ["LicenseSigningKey", "LicenseCustomer", "LicenseInstallation", "IssuedLicense"];
    for (const t of names) {
      expect((await client.query(`SELECT relrowsecurity FROM pg_class WHERE oid=$1::regclass`, [`public."${t}"`])).rows[0].relrowsecurity, t).toBe(true);
      expect((await client.query(`SELECT cmd FROM pg_policies WHERE tablename=$1 AND policyname='tenant_isolation'`, [t])).rows, t).toEqual([{ cmd: "SELECT" }]);
      const grants = (await client.query(`SELECT privilege_type FROM information_schema.role_table_grants WHERE table_name=$1 AND grantee='nexora_tenant_runtime' ORDER BY 1`, [t])).rows;
      expect(grants, t).toEqual([{ privilege_type: "SELECT" }]);
      const col = (await client.query(`SELECT column_default FROM information_schema.columns WHERE table_name=$1 AND column_name='tenantId'`, [t])).rows[0];
      expect(col.column_default, t).toBeNull();
    }

    // Datos válidos.
    const kid = "k-prueba-1";
    const customer = randomUUID(), inst = randomUUID(), customerTenant = randomUUID();
    const pem = "-----BEGIN PUBLIC KEY-----\nMCowBQYDK2VwAyEAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=\n-----END PUBLIC KEY-----";
    await client.query(`INSERT INTO "LicenseSigningKey"(kid,"tenantId","publicKeyPem",fingerprint) VALUES ($1,$2,$3,$4)`, [kid, PLATFORM, pem, hex("a")]);
    await client.query(`INSERT INTO "LicenseCustomer"(id,"tenantId","customerTenantId",name) VALUES ($1,$2,$3,'Cliente Uno')`, [customer, PLATFORM, customerTenant]);
    await client.query(`INSERT INTO "LicenseInstallation"(id,"tenantId","customerId","installationId","deviceHash","renewTokenHash") VALUES ($1,$2,$3,'inst-1',$4,$5)`, [inst, PLATFORM, customer, hex("b"), hex("c")]);
    const issued = async (over: Record<string, unknown> = {}) => {
      const v = { id: randomUUID(), tenantId: PLATFORM, ref: inst, kid, issuedAt: "2026-11-28T10:00:00.000Z", support: "2027-11-28T10:00:00.000Z",
        b: 1, x: 2, u: 5, status: "active", op: "emision", opid: randomUUID(), operator: "marcos", reason: null, sha: hex("d"), ...over };
      return client.query(
        `INSERT INTO "IssuedLicense"(id,"tenantId","installationRef",kid,"issuedAt","supportUntil",branches,boxes,users,status,operation,"operationId",operator,reason,sha256) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15)`,
        [v.id, v.tenantId, v.ref, v.kid, v.issuedAt, v.support, v.b, v.x, v.u, v.status, v.op, v.opid, v.operator, v.reason, v.sha]).then(() => v);
    };
    const first = await issued();

    // IssuedLicense: sólo inserción, también para el dueño de la tabla.
    await expect(client.query(`UPDATE "IssuedLicense" SET boxes=99 WHERE id=$1`, [first.id])).rejects.toMatchObject({ code: "42501" });
    await expect(client.query(`UPDATE "IssuedLicense" SET boxes=boxes`)).rejects.toMatchObject({ code: "42501" });
    await expect(client.query(`DELETE FROM "IssuedLicense" WHERE id=$1`, [first.id])).rejects.toMatchObject({ code: "42501" });
    await expect(client.query(`DELETE FROM "IssuedLicense"`)).rejects.toMatchObject({ code: "42501" });
    await expect(client.query(`TRUNCATE "IssuedLicense"`)).rejects.toMatchObject({ code: "42501" });
    // El padre no se puede borrar ni cambiar de id con licencias emitidas (RESTRICT).
    await expect(client.query(`DELETE FROM "LicenseInstallation" WHERE id=$1`, [inst])).rejects.toMatchObject({ code: "23001" });
    await expect(client.query(`UPDATE "LicenseSigningKey" SET kid='otro' WHERE kid=$1`, [kid])).rejects.toMatchObject({ code: "23001" });
    expect((await client.query(`SELECT boxes FROM "IssuedLicense" WHERE id=$1`, [first.id])).rows).toEqual([{ boxes: 2 }]);
    // La clave sí puede pasar a retirada (no es la tabla inmutable).
    await client.query(`UPDATE "LicenseSigningKey" SET state='retired', "retiredAt"=now() WHERE kid=$1`, [kid]);

    // Restricciones de datos.
    await expect(issued({ operationId: undefined, opid: first.opid })).rejects.toMatchObject({ code: "23505" }); // idempotencia
    await expect(issued({ opid: randomUUID() })).rejects.toMatchObject({ code: "23505" }); // mismo issuedAt, misma instalación
    await expect(issued({ opid: randomUUID(), issuedAt: "2026-11-29T10:00:00.000Z", tenantId: "00000000-0000-0000-0000-000000000001" })).rejects.toMatchObject({ code: "23514" });
    await expect(issued({ opid: randomUUID(), issuedAt: "2026-11-29T10:00:00.000Z", status: "pending" })).rejects.toMatchObject({ code: "23514" });
    await expect(issued({ opid: randomUUID(), issuedAt: "2026-11-29T10:00:00.000Z", x: 0 })).rejects.toMatchObject({ code: "23514" });
    await expect(issued({ opid: randomUUID(), issuedAt: "2026-11-29T10:00:00.000Z", op: "revocacion", status: "revoked" })).rejects.toMatchObject({ code: "23514" }); // sin motivo
    await expect(issued({ opid: randomUUID(), issuedAt: "2026-11-29T10:00:00.000Z", kid: "no-existe" })).rejects.toMatchObject({ code: "23503" });
    await issued({ opid: randomUUID(), issuedAt: "2026-11-29T10:00:00.000Z", op: "revocacion", status: "revoked", reason: "equipo clonado" });
    await expect(client.query(`UPDATE "LicenseSigningKey" SET "publicKeyPem"='-----BEGIN PRIVATE KEY-----\nxx\n-----END PRIVATE KEY-----' WHERE kid=$1`, [kid])).rejects.toMatchObject({ code: "23514" });
    await expect(client.query(`UPDATE "LicenseInstallation" SET "renewTokenHash"='token-en-claro' WHERE id=$1`, [inst])).rejects.toMatchObject({ code: "23514" });

    // El rol de empresa no ve ni escribe nada, ni siquiera con un tenant_id que coincida con el del cliente instalado.
    const asTenant = async (tenant: string, statement: string) => {
      await client.query("BEGIN");
      try {
        await client.query("SET LOCAL ROLE nexora_tenant_runtime");
        await client.query("SELECT set_config('app.tenant_id', $1, true)", [tenant]);
        const r = await client.query(statement);
        await client.query("COMMIT");
        return r;
      } catch (e) { await client.query("ROLLBACK"); throw e; }
    };
    for (const tenant of ["00000000-0000-0000-0000-000000000001", customerTenant, PLATFORM])
      for (const t of names) expect((await asTenant(tenant, `SELECT * FROM "${t}"`)).rows, `${t}/${tenant}`).toEqual([]);
    for (const t of names) await expect(asTenant(customerTenant, `DELETE FROM "${t}"`)).rejects.toMatchObject({ code: "42501" });
    await expect(asTenant(customerTenant, `INSERT INTO "LicenseCustomer"(id,"tenantId","customerTenantId",name) VALUES ('${randomUUID()}','${customerTenant}','${randomUUID()}','x')`)).rejects.toMatchObject({ code: "42501" });

    // Prisma Client (el de la API) ve las mismas tablas y respeta la inmutabilidad.
    prisma = new PrismaClient({ datasourceUrl: url });
    expect(await prisma.issuedLicense.count()).toBe(2);
    await expect(prisma.issuedLicense.update({ where: { id: first.id }, data: { boxes: 50 } })).rejects.toThrow(/inmutable/);
    await expect(prisma.issuedLicense.deleteMany({})).rejects.toThrow(/inmutable/);
    const key = await prisma.licenseSigningKey.findUnique({ where: { kid }, include: { issued: true } });
    expect(key.state).toBe("retired");
    expect(key.issued).toHaveLength(2);

    // TRUNCATE sí se permite con la tabla vacía (restaurar un respaldo en una base nueva).
    await db.createDatabase("lic_vacia");
    const empty = `postgresql://lic_test:lic_test_only@127.0.0.1:${port}/lic_vacia`;
    await run(process.execPath, [prismaCli, "migrate", "deploy", "--schema", join(prismaDir, "schema.prisma")],
      { cwd: root, env: { ...process.env, DATABASE_URL: empty }, timeout: 120000 });
    const second = db.getPgClient("lic_vacia", "127.0.0.1");
    await second.connect();
    try { await second.query(`TRUNCATE "IssuedLicense"`); } finally { await second.end(); }
  } finally {
    await prisma?.$disconnect().catch(() => undefined);
    await client?.end().catch(() => undefined);
    await db.stop().catch(() => undefined);
    await rm(dataDir, { recursive: true, force: true });
  }
}, 180000);
