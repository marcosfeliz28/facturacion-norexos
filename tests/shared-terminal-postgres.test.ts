import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, expect, it } from "vitest";
import { startTiendaApp } from "./setup/tienda-pg-app";

// Solo la aplicación Nest y el PostgreSQL desechable del entorno de pruebas.
let app: Awaited<ReturnType<typeof startTiendaApp>>;
let owner: string, terminal: string, role: string;
const flag = "CASH_SHARED_TERMINAL_ENABLED";
const previous = process.env[flag];
const reason = "Conciliación de prueba del terminal";
beforeAll(async () => {
  process.env[flag] = "true";
  app = await startTiendaApp("nexora_shared_terminal");
  owner = (await app.db.user.findFirstOrThrow()).id;
  terminal = (await app.db.terminal.findFirstOrThrow()).id;
  role = (
    await app.db.role.create({
      data: { name: "Prueba de cierres", permissions: ["cash:write"] },
    })
  ).id;
  await app.db.settings.create({
    data: { id: "main", data: { allowOfflineSales: true } },
  });
});
afterAll(async () => {
  if (previous === undefined) delete process.env[flag];
  else process.env[flag] = previous;
  await app?.stop();
});

async function open(amount: number, userId?: string) {
  const key = randomUUID();
  if (!userId) {
    userId = key;
    await app.db.user.create({
      data: {
        id: key,
        name: "Perfil " + key,
        email: key + "@example.invalid",
        roleId: role,
        passwordHash: randomUUID(),
        pinHash: randomUUID(),
      },
    });
  }
  const session = await app.db.cashSession.create({
    data: {
      userId,
      registerId: terminal,
      openingAmount: 0,
      openedAt: new Date(Date.now() - 60000),
    },
  });
  await paid(session.id, "card", amount);
  return session.id as string;
}

async function paid(id: string, method: string, amount: number, usd = false) {
  const { userId } = await row(id);
  const sale = await app.db.sale.create({
    data: {
      number: "QA-" + randomUUID(),
      offlineUuid: randomUUID(),
      sellerId: userId,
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
      method,
      amount,
      tendered: amount,
      ...(usd ? { currency: "USD", amountUsd: 2, usdRate: 50 } : {}),
    },
  });
}
const row = (id: string) =>
  app.db.cashSession.findUniqueOrThrow({ where: { id } });
const body = (
  batchNumber: string,
  countedCard: number,
  others: string[] = [],
) => ({
  batchNumber,
  countedCash: 0,
  countedTransfer: 0,
  countedCard,
  notes: reason,
  differenceReason: reason,
  ...(others.length ? { sharedTerminal: { withSessionIds: others } } : {}),
});
async function close(
  id: string,
  batch: string,
  total: number,
  others: string[] = [],
  extra = {},
) {
  const r = await app.post("/cash-sessions/" + id + "/close", {
    ...body(batch, total, others),
    ...extra,
  });
  expect(r.status, r.body.message).toBe(201);
  return row(id);
}
async function card(...ids: string[]) {
  return Promise.all(
    ids.map(async (id) => (await row(id)).differenceCard.toString()),
  );
}
it("concilia centavos una vez, normaliza el lote y registra quién lo marcó", async () => {
  const a = await open(40.11),
    b = await open(80.92);
  const first = await close(a, "QA-101", 121.03, [b]);
  expect(first.closeDetails.sharedTerminal?.pending).toBe(true);
  expect(first.differenceCard.toString()).toBe("0");
  const last = await close(b, "qa101", 121.03, [a]);
  expect(await card(a, b)).toEqual(["0", "0"]);
  expect(last.closeDetails.sharedTerminal).toMatchObject({
    group: "qa101",
    pending: false,
    markedBy: owner,
    discrepancy: false,
    included: false,
  });
  expect(Date.parse(last.closeDetails.sharedTerminal.markedAt)).toBeGreaterThan(
    0,
  );
  expect((await row(a)).closeDetails.sharedTerminal.included).toBe(true);
  const audit = await app.db.auditLog.findFirstOrThrow({
    where: { entityId: b, action: "close", userId: owner },
  });
  expect(audit.after.closeDetails.sharedTerminal.group).toBe("qa101");
});

it("registra un único faltante en la última caja y en el reporte de dinero", async () => {
  const a = await open(810),
    b = await open(213);
  await close(a, "QA102", 523, [b]);
  const last = await close(b, "QA102", 523, [a]);
  expect(await card(a, b)).toEqual(["0", "-500"]);
  const day = last.closedAt.toLocaleDateString("en-CA", {
    timeZone: "America/Santo_Domingo",
  });
  const report = await app.get(
    "/reports/descuadres?from=" + day + "&to=" + day,
  );
  expect(report.status, report.body.message).toBe(200);
  const users = await app.db.user.findMany({
    where: { id: { in: [(await row(a)).userId, last.userId] } },
  });
  const names = new Set(users.map((u: { name: string }) => u.name));
  expect(
    report.body.rows.filter((r: { Cajera: string }) => names.has(r.Cajera)),
  ).toMatchObject([{ Tarjeta: -500 }]);
});

it("mantiene la diferencia individual del lote único y rechaza repetirlo sin marca", async () => {
  const a = await open(78),
    b = await open(11);
  const single = await close(a, "QA-103", 70);
  expect(single.differenceCard.toString()).toBe("-8");
  expect(single.difference.toString()).toBe("-8");
  expect(single.closeDetails.sharedTerminal).toBeUndefined();
  const r = await app.post("/cash-sessions/" + b + "/close", body("qa103", 11));
  expect(r.status).toBe(400);
  expect(r.body.message).toBe(
    "Ese número de lote ya está registrado en otra caja cerrada de este comercio. Revisa el voucher del verifón.",
  );
  expect((await row(b)).closedAt).toBeNull();
});

it("evita el sobrante ficticio del importe de la otra caja", async () => {
  const a = await open(1500),
    b = await open(271);
  await close(a, "QA104", 1771, [b]);
  await close(b, "QA104", 1771, [a]);
  expect(await card(a, b)).toEqual(["0", "0"]);
  expect((await row(b)).countedCard.toString()).toBe("1771");
});

it("conserva ventas y pagos, efectivo, transferencia y dólares sin compensarlos con tarjeta", async () => {
  const a = await open(45),
    b = await open(61);
  await paid(a, "cash", 35);
  await paid(a, "transfer", 13);
  await paid(a, "cash", 100, true);
  const snapshot = async () => ({
    sales: await app.db.sale.findMany({ orderBy: { id: "asc" } }),
    payments: await app.db.payment.findMany({ orderBy: { id: "asc" } }),
  });
  const before = await snapshot();
  await close(a, "QA105", 106, [b], { countedCash: 30, countedUsd: 1 });
  await close(b, "QA105", 106, [a]);
  const first = await row(a);
  expect(await snapshot()).toEqual(before);
  expect(await card(a, b)).toEqual(["0", "0"]);
  expect(first.differenceCash.toString()).toBe("-5");
  expect(first.difference.toString()).toBe("-5");
  expect(first.countedTransfer.toString()).toBe("13");
  expect(first.differenceTransfer.toString()).toBe("0");
  expect(first.closeDetails).toMatchObject({
    expectedUsd: 2,
    countedUsd: 1,
    differenceUsd: -1,
  });
});

it("usa la última declaración de tres cajas incluso en distinto orden", async () => {
  const a = await open(70),
    b = await open(40),
    c = await open(60);
  await close(b, "QA106", 173, [a, c]);
  await close(a, "QA106", 173, [c, b]);
  expect(await card(a, b)).toEqual(["0", "0"]);
  await close(c, "QA106", 173, [a, b]);
  expect(await card(a, b, c)).toEqual(["0", "0", "3"]);
});

it("permite cerrar con declaraciones distintas y muestra la discrepancia en las dos cajas", async () => {
  const a = await open(57),
    b = await open(31);
  await close(a, "QA107", 88, [b]);
  await close(b, "QA107", 81, [a]);
  expect(await card(a, b)).toEqual(["0", "-7"]);
  for (const id of [a, b])
    expect((await row(id)).closeDetails.sharedTerminal.discrepancy).toBe(true);
});

it("no admite marcar un terminal sin permiso para gestionar lotes", async () => {
  const a = await open(34),
    b = await open(42);
  const { userId } = await row(a);
  const auth = await app.db.authSession.create({
    data: { userId, terminalId: terminal },
  });
  const result = await app.http
    .post("/api/cash-sessions/" + a + "/close")
    .set("Authorization", app.sign(userId, auth.id))
    .send(body("QA108", 34, [b]));
  expect(result.status).toBe(403);
  expect((await row(a)).closedAt).toBeNull();
});

it("recalcula la última caja tras la sincronización y revisión de una venta offline de la primera", async () => {
  const a = await open(71, owner),
    b = await open(64);
  const category = await app.db.category.create({
    data: { name: "Prueba offline" },
  });
  const product = await app.db.product.create({
    data: {
      categoryId: category.id,
      name: "Artículo de prueba",
      sku: randomUUID(),
      taxRate: 0,
    },
  });
  const variant = await app.db.variant.create({
    data: {
      productId: product.id,
      sku: randomUUID(),
      barcode: randomUUID(),
      costAvg: 1,
      price: 25,
      stock: 3,
    },
  });
  const customer = await app.db.customer.create({
    data: { name: "Cliente de prueba offline" },
  });
  const offlineUuid = randomUUID();
  const capturedAt = new Date(Date.now() - 1000).toISOString();
  const payments = [
    { method: "card", amount: 25, approvalCode: "QA", cardLast4: "0000" },
  ];
  await close(a, "QA109", 150, [b]);
  await close(b, "QA109", 150, [a]);
  const sync = await app.post("/sales/sync", {
    sales: [
      {
        offlineUuid,
        customerId: customer.id,
        cashSessionId: a,
        capturedAt,
        items: [{ variantId: variant.id, qty: 1 }],
        payments,
      },
    ],
  });
  expect(sync.body.results[0].status).toBe("conflict");
  expect(sync.body.results[0].message).toMatch(/cerró/);
  const review = await app.post("/sales/offline-review/discard", {
    outcome: "delivered",
    offlineUuid,
    reason,
    detail: {
      receiptNumber: "QA",
      total: 25,
      items: [{ name: "Artículo de prueba", qty: 1 }],
      payments,
    },
  });
  expect(review.status, review.body.message).toBe(201);
  expect((await row(a)).expectedCard.toString()).toBe("96");
  expect(await card(a, b)).toEqual(["0", "-10"]);
});

it("con la bandera ausente rechaza la marca sin alterar el cierre individual", async () => {
  const a = await open(28),
    b = await open(14);
  delete process.env[flag];
  try {
    const result = await app.post(
      "/cash-sessions/" + a + "/close",
      body("QA110", 42, [b]),
    );
    expect(result.status).toBe(400);
    expect((await row(a)).closedAt).toBeNull();
    const single = await close(a, "QA110", 28);
    expect(single.closeDetails.sharedTerminal).toBeUndefined();
    expect(single.differenceCard.toString()).toBe("0");
  } finally {
    process.env[flag] = "true";
  }
});

it.each(["ausente", "otra sucursal"])(
  "no reserva una caja de referencia %s",
  async (mode) => {
    const a = await open(81);
    const other =
      mode === "ausente"
        ? randomUUID()
        : (
            await app.db.cashSession.create({
              data: {
                branchId: "qa-otra",
                userId: owner,
                registerId: "QA",
                openingAmount: 0,
              },
            })
          ).id;
    const batch = mode === "ausente" ? "QA111" : "QA112";
    const result = await app.post(
      "/cash-sessions/" + a + "/close",
      body(batch, 81, [other]),
    );
    expect(result.status).toBe(400);
    expect((await row(a)).closedAt).toBeNull();
    expect(
      await app.db.auditLog.count({
        where: { entityId: a, action: "shared_terminal" },
      }),
    ).toBe(0);
  },
);

it("serializa dos cierres simultáneos del mismo lote y solo uno reporta la diferencia", async () => {
  const a = await open(124),
    b = await open(220);
  await Promise.all([close(a, "QA113", 340, [b]), close(b, "QA113", 340, [a])]);
  const sessions = await Promise.all([row(a), row(b)]);
  const reporter = sessions.filter(
    (s) => s.closeDetails.sharedTerminal?.included === false,
  );
  expect(reporter).toHaveLength(1);
  expect(reporter[0].differenceCard.toString()).toBe("-4");
  expect(
    sessions.every((s) => s.closeDetails.sharedTerminal.pending === false),
  ).toBe(true);
  expect((await card(a, b)).sort()).toEqual(["-4", "0"]);
});
