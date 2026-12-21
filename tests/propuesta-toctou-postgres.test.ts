// N1-031 (21-dic-2026), PROPUESTA: ventana entre la comprobación de uso y el
// borrado del archivo en la cola de objetos. Primero se reproduce con el
// limpiador actual (rojo: una fila queda apuntando a un archivo borrado) y
// luego se instala el prototipo de tenant-object-deletion-propuesta.ts en la
// misma base desechable (verde). Datos inventados; sincronización por
// compuertas y pg_locks, sin esperas por tiempo.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Database } from "../apps/api/src/common";
import { processTenantObjectDeletions } from "../apps/api/src/tenant-object-deletion";
import { PROPUESTA_TOCTOU_SQL, processTenantObjectDeletionsPropuesta } from "../apps/api/src/tenant-object-deletion-propuesta";
import { newObjectKey, tenantObjectStore } from "../apps/api/src/tenant-object-store";
import { startProductApp, TENANT } from "./setup/product-pg-app";

const PNG = Buffer.from("89504e470d0a1a0a0000000d49484452", "hex");
let t: Awaited<ReturnType<typeof startProductApp>>;
let db: Database;
beforeAll(async () => {
  t = await startProductApp("propuesta_toctou_test");
  db = t.app.get(Database);
}, 180_000);
afterAll(async () => { await t?.stop(); });

const insertRef = (key: string) => t.q(
  `INSERT INTO "BillingRequest" (id,"tenantId",plan,provider,amount,status,"proofObjectKey","proofMime","updatedAt")
   VALUES (gen_random_uuid(),$1::uuid,'pro','bank_transfer',1,'pending_review',$2,'image/png',now())`, TENANT, key);
const fileExists = (key: string) => tenantObjectStore().get(TENANT, key).then(() => true, () => false);
const refs = async (key: string) =>
  (await t.q(`SELECT count(*)::int AS n FROM "BillingRequest" WHERE "proofObjectKey"=$1`, key))[0].n as number;
/** Una fila viva que apunta a un archivo inexistente: la pérdida silenciosa. */
const dangling = async (key: string) => (await refs(key)) > 0 && !(await fileExists(key));

/** Archivo subido, referenciado y luego liberado: el disparador lo deja en la cola. */
async function freedKey() {
  const key = newObjectKey("billing");
  await tenantObjectStore().put(TENANT, key, PNG, "image/png");
  await insertRef(key);
  await t.q(`DELETE FROM "BillingRequest" WHERE "proofObjectKey"=$1`, key);
  expect((await t.q(`SELECT 1 FROM "TenantObjectDeletion" WHERE "objectKey"=$1`, key)).length).toBe(1);
  return key;
}

/** Compuerta en store.delete: corre `during` justo antes de borrar `key`
 * (modela cualquier latencia del almacenamiento externo). */
async function gateDelete<T>(key: string, during: () => Promise<unknown>, run: () => Promise<T>) {
  const proto = Object.getPrototypeOf(tenantObjectStore());
  const original = proto.delete;
  proto.delete = async function (tenantId: string, k: string) {
    if (k === key) { proto.delete = original; await during(); }
    return original.call(this, tenantId, k);
  };
  try { return await run(); } finally { proto.delete = original; }
}

/** Escritura que reinserta la clave y queda SIN confirmar hasta `release`. */
function openWriter(key: string, outcome: "commit" | "rollback") {
  let release!: () => void;
  let ready!: () => void;
  const released = new Promise<void>((r) => (release = r));
  const inserted = new Promise<void>((r) => (ready = r));
  const done = t.db.$transaction(async (tx: any) => {
    await tx.$executeRawUnsafe(
      `INSERT INTO "BillingRequest" (id,"tenantId",plan,provider,amount,status,"proofObjectKey","proofMime","updatedAt")
       VALUES (gen_random_uuid(),$1::uuid,'pro','bank_transfer',1,'pending_review',$2,'image/png',now())`, TENANT, key);
    ready();
    await released;
    if (outcome === "rollback") throw new Error("reversión de prueba");
  }, { timeout: 60_000, maxWait: 10_000 }).catch((e: Error) => e);
  return { inserted, release, done };
}

const waiting = async () =>
  (await t.q(`SELECT count(*)::int AS n FROM pg_locks WHERE NOT granted`))[0].n as number;
async function untilWaiting(n: number) {
  for (let i = 0; i < 2000 && (await waiting()) < n; i++) await new Promise((r) => setImmediate(r));
  expect(await waiting()).toBeGreaterThanOrEqual(n);
}

describe("limpiador actual (4d05efed): la ventana existe", () => {
  it("ROJO A: una reinserción confirmada durante el borrado queda apuntando a nada", async () => {
    const key = await freedKey();
    await gateDelete(key, () => insertRef(key), () => processTenantObjectDeletions(db, TENANT, new Date(), key));
    expect(await dangling(key)).toBe(true);
  });

  it("ROJO B: una reinserción sin confirmar no se ve y su archivo se borra", async () => {
    const key = await freedKey();
    const w = openWriter(key, "commit");
    await w.inserted;
    expect(await processTenantObjectDeletions(db, TENANT, new Date(), key)).toBe(1);
    w.release();
    expect(await w.done).toBeUndefined();
    expect(await dangling(key)).toBe(true);
  });
});

describe("prototipo N1-031: candado en la fila de la cola + disparador", () => {
  beforeAll(async () => {
    for (const sql of PROPUESTA_TOCTOU_SQL) await t.q(sql);
  });
  const run = (key?: string, now = new Date()) => processTenantObjectDeletionsPropuesta(db, TENANT, now, key);
  const ledger = async (key: string) =>
    (await t.q(`SELECT attempts, "claimedAt", "deletedAt" FROM "TenantObjectDeletion" WHERE "objectKey"=$1`, key))[0];

  it("VERDE A: la reinserción durante el borrado se rechaza a la vista; nada apunta a un archivo borrado", async () => {
    const key = await freedKey();
    let refused: unknown;
    await gateDelete(key, () => insertRef(key).catch((e) => (refused = e)), () => run(key));
    expect(String(refused)).toMatch(/nexora_objeto_borrado/);
    expect(await refs(key)).toBe(0);
    expect(await fileExists(key)).toBe(false);
    expect((await ledger(key)).deletedAt).not.toBeNull();
    // Una restauración posterior de esa clave también falla a la vista.
    await expect(insertRef(key)).rejects.toThrow(/nexora_objeto_borrado/);
  });

  it("VERDE A2: escritura que llega mientras el limpiador decide espera y luego se rechaza", async () => {
    const key = await freedKey();
    // Un tercero bloquea una tabla que objectInUse lee: el limpiador queda dentro de la fase 1.
    const hold = openTableLock();
    await hold.locked;
    const cleaner = run(key);
    await untilWaiting(1);
    const writer = insertRef(key).then(() => "insertó", (e) => String(e));
    await untilWaiting(2);
    hold.release();
    expect(await cleaner).toBe(1);
    expect(await writer).toMatch(/nexora_objeto_borrado/);
    expect(await dangling(key)).toBe(false);
    expect(await refs(key)).toBe(0);
  });

  it("VERDE B: la reinserción sin confirmar retiene la fila; el limpiador la salta y el archivo vive", async () => {
    const key = await freedKey();
    const w = openWriter(key, "commit");
    await w.inserted;
    expect(await run(key)).toBe(0);
    w.release();
    expect(await w.done).toBeUndefined();
    expect(await refs(key)).toBe(1);
    expect(await fileExists(key)).toBe(true);
    expect(await ledger(key)).toBeUndefined();
  });

  it("VERDE B2: si esa escritura revierte, la clave vuelve a la cola y se borra", async () => {
    const key = await freedKey();
    const w = openWriter(key, "rollback");
    await w.inserted;
    expect(await run(key)).toBe(0);
    w.release();
    expect(String(await w.done)).toMatch(/reversión de prueba/);
    expect(await run(key)).toBe(1);
    expect(await fileExists(key)).toBe(false);
    expect(await refs(key)).toBe(0);
  });

  it("borrado intencional sigue borrando; una clave en uso sigue conservándose", async () => {
    const gone = await freedKey();
    const kept = newObjectKey("billing");
    await tenantObjectStore().put(TENANT, kept, PNG, "image/png");
    await insertRef(kept);
    await t.q(`INSERT INTO "TenantObjectDeletion" ("tenantId","objectKey") VALUES ($1::uuid,$2)`, TENANT, kept);
    expect(await run(undefined, new Date(Date.now() + 1000))).toBeGreaterThanOrEqual(1);
    expect(await fileExists(gone)).toBe(false);
    expect(await fileExists(kept)).toBe(true);
    expect(await ledger(kept)).toBeUndefined();
  });

  it("fallo del almacenamiento: queda reclamada, no se puede reutilizar y el reintento la borra", async () => {
    const key = await freedKey();
    const proto = Object.getPrototypeOf(tenantObjectStore());
    const original = proto.delete;
    proto.delete = async () => { throw new Error("almacenamiento caído (prueba)"); };
    try { expect(await run(key)).toBe(0); } finally { proto.delete = original; }
    const row = await ledger(key);
    expect(row.attempts).toBe(1);
    expect(row.claimedAt).not.toBeNull();
    expect(row.deletedAt).toBeNull();
    expect(await fileExists(key)).toBe(true);
    await expect(insertRef(key)).rejects.toThrow(/nexora_objeto_borrado/);
    expect(await run(undefined, new Date(Date.now() + 3 * 3_600_000))).toBe(1);
    expect(await fileExists(key)).toBe(false);
  });

  it("subida normal: la reserva se retira en la misma transacción y no se rechaza", async () => {
    const key = newObjectKey("billing");
    await t.q(`INSERT INTO "TenantObjectDeletion" ("tenantId","objectKey","nextAttemptAt") VALUES ($1::uuid,$2,now() + interval '1 day')`, TENANT, key);
    await tenantObjectStore().put(TENANT, key, PNG, "image/png");
    await insertRef(key);
    expect(await ledger(key)).toBeUndefined();
    expect(await run(key)).toBe(0);
    expect(await fileExists(key)).toBe(true);
  });
});

function openTableLock() {
  let release!: () => void;
  let ready!: () => void;
  const released = new Promise<void>((r) => (release = r));
  const locked = new Promise<void>((r) => (ready = r));
  const done = t.db.$transaction(async (tx: any) => {
    await tx.$executeRawUnsafe(`LOCK TABLE "InvoiceAttachment" IN ACCESS EXCLUSIVE MODE`);
    ready();
    await released;
  }, { timeout: 60_000, maxWait: 10_000 });
  return { locked, release: () => { release(); return done; } };
}
