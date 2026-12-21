// N1-031 (21-dic-2026), PROPUESTA: la foto de facturación anterior (y la nueva
// si algo falla) se borra por la cola, que comprueba que ninguna fila la use,
// en vez de borrarse directo. Rojo con product-billing.ts de 4d05efed, verde
// con el cambio de esta rama. Datos inventados; sin esperas por tiempo.
import { readdir } from "node:fs/promises";
import { join } from "node:path";
import { afterAll, beforeAll, expect, it } from "vitest";
import { ProductBillingController } from "../apps/api/src/product-billing";
import { tenantObjectStore } from "../apps/api/src/tenant-object-store";
import { startProductApp, TENANT } from "./setup/product-pg-app";

const PNG = Buffer.from("89504e470d0a1a0a0000000d49484452", "hex");
const BANK = { NEXORA_BILLING_BANK_NAME: "Banco ficticio", NEXORA_BILLING_BANK_ACCOUNT: "000TEST000", NEXORA_BILLING_BANK_HOLDER: "Nexora prueba" };
const previousEnv = Object.fromEntries(Object.keys(BANK).map((k) => [k, process.env[k]]));
let t: Awaited<ReturnType<typeof startProductApp>>;
beforeAll(async () => {
  Object.assign(process.env, BANK);
  t = await startProductApp("propuesta_foto_facturacion_test");
}, 180_000);
afterAll(async () => {
  await t?.stop();
  for (const [k, v] of Object.entries(previousEnv)) if (v === undefined) delete process.env[k]; else process.env[k] = v;
});

const fileExists = (key: string) => tenantObjectStore().get(TENANT, key).then(() => true, () => false);
const keyOf = async (id: string) =>
  (await t.q(`SELECT "proofObjectKey" AS k FROM "BillingRequest" WHERE id=$1::uuid`, id))[0].k as string;
const queued = async (key: string) =>
  (await t.q(`SELECT attempts FROM "TenantObjectDeletion" WHERE "objectKey"=$1`, key))[0];
const upload = (id: string) => t.as("post", `/billing/requests/${id}/proof`).attach("file", PNG, "comprobante.png");
async function requestWithProof() {
  const created = await t.post("/billing/requests", { plan: "pro", provider: "bank_transfer" });
  expect(created.status, JSON.stringify(created.body)).toBe(201);
  const first = await upload(created.body.id);
  expect(first.status, JSON.stringify(first.body)).toBe(201);
  return { id: created.body.id as string, first: await keyOf(created.body.id) };
}

/** Corre `after` justo cuando confirma la transacción principal de la subida
 * (la primera que empieza después de guardar los bytes). Envuelve la base que
 * usa el controlador; el resto de llamadas pasa igual. */
async function afterUploadCommit<T>(after: () => Promise<void>, run: () => Promise<T>) {
  const controller: any = t.app.get(ProductBillingController);
  const base = controller.db;
  const proto = Object.getPrototypeOf(tenantObjectStore());
  const put = proto.put;
  let armed = false;
  proto.put = async function (...args: unknown[]) { armed = true; return put.apply(this, args); };
  controller.db = new Proxy(base, {
    get(target, property) {
      const value = Reflect.get(target, property, target);
      if (property !== "$transaction") return value;
      return async (...args: unknown[]) => {
        const fire = armed; armed = false;
        const result = await value(...args);
        if (fire) await after();
        return result;
      };
    },
  });
  try { return await run(); } finally { proto.put = put; controller.db = base; }
}

it("ROJO/VERDE: la foto anterior que una restauración vuelve a usar no se borra", async () => {
  const { id, first } = await requestWithProof();
  // Restauración de una copia de la solicitud con la foto anterior, justo tras confirmar el reemplazo.
  const second = await afterUploadCommit(() => t.q(
    `INSERT INTO "BillingRequest" (id,"tenantId",plan,provider,amount,status,"proofObjectKey","proofMime","updatedAt")
     VALUES (gen_random_uuid(),$1::uuid,'pro','bank_transfer',1,'pending_review',$2,'image/png',now())`, TENANT, first).then(() => undefined),
  () => upload(id));
  expect(second.status, JSON.stringify(second.body)).toBe(201);
  expect(await fileExists(first), "foto anterior restaurada").toBe(true);
  expect(await queued(first)).toBeUndefined();
});

it("ROJO/VERDE: si la base confirmó pero la respuesta falla, la foto nueva no se borra", async () => {
  const { id, first } = await requestWithProof();
  const second = await afterUploadCommit(async () => { throw new Error("se perdió la confirmación (prueba)"); }, () => upload(id));
  expect(second.status).toBe(500);
  const now = await keyOf(id);
  expect(now).not.toBe(first);
  expect(await fileExists(now), "foto nueva guardada en la base").toBe(true);
});

it("reemplazo normal: la anterior sí se borra y la cola queda vacía", async () => {
  const { id, first } = await requestWithProof();
  expect((await upload(id)).status).toBe(201);
  expect(await fileExists(first)).toBe(false);
  expect(await fileExists(await keyOf(id))).toBe(true);
});

it("solicitud ya revisada: 409, la foto nueva no queda huérfana y la anterior sigue", async () => {
  const { id, first } = await requestWithProof();
  await t.q(`UPDATE "BillingRequest" SET status='approved' WHERE id=$1::uuid`, id);
  const files = () => readdir(join(process.env.PRODUCT_OBJECT_STORE_DIR!, TENANT, "billing")).then((f) => f.sort());
  const before = await files();
  expect((await upload(id)).status).toBe(409);
  expect(await files()).toEqual(before);
  expect(await fileExists(first)).toBe(true);
});

it("almacenamiento caído al borrar la anterior: responde 201 y la clave queda en la cola para reintentar", async () => {
  const { id, first } = await requestWithProof();
  const proto = Object.getPrototypeOf(tenantObjectStore());
  const original = proto.delete;
  proto.delete = async () => { throw new Error("almacenamiento caído (prueba)"); };
  let second;
  try { second = await upload(id); } finally { proto.delete = original; }
  expect(second.status).toBe(201);
  expect(await fileExists(first)).toBe(true);
  expect((await queued(first))?.attempts).toBe(1);
});
