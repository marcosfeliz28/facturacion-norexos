import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, expect, it } from "vitest";
import { refreshClosedCash } from "../apps/api/src/cash";
import { startTiendaApp } from "./setup/tienda-pg-app";

let app: Awaited<ReturnType<typeof startTiendaApp>>;
const flag = "CASH_SHARED_TERMINAL_ENABLED",
  previous = process.env[flag];
const reason = "Revisión de lote sintético";
let roleId: string, registerId: string;
beforeAll(async () => {
  process.env[flag] = "true";
  app = await startTiendaApp("nexora_qa_terminal_refresh");
  registerId = (await app.db.terminal.findFirstOrThrow()).id;
  roleId = (
    await app.db.role.create({
      data: { name: "Perfil de prueba", permissions: ["cash:write"] },
    })
  ).id;
});
afterAll(async () => {
  if (previous === undefined) delete process.env[flag];
  else process.env[flag] = previous;
  await app?.stop();
});

const row = (id: string) =>
  app.db.cashSession.findUniqueOrThrow({ where: { id } });
async function paid(id: string, amount: number) {
  const session = await row(id);
  const sale = await app.db.sale.create({
    data: {
      number: "QA-" + randomUUID(),
      offlineUuid: randomUUID(),
      sellerId: session.userId,
      cashSessionId: id,
      subtotal: amount,
      total: amount,
      taxTotal: 0,
      discountTotal: 0,
      costTotal: 1,
    },
  });
  await app.db.payment.create({
    data: {
      saleId: sale.id,
      cashSessionId: id,
      method: "card",
      amount,
      tendered: amount,
    },
  });
}
async function open(amount: number): Promise<string> {
  const userId = randomUUID();
  await app.db.user.create({
    data: {
      id: userId,
      name: "QA",
      email: userId + "@example.invalid",
      passwordHash: randomUUID(),
      pinHash: randomUUID(),
      roleId,
    },
  });
  const s = await app.db.cashSession.create({
    data: {
      userId,
      registerId,
      openingAmount: 0,
      openedAt: new Date(Date.now() - 60_000),
    },
  });
  await paid(s.id, amount);
  return s.id;
}
const send = (
  id: string,
  batchNumber: string,
  countedCard: number,
  withSessionIds: string[] = [],
) =>
  app.post("/cash-sessions/" + id + "/close", {
    batchNumber,
    countedCard,
    countedCash: 0,
    countedTransfer: 0,
    notes: reason,
    differenceReason: reason,
    ...(withSessionIds.length ? { sharedTerminal: { withSessionIds } } : {}),
  });
async function close(...args: Parameters<typeof send>) {
  const res = await send(...args);
  expect(res.status, res.body.message).toBe(201);
}
const card = (...ids: string[]) =>
  Promise.all(ids.map(async (id) => Number((await row(id)).differenceCard)));
async function refresh(id: string) {
  const session = await row(id);
  return app.db.$transaction((tx: any) => refreshClosedCash(tx, session));
}
it("recalcula con una abierta ocupada, pero no omite una cerrada ocupada", async () => {
  const a = await open(12.25),
    b = await open(13.5),
    c = await open(21);
  await close(a, "R-912", 46.75, [b, c]);
  await close(b, "R-912", 46.75, [c, a]);
  await paid(a, 0.25);
  await app.db.$transaction(async (tx: any) => {
    await tx.$queryRaw`SELECT id FROM "CashSession" WHERE id=${b}::uuid FOR UPDATE`;
    await expect(refresh(a)).rejects.toMatchObject({ status: 409 });
    expect(Number((await row(a)).expectedCard)).toBe(12.25);
  });
  await app.db.$transaction(async (tx: any) => {
    await tx.$queryRaw`SELECT id FROM "CashSession" WHERE id=${c}::uuid FOR UPDATE`;
    await refresh(a);
    expect(Number((await row(a)).expectedCard)).toBe(12.5);
    expect((await row(c)).closedAt).toBeNull();
  });
  await close(c, "R-912", 46.75, [a, b]);
  expect(await card(a, b, c)).toEqual([0, 0, -0.25]);
});

it("actualiza los pares con una sentencia y recalcula el grupo con otra", async () => {
  const a = await open(11),
    b = await open(21),
    c = await open(30);
  await close(a, "R913", 62, [b, c]);
  await close(b, "R913", 62, [c, a]);
  // Sólo en la base desechable. Contar sentencias sin registrar parámetros.
  await app.db.$executeRaw`CREATE TABLE qa_cash_updates (n int)`;
  await app.db
    .$executeRaw`CREATE FUNCTION qa_count_cash() RETURNS trigger LANGUAGE plpgsql AS $$
    BEGIN INSERT INTO qa_cash_updates VALUES (1); RETURN NULL; END; $$`;
  await app.db
    .$executeRaw`CREATE TRIGGER qa_cash_update AFTER UPDATE ON "CashSession"
    FOR EACH STATEMENT EXECUTE FUNCTION qa_count_cash()`;
  try {
    await close(c, "R913", 63, [a, b]);
    const count = async () =>
      (await app.q("SELECT count(*)::int AS n FROM qa_cash_updates"))[0].n;
    expect.soft(await count()).toBe(2);
    await app.db.$executeRaw`TRUNCATE qa_cash_updates`;
    await paid(a, 1.25);
    await refresh(a);
    expect(await count()).toBe(1);
    expect(await card(a, b, c)).toEqual([0, 0, -0.25]);
    for (const id of [a, b, c])
      expect((await row(id)).closeDetails.sharedTerminal).toMatchObject({
        pending: false,
        discrepancy: true,
      });
  } finally {
    await app.db.$executeRaw`DROP TRIGGER qa_cash_update ON "CashSession"`;
    await app.db.$executeRaw`DROP FUNCTION qa_count_cash()`;
    await app.db.$executeRaw`DROP TABLE qa_cash_updates`;
  }
});

it("lee los integrantes al bloquearlos sin otro findMany de las mismas filas", async () => {
  const a = await open(11),
    b = await open(12);
  await close(a, "R914", 23, [b]);
  await close(b, "R914", 23, [a]);
  const session = await row(b);
  let reads = 0;
  await app.db.$transaction(async (tx: any) => {
    const tracked = new Proxy(tx, {
      get(target, field) {
        if (field !== "cashSession") return target[field];
        return new Proxy(target.cashSession, {
          get(delegate, method) {
            if (method === "findMany") reads++;
            return delegate[method];
          },
        });
      },
    });
    await refreshClosedCash(tracked, session);
  });
  expect(reads).toBe(0);
  expect(await card(a, b)).toEqual([0, 0]);
});

it("excluye del caché las declaraciones y respeta las reservas de otro lote", async () => {
  const a = await open(13),
    b = await open(11),
    c = await open(23);
  await close(a, "R915", 24, [b]);
  const res = await app.get("/cash-sessions/shared-terminal");
  expect(res.status).toBe(200);
  expect(res.body.sessions.map((s: { id: string }) => s.id)).toEqual(
    expect.arrayContaining([a, b, c]),
  );
  expect((await send(c, "R916", 34, [b])).status).toBe(400);
  expect((await row(c)).closedAt).toBeNull();
  await close(b, "R915", 24, [a]);
  const settled = await app.get("/cash-sessions/shared-terminal");
  expect(
    settled.body.sessions.some((s: { id: string }) => [a, b].includes(s.id)),
  ).toBe(false);
  expect(res.headers["cache-control"]).toBe("private, no-store");
});

it("indexa lote, reservas y pendientes sin cambiar la equivalencia al cerrar o corregir", async () => {
  const a = await open(12),
    b = await open(13);
  await close(a, "ÑX\u2003./\\_-0917", 12);
  expect((await send(b, "ñx0917", 13)).status).toBe(400);
  await close(b, "ñx917", 13);
  const correction = await app.post("/cash-sessions/" + b + "/correct-batch", {
    batchNumber: "ñx.0-9_17",
    reason,
  });
  expect(correction.status).toBe(400);
  expect((await row(b)).closeDetails.batchNumber).toBe("ñx917");
  const indexes = await app.q(
    `SELECT indexname FROM pg_indexes WHERE schemaname='public' AND tablename='CashSession'`,
  );
  expect(indexes.map((x) => x.indexname)).toEqual(
    expect.arrayContaining([
      "CashSession_branch_batch_key_idx",
      "CashSession_branch_shared_pending_idx",
      "CashSession_shared_members_idx",
    ]),
  );
});

it("revisa la venta offline por API mientras la otra caja está abierta y ocupada", async () => {
  await app.db.settings.create({
    data: { id: "main", data: { allowOfflineSales: true } },
  });
  const { id: userId } = await app.db.user.findFirstOrThrow({
    where: { role: { permissions: { has: "*" } } },
  });
  const { id: a } = await app.db.cashSession.create({
    data: {
      userId,
      registerId,
      openingAmount: 0,
      openedAt: new Date(Date.now() - 60_000),
    },
  });
  await paid(a, 10);
  const b = await open(5);
  const { id: categoryId } = await app.db.category.create({
    data: { name: "Grupo de prueba" },
  });
  const { id: productId } = await app.db.product.create({
    data: {
      categoryId,
      name: "Muestra sintética",
      sku: randomUUID(),
      taxRate: 0,
    },
  });
  const { id: variantId } = await app.db.variant.create({
    data: {
      productId,
      sku: randomUUID(),
      barcode: randomUUID(),
      costAvg: 1,
      price: 3,
      stock: 8,
    },
  });
  const { id: customerId } = await app.db.customer.create({
    data: { name: "Muestra sintética" },
  });
  const offlineUuid = randomUUID(),
    capturedAt = new Date(Date.now() - 1000).toISOString();
  const payments = [
    { method: "card", amount: 3, approvalCode: "QA", cardLast4: "0000" },
  ];
  await close(a, "R918", 18, [b]);
  const sync = await app.post("/sales/sync", {
    sales: [
      {
        offlineUuid,
        customerId,
        cashSessionId: a,
        capturedAt,
        items: [{ variantId, qty: 1 }],
        payments,
      },
    ],
  });
  expect(sync.body.results[0].status).toBe("conflict");
  expect(sync.body.results[0].message).toMatch(/cerró/);
  await app.db.$transaction(async (tx: any) => {
    await tx.$queryRaw`SELECT id FROM "CashSession" WHERE id=${b}::uuid FOR UPDATE`;
    const reviewed = await app.post("/sales/offline-review/discard", {
      outcome: "delivered",
      offlineUuid,
      reason,
      detail: {
        receiptNumber: "QA",
        total: 3,
        items: [{ name: "Muestra sintética", qty: 1 }],
        payments,
      },
    });
    expect(reviewed.status, reviewed.body.message).toBe(201);
    expect(Number((await row(a)).expectedCard)).toBe(13);
    expect((await row(b)).closedAt).toBeNull();
  });
  await close(b, "R918", 18, [a]);
  expect(await card(a, b)).toEqual([0, 0]);
});
