// N1-033 (21-dic-2026), PROPUESTA: restauración a una fecha anterior.
// Completa lo que product-tenant-backup-postgres.test.ts no cubre: copia SOLO
// de la base (equivalente a un pg_dump sin objetos) frente al archivo NXTB/2
// inclusivo, tomados en el mismo momento; luego A se sustituye por B y la cola
// borra A. Restaurar solo la base deja una referencia sin bytes; el NXTB/2 en
// una raíz vacía recupera A con su hash. Y un limpiador que corre durante la
// restauración no borra A. Datos inventados, base y raíz desechables.
import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdtemp, readdir, rm } from "node:fs/promises";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { promisify } from "node:util";
import { expect, it } from "vitest";
import { createTenantBackup, restoreTenantBackup } from "../apps/api/src/tenant-backup";
import { processTenantObjectDeletions } from "../apps/api/src/tenant-object-deletion";
import { tenantObjectStore } from "../apps/api/src/tenant-object-store";
import { database } from "./setup/product-pg-app";

const root = resolve(import.meta.dirname, "..");
const apiRequire = createRequire(join(root, "apps/api/package.json"));
const prismaCli = apiRequire.resolve("prisma/build/index.js");
const { PrismaClient } = apiRequire("@prisma/client");
const run = promisify(execFile);
const alpha = "21000000-0000-4000-8000-000000000001";
const keyA = "billing/21000000-0000-4000-8000-00000000000a";
const keyB = "billing/21000000-0000-4000-8000-00000000000b";
const bytesA = Buffer.from("comprobante A original (sintético)");
const bytesB = Buffer.from("comprobante B que sustituye a A (sintético)");
const sha = (b: Buffer) => createHash("sha256").update(b).digest("hex");
const passphrase = "5xS2qP9mR7vK4zN8cD1hL6uJ3wY0aT+2026";
const CONFIRM = "RESTORE_TO_DISPOSABLE_TEST_DATABASE" as const;

/** (b) Manifiesto: claves externas que la base referencia, en las 4 columnas. */
async function manifest(db: any, tenantId: string) {
  const rows = await db.$queryRawUnsafe(
    `SELECT "proofObjectKey" AS k FROM "BillingRequest" WHERE "tenantId"=$1::uuid AND "proofObjectKey" IS NOT NULL
     UNION SELECT "objectKey" FROM "InvoiceAttachment" WHERE "tenantId"=$1::uuid AND "objectKey" IS NOT NULL
     UNION SELECT substring("proofUrl" from '^object:v1:(payment/[0-9a-f-]{36}):') FROM "Payment" WHERE "tenantId"=$1::uuid AND "proofUrl" LIKE 'object:v1:%'
     UNION SELECT substring("proofUrl" from '^object:v1:(payment/[0-9a-f-]{36}):') FROM "PaymentProofEvidence" WHERE "tenantId"=$1::uuid AND "proofUrl" LIKE 'object:v1:%'
     ORDER BY 1`, tenantId) as { k: string }[];
  return rows.map((row) => row.k);
}
const has = (key: string) => tenantObjectStore().get(alpha, key).then(() => true, () => false);
const dangling = async (db: any) => {
  const out: string[] = [];
  for (const key of await manifest(db, alpha)) if (!(await has(key))) out.push(key);
  return out;
};

it("restauración histórica: solo base deja A sin bytes; NXTB/2 en raíz vacía lo recupera; la cola de esa base no lo borra; la de otra base sí (rojo documentado)", async () => {
  const directory = await mkdtemp(join(tmpdir(), "nexora-restauracion-historica-"));
  const previous = { tenancy: process.env.PRODUCT_TENANCY, objects: process.env.PRODUCT_OBJECT_STORE_DIR };
  process.env.PRODUCT_TENANCY = "required";
  const live = join(directory, "live-objects");
  const empty = join(directory, "restored-objects");
  process.env.PRODUCT_OBJECT_STORE_DIR = live;
  const pg = await database("restauracion_origen_test");
  const at = (name: string) => { const url = new URL(pg.url); url.pathname = "/" + name; return url.toString(); };
  const admin = new PrismaClient({ datasources: { db: { url: at("postgres") } } });
  const extra = ["restauracion_copia_test", "restauracion_solobase_test", "restauracion_nxtb_test"];
  const clients: any[] = [admin];
  const client = (name: string) => { const c = new PrismaClient({ datasources: { db: { url: at(name) } } }); clients.push(c); return c; };
  try {
    await run(process.execPath, [prismaCli, "migrate", "deploy", "--schema", join(root, "apps/api/prisma/schema.prisma")],
      { cwd: root, env: { ...process.env, DATABASE_URL: pg.url }, timeout: 120_000 });
    let source = client("restauracion_origen_test");

    // 1. Comprobante A con bytes y hash conocidos.
    await source.tenant.create({ data: { id: alpha, slug: "alpha-historica", name: "Empresa α", businessType: "retail" } });
    await tenantObjectStore().put(alpha, keyA, bytesA, "image/png");
    const request = await source.billingRequest.create({ data: {
      tenantId: alpha, plan: "basic", provider: "bank_transfer", amount: "100.00", proofObjectKey: keyA, proofMime: "image/png",
    } });

    // 2. Mismo momento, sin escrituras entre ambas: NXTB/2 inclusivo y copia SOLO de la base.
    const archive = join(directory, "alpha.nxtb");
    const counts = await createTenantBackup({ prisma: source, tenantId: alpha, target: archive, passphrase });
    expect(counts.BillingRequest).toBe(1);
    await source.$disconnect();
    clients.splice(clients.indexOf(source), 1);
    await admin.$executeRawUnsafe(`CREATE DATABASE "restauracion_copia_test" TEMPLATE "restauracion_origen_test"`);
    source = client("restauracion_origen_test");

    // 3. Se sustituye A por B; el disparador encola A y la limpieza lo borra.
    await tenantObjectStore().put(alpha, keyB, bytesB, "image/png");
    await source.billingRequest.update({ where: { id: request.id }, data: { proofObjectKey: keyB } });
    expect(await processTenantObjectDeletions(source, alpha, new Date(), keyA)).toBe(1);
    expect(await has(keyA)).toBe(false);
    expect(await dangling(source)).toEqual([]);

    // 4. (a) Restaurar SOLO la base: la referencia a A vuelve, sus bytes no.
    await admin.$executeRawUnsafe(`CREATE DATABASE "restauracion_solobase_test" TEMPLATE "restauracion_copia_test"`);
    const dbOnly = client("restauracion_solobase_test");
    expect(await manifest(dbOnly, alpha)).toEqual([keyA]);
    expect(await dangling(dbOnly)).toEqual([keyA]); // «referencia sin bytes»
    // B quedó huérfano para esa base: bytes sin fila ni cola que lo nombre.
    expect(await has(keyB)).toBe(true);
    expect(await dbOnly.tenantObjectDeletion.count({ where: { objectKey: keyB } })).toBe(0);
    // El único detector de la app hoy: un respaldo de esa base se niega.
    await expect(createTenantBackup({ prisma: dbOnly, tenantId: alpha, target: join(directory, "solobase.nxtb"), passphrase }))
      .rejects.toThrow();

    // 5. Restaurar el NXTB/2 inclusivo en una base vacía y una raíz VACÍA.
    await admin.$executeRawUnsafe(`CREATE DATABASE "restauracion_nxtb_test" TEMPLATE "restauracion_copia_test"`);
    const target = client("restauracion_nxtb_test");
    const tables = await target.$queryRawUnsafe(`SELECT tablename FROM pg_tables WHERE schemaname='public' AND tablename<>'_prisma_migrations'`) as { tablename: string }[];
    await target.$executeRawUnsafe(`TRUNCATE ${tables.map((row) => `"${row.tablename}"`).join(", ")} CASCADE`);
    process.env.PRODUCT_OBJECT_STORE_DIR = empty;
    await expect(readdir(empty)).rejects.toThrow(); // la raíz ni siquiera existe

    // 6. Limpiador concurrente: justo después de que la restauración escribe A
    // y antes de que confirme, corre la cola de esa base (con 60 días de adelanto).
    const proto = Object.getPrototypeOf(tenantObjectStore());
    const putNew = proto.putNew;
    let during: { removed: number | string; aPresent: boolean } | undefined;
    proto.putNew = async function (tenantId: string, key: string, ...rest: unknown[]) {
      await putNew.call(this, tenantId, key, ...rest);
      if (key !== keyA) return;
      proto.putNew = putNew;
      const cleaner = processTenantObjectDeletions(target, alpha, new Date(Date.now() + 60 * 86_400_000))
        .catch((e: Error) => `error: ${e.message}`);
      const timeout = new Promise<string>((done) => setTimeout(() => done("bloqueado (timeout)"), 15_000).unref());
      const removed = await Promise.race([cleaner, timeout]);
      during = { removed, aPresent: await has(keyA) };
    };
    let restored;
    try {
      restored = await restoreTenantBackup({ prisma: target, source: archive, passphrase, disposableConfirmation: CONFIRM });
    } finally {
      proto.putNew = putNew;
    }
    expect(restored.counts).toEqual(counts);
    // (i) No hay candado: el limpiador terminó (sin timeout) mientras la
    // restauración esperaba dentro de su transacción abierta.
    // (ii) No borró nada: la base destino estaba vacía y lo restaurado aún no se ve.
    expect(during).toEqual({ removed: 0, aPresent: true });
    const recovered = await tenantObjectStore().get(alpha, keyA);
    expect(sha(recovered)).toBe(sha(bytesA));
    expect(await dangling(target)).toEqual([]);
    expect(await has(keyB)).toBe(false); // B es posterior al archivo
    // Después de confirmar, la cola tampoco lo borra: A está en uso.
    await processTenantObjectDeletions(target, alpha, new Date(Date.now() + 60 * 86_400_000));
    expect(sha(await tenantObjectStore().get(alpha, keyA))).toBe(sha(bytesA));

    // 7. ROJO documentado: nada coordina la cola de OTRA base con lo restaurado.
    // Si la base viva aún tiene A en su cola (p. ej. borró los bytes pero no
    // pudo retirar la fila) y comparte el almacenamiento con la restaurada,
    // su limpiador vuelve a borrar A: la base restaurada queda sin bytes.
    await source.tenantObjectDeletion.create({ data: { tenantId: alpha, objectKey: keyA, attempts: 1 } });
    expect(await processTenantObjectDeletions(source, alpha, new Date(), keyA)).toBe(1);
    expect(await dangling(target)).toEqual([keyA]);
  } finally {
    if (previous.tenancy === undefined) delete process.env.PRODUCT_TENANCY; else process.env.PRODUCT_TENANCY = previous.tenancy;
    if (previous.objects === undefined) delete process.env.PRODUCT_OBJECT_STORE_DIR; else process.env.PRODUCT_OBJECT_STORE_DIR = previous.objects;
    for (const c of clients.filter((c) => c !== admin)) await c.$disconnect().catch(() => undefined);
    for (const name of extra) await admin.$executeRawUnsafe(`DROP DATABASE IF EXISTS "${name}" WITH (FORCE)`).catch(() => undefined);
    await admin.$disconnect().catch(() => undefined);
    await pg.stop();
    await rm(directory, { recursive: true, force: true, maxRetries: 12, retryDelay: 250 });
  }
}, 240_000);
