// Antirrobo (hallazgos 5, 19, 22, 24 y 27 de QA nube, 22-nov): pruebas contra
// PostgreSQL real con la app Nest. Producto, empresa con administradora.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import { createRequire } from "node:module";
import { join, resolve } from "node:path";
import { startProductApp, TENANT } from "./setup/product-pg-app";

const root = resolve(import.meta.dirname, "..");
const { hash } = createRequire(join(root, "apps/api/package.json"))(
  "bcryptjs",
) as { hash: (s: string, n: number) => Promise<string> };

const id = (n: number) =>
  `70000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const OWNER = "30000000-0000-4000-8000-000000000002"; // permiso «*»
const TERMINAL = "30000000-0000-4000-8000-000000000004";
const SELLER = id(10);
const SELLER2 = id(12);
const SELLER3 = id(13);
const SELLER4 = id(14);
const MANAGER = id(11);
const MANAGER_PIN = "482913";
const SELLER_ROLE = [
  "catalog:read",
  "sale:write",
  "cash:write",
  "customers:write",
];
const MANAGER_ROLE = [
  ...SELLER_ROLE,
  "sale:manage",
  "expense:write",
  "alerts:write",
];

const CUSTOMER = id(800);
// Variantes del catálogo de la prueba: clave → precio (sin ITBIS).
const PRICE: Record<string, number> = { 1: 1500, 2: 2000, 3: 5000 };
let t: Awaited<ReturnType<typeof startProductApp>>;
let n = 0;
const bearer: Record<string, string> = {};
async function person(uid: string, name: string, perms: string[], pin: string) {
  const role = id(100 + ++n);
  await t.q(
    `INSERT INTO "Role" (id,"tenantId",name,permissions,"updatedAt") VALUES ($1::uuid,$2::uuid,$3,$4::text[],now())`,
    role,
    TENANT,
    "Rol " + name,
    perms,
  );
  await t.q(
    `INSERT INTO "User" (id,"tenantId",name,email,"passwordHash","pinHash","roleId","branchId","updatedAt")
     VALUES ($1::uuid,$2::uuid,$3,$4,'test-only',$5,$6::uuid,'main',now())`,
    uid,
    TENANT,
    name,
    name.toLowerCase().replace(/\s/g, "") + "@example.invalid",
    await hash(pin, 4),
    role,
  );
  const sid = id(200 + ++n);
  await t.q(
    `INSERT INTO "AuthSession" (id,"tenantId","userId","terminalId") VALUES ($1::uuid,$2::uuid,$3::uuid,$4::uuid)`,
    sid,
    TENANT,
    uid,
    TERMINAL,
  );
  bearer[uid] = t.sign(uid, sid);
}
const as = (uid: string, path: string, body?: unknown) =>
  t.http
    .post("/api" + path)
    .set("Authorization", uid === OWNER ? t.token : bearer[uid])
    .send(body ?? {});
// Caja abierta de `uid` con ventas ya cobradas: [método, monto].
async function cashWith(uid: string, pays: [string, number][], opening = 0) {
  const s = id(1000 + ++n);
  // Una sola caja abierta por persona: se cierra la que dejó la prueba anterior.
  await t.q(
    `UPDATE "CashSession" SET "closedAt"=now() WHERE "userId"=$1 AND "closedAt" IS NULL`,
    uid,
  );
  await t.q(
    `INSERT INTO "CashSession" (id,"tenantId","userId","registerId","openingAmount") VALUES ($1::uuid,$2::uuid,$3,$4,$5)`,
    s,
    TENANT,
    uid,
    TERMINAL,
    opening,
  );
  for (const [method, amount] of pays) {
    const sale = id(3000 + ++n);
    await t.q(
      `INSERT INTO "Sale" (id,"tenantId",number,"offlineUuid","sellerId",status,"cashSessionId",subtotal,"discountTotal","taxTotal",total,"costTotal","updatedAt") VALUES ($1::uuid,$2::uuid,$3,$1::uuid,$4::uuid,'completed',$5::uuid,$6,0,0,$6,$7,now())`,
      sale,
      TENANT,
      "AR-" + n,
      uid === OWNER ? OWNER : uid,
      s,
      amount,
      amount / 2,
    );
    await t.q(
      `INSERT INTO "Payment" (id,"tenantId","saleId","cashSessionId",method,amount,tendered,status) VALUES ($1::uuid,$2::uuid,$3::uuid,$4::uuid,$5,$6,$6,'ok')`,
      id(5000 + ++n),
      TENANT,
      sale,
      s,
      method,
      amount,
    );
  }
  return s;
}
const closedAt = async (s: string) =>
  (await t.q(`SELECT "closedAt" FROM "CashSession" WHERE id=$1::uuid`, s))[0]
    .closedAt;

const alertsOf = (type: string) =>
  t.q(`SELECT * FROM "Alert" WHERE type=$1 ORDER BY "createdAt"`, type);

beforeAll(async () => {
  t = await startProductApp("nexora_antirrobo");
  await person(SELLER, "Cajera Uno", SELLER_ROLE, "111111");
  await person(MANAGER, "Gerente Uno", MANAGER_ROLE, MANAGER_PIN);
  await person(SELLER2, "Cajera Dos", SELLER_ROLE, "222222");
  await person(SELLER3, "Cajera Tres", SELLER_ROLE, "333333");
  await person(SELLER4, "Cajera Cuatro", SELLER_ROLE, "444444");
  await t.q(
    `INSERT INTO "Settings" ("tenantId",id,data,"updatedAt") VALUES ($1::uuid,'main',$2::jsonb,now())`,
    TENANT,
    JSON.stringify({
      name: "Negocio Antirrobo",
      legalId: "",
      address: "Calle 1",
      phone: "8095550000",
      currency: "DOP",
      taxIncluded: true,
      sellerDiscountLimit: 10,
      cardFeePercent: 0,
      returnDays: 30,
      idleDays: 60,
      expiryDays: 60,
      lowMargin: 15,
      cashDifferenceLimit: 100,
      receiptWidth: "80",
      sessionTimeoutMinutes: 30,
    }),
  );
  await t.q(
    `INSERT INTO "ExpenseCategory" (id,"tenantId",name) VALUES ($1::uuid,$2::uuid,'Servicios')`,
    id(950),
    TENANT,
  );
  await t.q(
    `INSERT INTO "Customer" (id,"tenantId",name,"updatedAt") VALUES ($1::uuid,$2::uuid,'Cliente Antirrobo',now())`,
    CUSTOMER,
    TENANT,
  );
  await t.q(
    `INSERT INTO "Category" (id,"tenantId",name,"updatedAt") VALUES ($1::uuid,$2::uuid,'Antirrobo',now())`,
    id(900),
    TENANT,
  );
  await t.q(
    `INSERT INTO "Product" (id,"tenantId",name,sku,"categoryId","taxRate","updatedAt") VALUES ($1::uuid,$2::uuid,'Artículo antirrobo','P-AR',$3::uuid,0,now())`,
    id(901),
    TENANT,
    id(900),
  );
  for (const [k, price] of Object.entries(PRICE))
    await t.q(
      `INSERT INTO "Variant" (id,"tenantId","productId",sku,barcode,"costAvg",price,stock,"updatedAt") VALUES ($1::uuid,$2::uuid,$3::uuid,$4,$4,10,$5,10000,now())`,
      id(910 + Number(k)),
      TENANT,
      id(901),
      "V-AR-" + k,
      price,
    );
}, 180_000);
afterAll(async () => {
  await t?.stop();
});

describe("Hallazgo 5 · rótulo del estado de resultados", () => {
  it("la ganancia bruta dice «con ITBIS − costo» (la fórmula no cambia)", async () => {
    const day = new Date().toLocaleDateString("en-CA", {
      timeZone: "America/Santo_Domingo",
    });
    const r = await t.get(`/reports/income-statement?from=${day}&to=${day}`);
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    const row = r.body.rows.find((x: any) =>
      String(x.Concepto).startsWith("Ganancia bruta"),
    );
    expect(row.Concepto).toBe("Ganancia bruta (ventas con ITBIS − costo)");
  });
});

// Hallazgo 19 · cierre de caja con tarjeta: lote del verifón Y total del cierre
// de la terminal, para todos los roles y sin ruta para saltarlos.
describe("Hallazgo 19 · cierre con tarjeta exige lote y total de la terminal", () => {
  const LOTE = /número de lote/;
  const TOTAL = /total del cierre de la terminal/;
  const close = (uid: string, s: string, body: Record<string, unknown>) =>
    as(uid, `/cash-sessions/${s}/close`, {
      countedCash: 0,
      countedTransfer: 0,
      notes: "",
      ...body,
    });

  for (const [rol, uid] of [
    ["cajera", SELLER],
    ["gerencia", MANAGER],
    ["dueña", OWNER],
  ] as const)
    it(`${rol}: sin lote no cierra (400, mensaje en español), con lote y total sí`, async () => {
      const s = await cashWith(uid, [["card", 100]]);
      const sin = await close(uid, s, { countedCard: 100 });
      expect(sin.status, JSON.stringify(sin.body)).toBe(400);
      expect(sin.body.message).toMatch(LOTE);
      expect(await closedAt(s)).toBeNull();
      const con = await close(uid, s, {
        countedCard: 100,
        batchNumber: "L-77",
      });
      // La cajera y la gerencia cierran su propia caja: cuadra, no pide PIN.
      expect(con.status, JSON.stringify(con.body)).toBe(201);
      expect(await closedAt(s)).not.toBeNull();
    });

  for (const [rol, uid, boxOf, extra] of [
    [
      "cajera (con el PIN de un gerente)",
      SELLER,
      SELLER,
      { managerPin: MANAGER_PIN },
    ],
    ["gerencia (caja de otra persona)", MANAGER, SELLER, {}],
    ["dueña (caja de otra persona)", OWNER, SELLER, {}],
    ["dueña (su propia caja)", OWNER, OWNER, {}],
  ] as const)
    it(`${rol}: con lote pero sin total de la terminal (0) no cierra`, async () => {
      const s = await cashWith(boxOf, [["card", 100]]);
      const r = await close(uid, s, {
        countedCard: 0,
        batchNumber: "L-78",
        differenceReason: "No traje el voucher del verifón",
        notes: "Sin voucher",
        ...extra,
      });
      expect(r.status, JSON.stringify(r.body)).toBe(400);
      expect(r.body.message).toMatch(TOTAL);
      expect(await closedAt(s)).toBeNull();
    });

  it("cierre en nombre de otra persona (dueña o gerencia) tampoco salta el lote ni el total", async () => {
    for (const who of [OWNER, MANAGER]) {
      const s = await cashWith(SELLER, [["card", 100]]);
      const sinLote = await close(who, s, { countedCard: 100 });
      expect(sinLote.status).toBe(400);
      expect(sinLote.body.message).toMatch(LOTE);
      const sinTotal = await close(who, s, {
        countedCard: 0,
        batchNumber: "L-79",
        differenceReason: "Cierre de emergencia sin voucher",
      });
      expect(sinTotal.status).toBe(400);
      expect(sinTotal.body.message).toMatch(TOTAL);
      expect(await closedAt(s)).toBeNull();
      const ok = await close(who, s, { countedCard: 100, batchNumber: "L-79" });
      expect(ok.status, JSON.stringify(ok.body)).toBe(201);
    }
  });

  it("mixta (efectivo + tarjeta) exige lote y total igual que solo tarjeta", async () => {
    const s = await cashWith(SELLER, [
      ["cash", 60],
      ["card", 40],
    ]);
    const base = { countedCash: 60, differenceReason: "" };
    const a = await close(SELLER, s, { ...base, countedCard: 40 });
    expect(a.body.message).toMatch(LOTE);
    const b = await close(SELLER, s, {
      ...base,
      countedCard: 0,
      batchNumber: "L-80",
      managerPin: MANAGER_PIN,
      notes: "Sin voucher",
      differenceReason: "No hay voucher de la terminal",
    });
    expect(b.status).toBe(400);
    expect(b.body.message).toMatch(TOTAL);
    const c = await close(SELLER, s, {
      ...base,
      countedCard: 40,
      batchNumber: "L-80",
    });
    expect(c.status, JSON.stringify(c.body)).toBe(201);
  });

  it("sin ventas con tarjeta no se pide lote ni total", async () => {
    const s = await cashWith(SELLER, [["cash", 100]]);
    const r = await close(SELLER, s, { countedCash: 100, countedCard: 0 });
    expect(r.status, JSON.stringify(r.body)).toBe(201);
  });
});

// Hallazgo 22 · devolución en efectivo alta hecha por alguien sin permiso «*».
describe("Hallazgo 22 · alerta por devolución en efectivo de gerencia", () => {
  // Venta de `price` cobrada con `method` por la cajera, y su devolución.
  async function sellAndReturn(
    who: string,
    variant: 1 | 2 | 3,
    soldWith: "cash" | "card",
    refundMethod: "cash" | "card",
  ) {
    const sellerCash = await cashWith(SELLER, []);
    const price = PRICE[variant];
    const sale = await as(SELLER, "/sales", {
      offlineUuid: randomUUID(),
      customerId: CUSTOMER,
      cashSessionId: sellerCash,
      items: [{ variantId: id(910 + variant), qty: 1 }],
      payments: [
        soldWith === "cash"
          ? { method: "cash", amount: price }
          : {
              method: "card",
              amount: price,
              cardLast4: "4242",
              approvalCode: "AR",
            },
      ],
    });
    expect(sale.status, JSON.stringify(sale.body)).toBe(201);
    const refundCash = await cashWith(who, [], 100000);
    const r = await as(who, "/returns", {
      operationId: randomUUID(),
      saleId: sale.body.id,
      cashSessionId: refundCash,
      reason: "Cliente devolvió",
      refundMethod,
      items: [{ saleItemId: sale.body.items[0].id, qty: 1, restock: true }],
    });
    return { r, sale: sale.body };
  }
  const returnCashAlerts = () => alertsOf("return_cash_high");

  it("gerencia devuelve RD$ 5,000 en efectivo: alerta alta con nota, venta, monto y nombre; la devolución sí se hace", async () => {
    const { r, sale } = await sellAndReturn(MANAGER, 3, "cash", "cash");
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    const alerts = await returnCashAlerts();
    expect(alerts).toHaveLength(1);
    expect(alerts[0]).toMatchObject({
      severity: "high",
      status: "new",
      key: "return-cash:" + r.body.id,
      entityId: sale.id,
    });
    expect(alerts[0].message).toContain(r.body.number);
    expect(alerts[0].message).toContain(sale.number);
    expect(alerts[0].message).toContain("5,000.00");
    expect(alerts[0].message).toContain("Gerente Uno");
    // Nada sensible de más: ni cliente ni motivo.
    expect(alerts[0].message).not.toContain("Cliente");
  });

  it("justo en el umbral (RD$ 2,000) también avisa; por debajo (RD$ 1,500) no", async () => {
    const before = (await returnCashAlerts()).length;
    expect((await sellAndReturn(MANAGER, 1, "cash", "cash")).r.status).toBe(
      201,
    );
    expect(await returnCashAlerts()).toHaveLength(before);
    const edge = await sellAndReturn(MANAGER, 2, "cash", "cash");
    expect(edge.r.status).toBe(201);
    expect(await returnCashAlerts()).toHaveLength(before + 1);
  });

  it("la dueña («*») no genera la alerta, ni un reembolso que no es en efectivo", async () => {
    const before = (await returnCashAlerts()).length;
    expect((await sellAndReturn(OWNER, 3, "cash", "cash")).r.status).toBe(201);
    expect((await sellAndReturn(MANAGER, 3, "card", "card")).r.status).toBe(
      201,
    );
    expect(await returnCashAlerts()).toHaveLength(before);
  });

  it("el umbral se configura en los ajustes (returnCashAlertLimit, por defecto 2,000)", async () => {
    const settings = await t.get("/settings");
    expect(settings.status, JSON.stringify(settings.body)).toBe(200);
    expect(settings.body.returnCashAlertLimit).toBe(2000);
    const put = await t.http
      .put("/api/settings")
      .set("Authorization", t.token)
      .send({ ...settings.body, returnCashAlertLimit: 1000 });
    expect(put.status, JSON.stringify(put.body)).toBe(200);
    expect((await t.get("/settings")).body.returnCashAlertLimit).toBe(1000);
    const before = (await returnCashAlerts()).length;
    expect((await sellAndReturn(MANAGER, 1, "cash", "cash")).r.status).toBe(
      201,
    );
    expect(await returnCashAlerts()).toHaveLength(before + 1);
    // Guardar otros ajustes sin la clave no la pierde.
    const { returnCashAlertLimit: _drop, ...without } = (
      await t.get("/settings")
    ).body;
    await t.http
      .put("/api/settings")
      .set("Authorization", t.token)
      .send(without);
    expect((await t.get("/settings")).body.returnCashAlertLimit).toBe(1000);
  });
});

// Hallazgo 24 · faltantes acumulados de una persona en 7 días.
describe("Hallazgo 24 · alerta por faltantes acumulados (7 días)", () => {
  const shortfalls = () => alertsOf("shortfall_week");
  // Caja ya cerrada hace `days` días con esos faltantes (efectivo y tarjeta).
  async function closedBefore(
    uid: string,
    days: number,
    cash: number,
    card = 0,
  ) {
    await t.q(
      `INSERT INTO "CashSession" (id,"tenantId","userId","registerId","openingAmount","openedAt","closedAt","differenceCash","differenceCard","difference") VALUES ($1::uuid,$2::uuid,$3,$4,0,now() - ($5 || ' days')::interval - interval '1 hour',now() - ($5 || ' days')::interval,$6,$7,$8)`,
      id(1000 + ++n),
      TENANT,
      uid,
      TERMINAL,
      String(days),
      -cash,
      -card,
      -(cash + card),
    );
  }
  // La cajera vende `sold` en efectivo y cuenta `counted`: falta (o sobra) la diferencia.
  async function closeWith(
    uid: string,
    sold: number,
    counted: number,
    extra = {},
  ) {
    const s = await cashWith(uid, [["cash", sold]]);
    const r = await as(uid, `/cash-sessions/${s}/close`, {
      countedCash: counted,
      countedCard: 0,
      countedTransfer: 0,
      notes: "Cierre con diferencia",
      differenceReason: "No supe explicar la diferencia del turno",
      managerPin: MANAGER_PIN,
      ...extra,
    });
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    return s;
  }

  it("suma faltantes de 7 días (no los de hace 8), avisa al llegar a RD$ 500 y no bloquea el cierre", async () => {
    await closedBefore(SELLER2, 9, 900); // fuera de la ventana
    await closedBefore(SELLER2, 2, 200, 100); // dentro: 300
    const first = await closeWith(SELLER2, 300, 150); // falta 150 → 450
    expect(await shortfalls()).toHaveLength(0);
    const second = await closeWith(SELLER2, 100, 50); // falta 50 → 500
    const alerts = await shortfalls();
    expect(alerts).toHaveLength(1);
    expect(alerts[0]).toMatchObject({
      severity: "high",
      status: "new",
      key: "shortfall-week:" + second,
      entityId: second,
    });
    expect(alerts[0].message).toContain("Cajera Dos");
    expect(alerts[0].message).toContain("500.00");
    expect(alerts[0].message).not.toContain(first);
    // Un cierre con sobrante no suma ni avisa de nuevo.
    await closeWith(SELLER2, 100, 400);
    expect(await shortfalls()).toHaveLength(1);
  });

  it("el faltante de tarjeta también cuenta", async () => {
    const s = await cashWith(SELLER3, [["card", 1000]]);
    const r = await as(SELLER3, `/cash-sessions/${s}/close`, {
      countedCash: 0,
      countedCard: 400,
      countedTransfer: 0,
      batchNumber: "L-24",
      notes: "Voucher menor",
      differenceReason: "El verifón imprimió menos que el sistema",
      managerPin: MANAGER_PIN,
    });
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    const alerts = (await shortfalls()).filter((a: any) => a.entityId === s);
    expect(alerts).toHaveLength(1);
    expect(alerts[0].message).toContain("600.00");
  });

  it("el umbral se configura (shortfallWeekLimit, por defecto 500)", async () => {
    const settings = (await t.get("/settings")).body;
    expect(settings.shortfallWeekLimit).toBe(500);
    const put = await t.http
      .put("/api/settings")
      .set("Authorization", t.token)
      .send({ ...settings, shortfallWeekLimit: 1000 });
    expect(put.status, JSON.stringify(put.body)).toBe(200);
    const s = await closeWith(SELLER4, 700, 100); // falta 600 < 1000
    expect(
      (await shortfalls()).filter((a: any) => a.entityId === s),
    ).toHaveLength(0);
    await t.http
      .put("/api/settings")
      .set("Authorization", t.token)
      .send({ ...settings, shortfallWeekLimit: 500 });
  });
});

// Hallazgo 27 · gasto alto de alguien sin permiso «*» (solo la alerta).
describe("Hallazgo 27 · alerta por gasto alto", () => {
  const expenseAlerts = () => alertsOf("expense_high");
  const spend = (uid: string, amount: number) =>
    as(uid, "/expenses", {
      operationId: randomUUID(),
      categoryId: id(950),
      amount,
      description: "Pago de servicio del local",
      method: "cash",
    });

  it("gerencia registra RD$ 5,000: el gasto se guarda y la dueña recibe una alerta alta", async () => {
    const r = await spend(MANAGER, 5000);
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    const alerts = await expenseAlerts();
    expect(alerts).toHaveLength(1);
    expect(alerts[0]).toMatchObject({
      severity: "high",
      status: "new",
      key: "expense-high:" + r.body.id,
      entityId: r.body.id,
    });
    expect(alerts[0].message).toContain("5,000.00");
    expect(alerts[0].message).toContain("Gerente Uno");
    expect(alerts[0].message).toContain("Servicios");
    // Nada de más: ni la descripción libre ni el comprobante.
    expect(alerts[0].message).not.toContain("Pago de servicio");
  });

  it("por debajo del umbral no avisa; la dueña («*») no genera la alerta", async () => {
    const before = (await expenseAlerts()).length;
    expect((await spend(MANAGER, 4999.99)).status).toBe(201);
    expect((await spend(OWNER, 9000)).status).toBe(201);
    expect(await expenseAlerts()).toHaveLength(before);
  });

  it("repetir el mismo gasto (misma operationId) no duplica la alerta", async () => {
    const operationId = randomUUID();
    const body = {
      operationId,
      categoryId: id(950),
      amount: 6000,
      description: "Reintento del mismo gasto",
      method: "transfer",
    };
    const before = (await expenseAlerts()).length;
    const a = await as(MANAGER, "/expenses", body);
    const b = await as(MANAGER, "/expenses", body);
    expect([a.status, b.status]).toEqual([201, 201]);
    expect(b.body.id).toBe(a.body.id);
    expect(await expenseAlerts()).toHaveLength(before + 1);
  });

  it("el umbral se configura (expenseAlertLimit, por defecto 5,000)", async () => {
    const settings = (await t.get("/settings")).body;
    expect(settings.expenseAlertLimit).toBe(5000);
    const put = await t.http
      .put("/api/settings")
      .set("Authorization", t.token)
      .send({ ...settings, expenseAlertLimit: 800 });
    expect(put.status, JSON.stringify(put.body)).toBe(200);
    const before = (await expenseAlerts()).length;
    expect((await spend(MANAGER, 800)).status).toBe(201);
    expect(await expenseAlerts()).toHaveLength(before + 1);
  });
});
