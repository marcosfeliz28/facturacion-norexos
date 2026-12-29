import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { startProductApp, TENANT } from "./setup/product-pg-app";

// Arreglos de dinero de la auditoría del 18-dic (portados al producto), con
// PostgreSQL real: anular después del cierre con tarjeta (M1) y con el cobro
// movido a otra caja (A1). Datos inventados.
const id = (n: number) =>
  `61000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const ADMIN = "30000000-0000-4000-8000-000000000002";
const TERMINAL = "30000000-0000-4000-8000-000000000004";
const ROLE = "30000000-0000-4000-8000-000000000001";

let t: Awaited<ReturnType<typeof startProductApp>>;
let n = 0;

// Una caja abierta por persona: cada caja de prueba es de una cajera nueva.
const openCash = async (sessionId: string, userId?: string) => {
  if (!userId) {
    userId = id(500 + ++n);
    await t.q(
      `INSERT INTO "User" (id,"tenantId",name,email,"passwordHash","pinHash","roleId","branchId","updatedAt") VALUES ($1::uuid,$2::uuid,'Cajera',$3,'test-only','test-only',$4::uuid,'main',now())`,
      userId,
      TENANT,
      `cajera-${n}@example.invalid`,
      ROLE,
    );
  }
  await t.q(
    `INSERT INTO "CashSession" (id,"tenantId","userId","registerId","openingAmount") VALUES ($1::uuid,$2::uuid,$3,$4,0)`,
    sessionId,
    TENANT,
    userId,
    TERMINAL,
  );
};
// Cierre exacto: lo contado es lo esperado y no hay diferencias.
const closeExact = (sessionId: string, cash: number, card: number) =>
  t.q(
    `UPDATE "CashSession" SET "closedAt"=now(),"expectedCash"=$2,"countedCash"=$2,"expectedCard"=$3,"countedCard"=$3,"expectedTransfer"=0,"countedTransfer"=0,"differenceCash"=0,"differenceCard"=0,"differenceTransfer"=0,difference=0 WHERE id=$1::uuid`,
    sessionId,
    cash,
    card,
  );
const sale = async (
  method: string,
  saleSession: string,
  paySession: string,
) => {
  const saleId = id(100 + ++n);
  await t.q(
    `INSERT INTO "Sale" (id,"tenantId",number,"offlineUuid","sellerId",status,"cashSessionId",subtotal,"discountTotal","taxTotal",total,"costTotal","updatedAt") VALUES ($1::uuid,$2::uuid,$3,$1::uuid,$4::uuid,'completed',$5::uuid,300,0,0,300,100,now())`,
    saleId,
    TENANT,
    "PDN-" + n,
    ADMIN,
    saleSession,
  );
  await t.q(
    `INSERT INTO "Payment" (id,"tenantId","saleId","cashSessionId",method,amount,tendered,status) VALUES ($1::uuid,$2::uuid,$3::uuid,$4::uuid,$5,300,300,'ok')`,
    id(200 + n),
    TENANT,
    saleId,
    paySession,
    method,
  );
  return saleId;
};
const row = async (sessionId: string) =>
  (await t.q(`SELECT * FROM "CashSession" WHERE id=$1::uuid`, sessionId))[0];
const movements = (sessionId: string) =>
  t.q(
    `SELECT type, amount::float AS amount FROM "CashMovement" WHERE "sessionId"=$1::uuid ORDER BY "createdAt"`,
    sessionId,
  );
const voidIt = (saleId: string) =>
  t.post(`/sales/${saleId}/void`, { reason: "Error de cobro" });

beforeAll(async () => {
  t = await startProductApp("nexora_port_dinero");
  // Caja abierta de quien anula: de ahí sale el reembolso en efectivo.
  await openCash(id(1), ADMIN);
  await t.q(
    `UPDATE "CashSession" SET "openingAmount"=1000 WHERE id=$1::uuid`,
    id(1),
  );
}, 180_000);
afterAll(async () => {
  await t?.stop();
});

describe("anular después del cierre", () => {
  it("M1: con tarjeta no inventa un sobrante y no toca lo contado", async () => {
    const s = id(10);
    await openCash(s);
    const saleId = await sale("card", s, s);
    await closeExact(s, 0, 300);
    const r = await voidIt(saleId);
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    const after = await row(s);
    expect(Number(after.differenceCard)).toBe(0);
    // D1 (Marcos, 21-dic): lo contado no se reescribe; la anulación va aparte.
    expect(Number(after.countedCard)).toBe(300);
    expect(after.closeDetails.cardVoidedAfterClose).toEqual([
      expect.objectContaining({ saleId, amount: 300 }),
    ]);
  });

  it("A1: con el cobro movido a otra caja cerrada, la entrada va a esa caja y ninguna queda descuadrada", async () => {
    const saleSession = id(20);
    const paySession = id(21);
    await openCash(saleSession);
    await openCash(paySession);
    const saleId = await sale("cash", saleSession, paySession);
    await closeExact(saleSession, 0, 0);
    await closeExact(paySession, 300, 0);
    const r = await voidIt(saleId);
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    // Antes del arreglo la caja de la venta recibía la entrada (faltante
    // fantasma) y la del cobro quedaba con sobrante.
    expect(await movements(saleSession)).toEqual([]);
    expect(await movements(paySession)).toEqual([{ type: "in", amount: 300 }]);
    expect(Number((await row(saleSession)).differenceCash)).toBe(0);
    expect(Number((await row(paySession)).differenceCash)).toBe(0);
    expect(await movements(id(1))).toContainEqual({ type: "out", amount: 300 });
  });

  it("A1: con el cobro movido a una caja abierta, sólo esa caja lo revierte", async () => {
    const saleSession = id(30);
    const paySession = id(31);
    await openCash(saleSession);
    await openCash(paySession);
    const saleId = await sale("cash", saleSession, paySession);
    await closeExact(saleSession, 0, 0);
    const before = (await movements(id(1))).length;
    const r = await voidIt(saleId);
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    expect(await movements(saleSession)).toEqual([]);
    expect(Number((await row(saleSession)).differenceCash)).toBe(0);
    // Nadie reembolsa desde otra caja: el cobro deja de contar en la suya.
    expect((await movements(id(1))).length).toBe(before);
  });
});
