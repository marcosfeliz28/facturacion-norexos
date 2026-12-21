// Antirrobo (hallazgos 5, 19, 22, 24 y 27 de QA nube, 22-nov): pruebas contra
// PostgreSQL real con la app Nest. Producto, empresa con administradora.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join, resolve } from "node:path";
import { returnCashAlerts } from "../apps/api/src/antirrobo";
import { tenantScope } from "../apps/api/src/tenant-context";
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
const SELLER5 = id(15);
const SELLER6 = id(16);
const SELLER7 = id(17);
const TENANT_B = id(990);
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
const PRICE: Record<string, number> = { 1: 1500, 2: 2000, 3: 5000, 4: 1900 };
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
  await person(SELLER5, "Cajera Cinco", SELLER_ROLE, "555555");
  await person(SELLER6, "Cajera Seis", SELLER_ROLE, "666666");
  await person(SELLER7, "Cajera Siete", SELLER_ROLE, "777777");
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
  // Auditoría de dinero (18-dic): la cifra es grossProfit = ventas SIN ITBIS −
  // costo; el rótulo «con ITBIS» decía lo contrario. Se corrige el rótulo, la
  // fórmula no cambia.
  it("la ganancia bruta dice «sin ITBIS − costo» (la fórmula no cambia)", async () => {
    const day = new Date().toLocaleDateString("en-CA", {
      timeZone: "America/Santo_Domingo",
    });
    const r = await t.get(`/reports/income-statement?from=${day}&to=${day}`);
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    const row = r.body.rows.find((x: any) =>
      String(x.Concepto).startsWith("Ganancia bruta"),
    );
    expect(row.Concepto).toBe("Ganancia bruta (ventas sin ITBIS − costo)");
  });
});

// Hallazgo 19 · cierre de caja con tarjeta: lote del verifón Y total del cierre
// de la terminal, para todos los roles y sin ruta para saltarlos.
describe("Hallazgo 19 · cierre con tarjeta exige lote y total de la terminal", () => {
  const LOTE = /número de lote/;
  const close = (uid: string, s: string, body: Record<string, unknown>) =>
    as(uid, `/cash-sessions/${s}/close`, {
      countedCash: 0,
      countedTransfer: 0,
      notes: "",
      ...body,
    });

  // GUARDIA (pasaba antes de 5f0a291b, protege lo que ya existía): el lote.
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

  const zeroAlerts = (s: string) =>
    t.q(
      `SELECT * FROM "Alert" WHERE type='card_zero_close' AND "entityId"=$1`,
      s,
    );
  // Total 0 con tarjeta esperada: no se bloquea, pero exige justificación y
  // PIN por el camino de descuadre de siempre (la dueña solo justificación),
  // el lote (o «SIN LOTE») y deja marca en el cierre y alerta.
  // (Prueba nueva de comportamiento: fallaba antes de 5f0a291b.)
  for (const [rol, uid, boxOf, extra, pinNeeded] of [
    ["cajera", SELLER, SELLER, { managerPin: MANAGER_PIN }, true],
    ["gerencia (caja de otra persona)", MANAGER, SELLER, {}, false],
    ["dueña (caja de otra persona)", OWNER, SELLER, {}, false],
    ["dueña (su propia caja)", OWNER, OWNER, {}, false],
  ] as const)
    it(`${rol}: total de la terminal en 0 cierra solo con justificación${pinNeeded ? " y PIN" : ""}, y deja marca y alerta`, async () => {
      const s = await cashWith(boxOf, [["card", 100]]);
      const base = {
        countedCard: 0,
        notes: "Sin voucher",
        batchNumber: "L-ZERO",
      };
      const sinMotivo = await close(uid, s, { ...base, ...extra });
      expect(sinMotivo.status, JSON.stringify(sinMotivo.body)).toBe(400);
      // El mensaje de siempre del descuadre, sin nada especial del esperado.
      expect(sinMotivo.body.message).toMatch(/justificación del descuadre/);
      expect(await closedAt(s)).toBeNull();
      if (pinNeeded) {
        const sinPin = await close(uid, s, {
          ...base,
          differenceReason: "El verifón anuló el cobro",
        });
        expect(sinPin.status).toBe(400);
        expect(sinPin.body.message).toMatch(/PIN de un gerente/);
        expect(await closedAt(s)).toBeNull();
      }
      const r = await close(uid, s, {
        ...base,
        differenceReason: "El verifón anuló el cobro",
        ...extra,
      });
      expect(r.status, JSON.stringify(r.body)).toBe(201);
      const [row] = await t.q(
        `SELECT "closeDetails" FROM "CashSession" WHERE id=$1::uuid`,
        s,
      );
      expect(row.closeDetails.cardZeroClose.justifiedBy.id).toBe(uid);
      expect(row.closeDetails.cardZeroClose.reason).toContain("verifón");
      const alerts = await zeroAlerts(s);
      expect(alerts).toHaveLength(1);
      expect(alerts[0]).toMatchObject({ severity: "high", status: "new" });
      expect(alerts[0].message).toContain("tarjeta en cero");
    });

  it("el lote se exige aunque el total sea 0 (mismo mensaje); con lote real y total 0 cierra por el descuadre", async () => {
    const s = await cashWith(OWNER, [["card", 100]]);
    const sinLote = await close(OWNER, s, {
      countedCard: 0,
      differenceReason: "El verifón anuló el cobro",
      notes: "x",
    });
    expect(sinLote.status).toBe(400);
    expect(sinLote.body.message).toMatch(LOTE);
    const ok = await close(OWNER, s, {
      countedCard: 0,
      batchNumber: "L-ZERO",
      differenceReason: "El verifón anuló el cobro",
      notes: "x",
    });
    expect(ok.status, JSON.stringify(ok.body)).toBe(201);
  });

  it("cierre en nombre de otra persona con total 0: queda marcado, con alerta que dice quién cerró", async () => {
    const s = await cashWith(SELLER7, [["card", 100]]);
    const r = await close(OWNER, s, {
      countedCard: 0,
      batchNumber: "SIN LOTE",
      notes: "Cierre de emergencia",
      differenceReason: "La cajera se fue y el verifón anuló el cobro",
    });
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    const [alert] = await zeroAlerts(s);
    expect(alert.message).toContain("Cajera Siete");
    expect(alert.message).toContain("cerrada por QA");
    const [row] = await t.q(
      `SELECT "closeDetails" FROM "CashSession" WHERE id=$1::uuid`,
      s,
    );
    expect(row.closeDetails.cardZeroClose.justifiedBy.id).toBe(OWNER);
  });

  it("si falla la creación de la alerta, el cierre queda marcado y se puede reconstruir", async () => {
    await t.q(
      `CREATE OR REPLACE FUNCTION antirrobo_cero() RETURNS trigger AS $$ BEGIN RAISE EXCEPTION 'falla de prueba'; END $$ LANGUAGE plpgsql`,
    );
    await t.q(
      `CREATE TRIGGER antirrobo_cero BEFORE INSERT OR UPDATE ON "Alert" FOR EACH ROW WHEN (NEW.type = 'card_zero_close') EXECUTE FUNCTION antirrobo_cero()`,
    );
    try {
      const s = await cashWith(OWNER, [["card", 100]]);
      const r = await close(OWNER, s, {
        countedCard: 0,
        batchNumber: "SIN LOTE",
        notes: "Sin voucher",
        differenceReason: "El verifón anuló el cobro",
      });
      expect(r.status, JSON.stringify(r.body)).toBe(201);
      expect(await zeroAlerts(s)).toHaveLength(0);
      const found = await t.q(
        `SELECT id FROM "CashSession" WHERE "closeDetails" ? 'cardZeroClose' AND id=$1::uuid`,
        s,
      );
      expect(found).toHaveLength(1);
    } finally {
      await t.q(`DROP TRIGGER IF EXISTS antirrobo_cero ON "Alert"`);
    }
  });

  it("esperado de tarjeta negativo (devolución a tarjeta de una venta de otra caja): no queda atrapada, cierra por el camino de descuadre", async () => {
    const x = await cardSale(SELLER, 5000);
    // La gerencia devuelve esa venta en SU caja: allí el esperado de tarjeta es -5,000.
    const managerCash = await cashWith(MANAGER, []);
    const r = await as(MANAGER, "/returns", {
      operationId: randomUUID(),
      saleId: x.sale.id,
      cashSessionId: managerCash,
      reason: "Devolución de otra caja",
      refundMethod: "card",
      items: [{ saleItemId: x.sale.items[0].id, qty: 1, restock: true }],
    });
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    const sinMotivo = await close(OWNER, managerCash, { countedCard: 0 });
    expect(sinMotivo.status).toBe(400);
    expect(sinMotivo.body.message).toMatch(/justificación del descuadre/);
    const ok = await close(OWNER, managerCash, {
      countedCard: 0,
      notes: "Devolución de una venta de otra caja",
      differenceReason: "Se devolvió a tarjeta una venta cobrada en otra caja",
    });
    expect(ok.status, JSON.stringify(ok.body)).toBe(201);
  });

  it("no existe el pago con tarjeta en dólares (el esquema solo admite dólares en efectivo)", async () => {
    const s = await cashWith(SELLER6, []);
    const r = await as(SELLER6, "/sales", {
      offlineUuid: randomUUID(),
      customerId: CUSTOMER,
      cashSessionId: s,
      items: [{ variantId: id(910 + 1), qty: 1 }],
      payments: [
        {
          method: "card",
          amount: PRICE[1],
          currency: "USD",
          amountUsd: 25,
          usdRate: 60,
          cardLast4: "4242",
        },
      ],
    });
    expect(r.status).toBe(400);
  });

  // GUARDIA: el cierre en nombre de otra persona ya exigía el lote.
  it("cierre en nombre de otra persona (dueña o gerencia) no salta el lote", async () => {
    for (const who of [OWNER, MANAGER]) {
      const s = await cashWith(SELLER, [["card", 100]]);
      const sinLote = await close(who, s, { countedCard: 100 });
      expect(sinLote.status).toBe(400);
      expect(sinLote.body.message).toMatch(LOTE);
      expect(await closedAt(s)).toBeNull();
      const ok = await close(who, s, { countedCard: 100, batchNumber: "L-79" });
      expect(ok.status, JSON.stringify(ok.body)).toBe(201);
    }
  });

  const attemptsOf = async (s: string) =>
    (
      await t.q(
        `SELECT "failedAttempts" FROM "AuthAttempt" WHERE key=$1`,
        "cash-close:" + s,
      )
    )[0]?.failedAttempts ?? 0;

  it("el lote vacío (olvido) da el mismo mensaje con cualquier total y NO cuenta como intento fallido", async () => {
    const s = await cashWith(SELLER4, [["card", 100]]);
    const msgs = new Set<string>();
    for (const countedCard of [100, 55, 1, 100])
      msgs.add((await close(SELLER4, s, { countedCard })).body.message);
    expect(msgs.size).toBe(1);
    expect(await attemptsOf(s)).toBe(0);
    // Un olvido honesto no empuja a PIN: con el lote y el total correcto cierra.
    const ok = await close(SELLER4, s, {
      countedCard: 100,
      batchNumber: "L-81",
    });
    expect(ok.status, JSON.stringify(ok.body)).toBe(201);
  });

  it("los totales incorrectos siguen contando como siempre: tras 2, hasta el conteo bueno pide PIN", async () => {
    const s = await cashWith(SELLER4, [["card", 100]]);
    for (const countedCard of [55, 56]) {
      const r = await close(SELLER4, s, { countedCard, batchNumber: "L-82" });
      expect(r.status).toBe(400);
    }
    expect(await attemptsOf(s)).toBe(2);
    const bueno = await close(SELLER4, s, {
      countedCard: 100,
      batchNumber: "L-82",
    });
    expect(bueno.status, JSON.stringify(bueno.body)).toBe(400);
    expect(await closedAt(s)).toBeNull();
    const ok = await close(SELLER4, s, {
      countedCard: 100,
      batchNumber: "L-82",
      managerPin: MANAGER_PIN,
      differenceReason: "Dos intentos de cierre fallidos antes",
      notes: "Cierre tras intentos",
    });
    expect(ok.status, JSON.stringify(ok.body)).toBe(201);
  });

  // «SIN LOTE»: solo con pagos con tarjeta, siempre con justificación y PIN
  // (la dueña, solo justificación), cuadre o no el total; deja noBatch y alerta.
  const noBatchAlerts = (s: string) =>
    t.q(
      `SELECT * FROM "Alert" WHERE type='card_batch_missing' AND "entityId"=$1`,
      s,
    );
  const closeDetails = async (s: string) =>
    (
      await t.q(`SELECT "closeDetails" FROM "CashSession" WHERE id=$1::uuid`, s)
    )[0].closeDetails;
  const REASON = "El verifón anuló el cobro y no imprimió lote";

  it("SIN LOTE sin pagos con tarjeta no vale (400)", async () => {
    const s = await cashWith(SELLER5, [["cash", 100]]);
    const r = await close(SELLER5, s, {
      countedCash: 100,
      countedCard: 0,
      batchNumber: "SIN LOTE",
      differenceReason: REASON,
      managerPin: MANAGER_PIN,
    });
    expect(r.status).toBe(400);
    expect(r.body.message).toMatch(/SIN LOTE/);
    expect(await closedAt(s)).toBeNull();
  });

  it("cajera: sin PIN o con justificación corta se rechaza con el MISMO mensaje; en minúsculas y con espacios, con PIN, cierra y deja noBatch y alerta", async () => {
    const s = await cashWith(SELLER5, [["card", 100]]);
    const base = { countedCard: 100, notes: "Sin lote" };
    const msgs = new Set<string>();
    const sinPin = await close(SELLER5, s, {
      ...base,
      batchNumber: "SIN LOTE",
      differenceReason: REASON,
    });
    const corta = await close(SELLER5, s, {
      ...base,
      batchNumber: "SIN LOTE",
      differenceReason: "anuló",
      managerPin: MANAGER_PIN,
    });
    for (const r of [sinPin, corta]) {
      expect(r.status).toBe(400);
      msgs.add(r.body.message);
    }
    expect(msgs.size).toBe(1);
    expect(await closedAt(s)).toBeNull();
    const ok = await close(SELLER5, s, {
      ...base,
      batchNumber: "  sin   LOTE ",
      differenceReason: REASON,
      managerPin: MANAGER_PIN,
    });
    expect(ok.status, JSON.stringify(ok.body)).toBe(201);
    const details = await closeDetails(s);
    // Cuadra el total y aun así queda el motivo, quién cerró y quién aprobó.
    expect(details.noBatch).toMatchObject({
      reason: REASON,
      by: { id: SELLER5 },
      approvedBy: MANAGER,
    });
    const [alert] = await noBatchAlerts(s);
    expect(alert).toMatchObject({ severity: "high", status: "new" });
    expect(alert.message).toContain("Falta lote");
    expect(alert.message).toContain(REASON);
  });

  // Lotes basura: se normalizan (sin espacios, puntos, barras, guiones ni
  // mayúsculas) y valen como «SIN LOTE», con todas sus exigencias.
  for (const junk of [
    "SINLOTE",
    "S/L",
    "N/A",
    "-",
    "0",
    "xx",
    "no hay",
    "Null",
  ])
    it(`lote basura «${junk}»: pide justificación y PIN, deja noBatch y alerta`, async () => {
      const s = await cashWith(SELLER5, [["card", 100]]);
      const base = { countedCard: 100, batchNumber: junk, notes: "Sin lote" };
      const sinPin = await close(SELLER5, s, {
        ...base,
        differenceReason: REASON,
      });
      expect(sinPin.status, JSON.stringify(sinPin.body)).toBe(400);
      expect(sinPin.body.message).toMatch(/SIN LOTE/);
      const ok = await close(SELLER5, s, {
        ...base,
        differenceReason: REASON,
        managerPin: MANAGER_PIN,
      });
      expect(ok.status, JSON.stringify(ok.body)).toBe(201);
      expect((await closeDetails(s)).noBatch).toMatchObject({ reason: REASON });
      expect(await noBatchAlerts(s)).toHaveLength(1);
    });

  // Lotes reales cortos: cierran normal, sin justificación ni PIN.
  for (const real of ["12", "A7", "4081234"])
    it(`lote real corto «${real}» cierra normal`, async () => {
      const s = await cashWith(SELLER5, [["card", 100]]);
      const r = await close(SELLER5, s, {
        countedCard: 100,
        batchNumber: real,
      });
      expect(r.status, JSON.stringify(r.body)).toBe(201);
      expect((await closeDetails(s)).noBatch).toBeUndefined();
      expect(await noBatchAlerts(s)).toHaveLength(0);
    });

  it("la alerta «Falta lote» de SIN LOTE va dentro del cierre: aunque falle la creación de otras alertas, queda noBatch y alerta", async () => {
    await t.q(
      `CREATE OR REPLACE FUNCTION antirrobo_otras() RETURNS trigger AS $$ BEGIN RAISE EXCEPTION 'falla de prueba'; END $$ LANGUAGE plpgsql`,
    );
    await t.q(
      `CREATE TRIGGER antirrobo_otras BEFORE INSERT OR UPDATE ON "Alert" FOR EACH ROW WHEN (NEW.type IN ('card_zero_close','shortfall_week','return_cash_high','expense_high')) EXECUTE FUNCTION antirrobo_otras()`,
    );
    try {
      const s = await cashWith(SELLER6, [["card", 100]]);
      const r = await close(OWNER, s, {
        countedCard: 100,
        batchNumber: "S/L",
        notes: "Cierre de emergencia",
        differenceReason: REASON,
      });
      expect(r.status, JSON.stringify(r.body)).toBe(201);
      expect((await closeDetails(s)).noBatch).toMatchObject({ reason: REASON });
      expect(await noBatchAlerts(s)).toHaveLength(1);
    } finally {
      await t.q(`DROP TRIGGER IF EXISTS antirrobo_otras ON "Alert"`);
    }
  });

  it("dueña: con justificación cierra y deja noBatch y alerta; sin ella no", async () => {
    const s = await cashWith(SELLER6, [["card", 100]]);
    const base = {
      countedCard: 100,
      batchNumber: "SIN LOTE",
      notes: "Cierre de emergencia",
    };
    expect((await close(OWNER, s, base)).status).toBe(400);
    const ok = await close(OWNER, s, { ...base, differenceReason: REASON });
    expect(ok.status, JSON.stringify(ok.body)).toBe(201);
    expect((await closeDetails(s)).noBatch).toMatchObject({
      reason: REASON,
      approvedBy: OWNER,
    });
    expect(await noBatchAlerts(s)).toHaveLength(1);
  });

  it("lote real con total 0 y tarjeta esperada: cierra por el camino del descuadre (sin noBatch)", async () => {
    const s = await cashWith(SELLER7, [["card", 100]]);
    const r = await close(SELLER7, s, {
      countedCard: 0,
      batchNumber: "L-REAL",
      notes: "Sin voucher",
      differenceReason: REASON,
      managerPin: MANAGER_PIN,
    });
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    expect((await closeDetails(s)).noBatch).toBeUndefined();
    expect((await closeDetails(s)).cardZeroClose).toBeDefined();
  });

  it("el orden de las respuestas no revela el total: correcto o incorrecto, con el mismo SIN LOTE corto, da el mismo mensaje y el mismo conteo", async () => {
    const a = await cashWith(SELLER2, [["card", 100]]);
    const b = await cashWith(SELLER3, [["card", 100]]);
    const ra = await close(SELLER2, a, {
      countedCard: 100,
      batchNumber: "SIN LOTE",
      differenceReason: "corto",
    });
    const rb = await close(SELLER3, b, {
      countedCard: 3,
      batchNumber: "SIN LOTE",
      differenceReason: "corto",
    });
    expect([ra.status, rb.status]).toEqual([400, 400]);
    expect(ra.body.message).toBe(rb.body.message);
    expect(await attemptsOf(a)).toBe(1);
    expect(await attemptsOf(b)).toBe(1);
  });

  // Ventas reales por la API (cajera) y su devolución o anulación (gerencia).
  async function cardSale(uid: string, amount: number, opening = 0) {
    const sellerCash = await cashWith(uid, [], opening);
    const sale = await as(uid, "/sales", {
      offlineUuid: randomUUID(),
      customerId: CUSTOMER,
      cashSessionId: sellerCash,
      items: [{ variantId: id(910 + 3), qty: 1 }],
      payments: [
        {
          method: "card",
          amount: PRICE[3],
          cardLast4: "4242",
          approvalCode: "AR",
        },
      ],
    });
    expect(sale.status, JSON.stringify(sale.body)).toBe(201);
    return { cash: sellerCash, sale: sale.body, amount };
  }
  const refund = (
    who: string,
    x: { cash: string; sale: any },
    method: "cash" | "card" | "credit_note",
    extra: Record<string, unknown> = {},
  ) =>
    as(who, "/returns", {
      operationId: randomUUID(),
      saleId: x.sale.id,
      cashSessionId: x.cash,
      reason: "Cliente devolvió",
      refundMethod: method,
      items: [{ saleItemId: x.sale.items[0].id, qty: 1, restock: true }],
      ...extra,
    });

  it("tarjeta devuelta por completo a tarjeta: el esperado es 0, no se pide total, pero el lote sí (hubo pagos con tarjeta)", async () => {
    const x = await cardSale(SELLER, 5000);
    const r = await refund(MANAGER, x, "card");
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    const sinLote = await close(SELLER, x.cash, { countedCard: 0 });
    expect(sinLote.status).toBe(400);
    expect(sinLote.body.message).toMatch(LOTE);
    const c = await close(SELLER, x.cash, {
      countedCard: 0,
      batchNumber: "L-RET",
      differenceReason: "Cobro devuelto por completo a tarjeta",
    });
    expect(c.status, JSON.stringify(c.body)).toBe(201);
    expect(await zeroAlerts(x.cash)).toHaveLength(0);
  });

  it("tarjeta devuelta en efectivo, total real 0: cierra con justificación y PIN, con alerta", async () => {
    const x = await cardSale(SELLER, 5000, 5000);
    const r = await refund(MANAGER, x, "cash", { managerPin: "111111" });
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    const sinNada = await close(SELLER, x.cash, { countedCard: 0 });
    expect(sinNada.status).toBe(400);
    const sinPin = await close(SELLER, x.cash, {
      countedCard: 0,
      batchNumber: "L-RET",
      differenceReason: "El verifón anuló el cobro y se devolvió en efectivo",
    });
    expect(sinPin.status).toBe(400);
    expect(await closedAt(x.cash)).toBeNull();
    const c = await close(SELLER, x.cash, {
      countedCard: 0,
      batchNumber: "L-RET",
      notes: "Cobro anulado en el verifón",
      differenceReason: "El verifón anuló el cobro y se devolvió en efectivo",
      managerPin: MANAGER_PIN,
    });
    expect(c.status, JSON.stringify(c.body)).toBe(201);
    expect(await zeroAlerts(x.cash)).toHaveLength(1);
  });

  it("tarjeta devuelta con nota de crédito, total real 0: también tiene salida (con rastro)", async () => {
    const x = await cardSale(SELLER, 5000);
    const r = await refund(MANAGER, x, "credit_note");
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    const c = await close(OWNER, x.cash, {
      countedCard: 0,
      batchNumber: "SIN LOTE",
      notes: "Nota de crédito por cobro anulado",
      differenceReason: "Nota de crédito por cobro anulado en el verifón",
    });
    expect(c.status, JSON.stringify(c.body)).toBe(201);
    expect(await zeroAlerts(x.cash)).toHaveLength(1);
  });

  it("venta con tarjeta anulada: el esperado es 0 y cierra sin total ni lote", async () => {
    const x = await cardSale(SELLER, 5000);
    const v = await as(OWNER, `/sales/${x.sale.id}/void`, {
      reason: "Error de cobro",
    });
    expect(v.status, JSON.stringify(v.body)).toBe(201);
    const c = await close(SELLER, x.cash, { countedCard: 0 });
    expect(c.status, JSON.stringify(c.body)).toBe(201);
  });

  // GUARDIAS de centavos: pasaban antes; protegen el cálculo del esperado.
  for (const amount of [0.01, 100.5])
    it(`centavos: tarjeta de RD$ ${amount} exige lote y total`, async () => {
      const s = await cashWith(SELLER, [["card", amount]]);
      const sin = await close(SELLER, s, { countedCard: amount });
      expect(sin.status).toBe(400);
      expect(sin.body.message).toMatch(LOTE);
      const ok = await close(SELLER, s, {
        countedCard: amount,
        batchNumber: "L-" + amount,
      });
      expect(ok.status, JSON.stringify(ok.body)).toBe(201);
    });

  it("abono con tarjeta (installment): cuenta como esperado; el pendiente de verificar no", async () => {
    const s = await cashWith(SELLER, []);
    const sale = id(3000 + ++n);
    await t.q(
      `INSERT INTO "Sale" (id,"tenantId",number,"offlineUuid","sellerId",status,"cashSessionId",subtotal,"discountTotal","taxTotal",total,"costTotal","updatedAt") VALUES ($1::uuid,$2::uuid,$3,$1::uuid,$4::uuid,'completed',NULL,300,0,0,300,0,now())`,
      sale,
      TENANT,
      "AR-ABONO-" + n,
      SELLER,
    );
    await t.q(
      `INSERT INTO "Payment" (id,"tenantId","saleId","cashSessionId",method,amount,tendered,status,"entryType") VALUES ($1::uuid,$2::uuid,$3::uuid,$4::uuid,'card',300,300,'pending_verification','installment')`,
      id(5000 + ++n),
      TENANT,
      sale,
      s,
    );
    // Pendiente de verificar: el mismo filtro que el esperado (cashExpected) lo
    // deja fuera, así que no exige lote ni total.
    const pendiente = await close(SELLER, s, { countedCard: 0 });
    expect(pendiente.status, JSON.stringify(pendiente.body)).toBe(201);
    const s2 = await cashWith(SELLER, []);
    await t.q(
      `INSERT INTO "Payment" (id,"tenantId","saleId","cashSessionId",method,amount,tendered,status,"entryType") VALUES ($1::uuid,$2::uuid,$3::uuid,$4::uuid,'card',300,300,'ok','installment')`,
      id(5000 + ++n),
      TENANT,
      sale,
      s2,
    );
    const sin = await close(SELLER, s2, { countedCard: 300 });
    expect(sin.status).toBe(400);
    expect(sin.body.message).toMatch(LOTE);
    const ok = await close(SELLER, s2, {
      countedCard: 300,
      batchNumber: "L-ABONO",
    });
    expect(ok.status, JSON.stringify(ok.body)).toBe(201);
  });

  // GUARDIA (el lote de la caja mixta ya se exigía); la parte del total 0 es nueva.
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
    });
    // Total en 0 sin justificación: no cierra.
    expect(b.status).toBe(400);
    const c = await close(SELLER, s, {
      ...base,
      countedCard: 40,
      batchNumber: "L-80",
      managerPin: MANAGER_PIN,
      notes: "Cierre tras intentos",
      differenceReason: "Dos intentos de cierre fallidos antes",
    });
    expect(c.status, JSON.stringify(c.body)).toBe(201);
  });

  // GUARDIA: sin tarjeta no se pide nada (comportamiento de siempre).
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
    const alerts = (await returnCashAlerts()).filter(
      (a: any) => a.key === "return-cash:" + r.body.id,
    );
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
  const shortfalls = async (who = "Cajera Dos") =>
    (await alertsOf("shortfall_week")).filter((a: any) =>
      a.message.includes(who),
    );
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
    const alerts = (await shortfalls("")).filter((a: any) => a.entityId === s);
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
      (await shortfalls("")).filter((a: any) => a.entityId === s),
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

// Auditoría · los umbrales antirrobo no se muestran a quien no es la dueña.
describe("Umbrales antirrobo en GET /settings", () => {
  const KEYS = [
    "returnCashAlertLimit",
    "shortfallWeekLimit",
    "expenseAlertLimit",
  ];
  const getAs = (uid: string) =>
    t.http
      .get("/api/settings")
      .set("Authorization", uid === OWNER ? t.token : bearer[uid]);

  it("la dueña recibe los tres; cajera y gerencia no los conocen", async () => {
    const owner = await getAs(OWNER);
    expect(owner.status).toBe(200);
    for (const k of KEYS) expect(typeof owner.body[k]).toBe("number");
    for (const who of [SELLER, MANAGER]) {
      const r = await getAs(who);
      expect(r.status, JSON.stringify(r.body)).toBe(200);
      for (const k of KEYS) expect(r.body).not.toHaveProperty(k);
      // El resto de la configuración sigue llegando.
      expect(r.body.name).toBe("Negocio Antirrobo");
    }
  });
});

// Auditoría · las alertas nuevas no abortan la operación que avisan.
describe("Alertas después de confirmar la operación", () => {
  const setLimits = async (limits: Record<string, number>) => {
    const settings = (await t.get("/settings")).body;
    const r = await t.http
      .put("/api/settings")
      .set("Authorization", t.token)
      .send({ ...settings, ...limits });
    expect(r.status, JSON.stringify(r.body)).toBe(200);
  };
  const breakAlerts = async () => {
    await t.q(
      `CREATE OR REPLACE FUNCTION antirrobo_falla() RETURNS trigger AS $$ BEGIN RAISE EXCEPTION 'falla de prueba'; END $$ LANGUAGE plpgsql`,
    );
    await t.q(
      `CREATE TRIGGER antirrobo_falla BEFORE INSERT OR UPDATE ON "Alert" FOR EACH ROW WHEN (NEW.type IN ('return_cash_high','shortfall_week','expense_high','card_zero_close')) EXECUTE FUNCTION antirrobo_falla()`,
    );
  };
  const repairAlerts = () =>
    t.q(`DROP TRIGGER IF EXISTS antirrobo_falla ON "Alert"`);

  it("una caja ya cerrada con diferencias nulas no impide cerrar otra caja", async () => {
    await setLimits({ shortfallWeekLimit: 500 });
    await t.q(
      `INSERT INTO "CashSession" (id,"tenantId","userId","registerId","openingAmount","openedAt","closedAt") VALUES ($1::uuid,$2::uuid,$3,$4,0,now() - interval '2 days 1 hour',now() - interval '2 days')`,
      id(1000 + ++n),
      TENANT,
      SELLER5,
      TERMINAL,
    );
    const s = await cashWith(SELLER5, [["cash", 700]]);
    const r = await as(SELLER5, `/cash-sessions/${s}/close`, {
      countedCash: 100,
      countedCard: 0,
      countedTransfer: 0,
      notes: "Cierre con faltante",
      differenceReason: "Faltante que no supe explicar",
      managerPin: MANAGER_PIN,
    });
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    const alerts = await alertsOf("shortfall_week");
    expect(alerts.filter((a: any) => a.entityId === s)).toHaveLength(1);
  });

  it("si crear la alerta falla, el cierre, la devolución y el gasto se guardan igual", async () => {
    await setLimits({
      returnCashAlertLimit: 2000,
      shortfallWeekLimit: 500,
      expenseAlertLimit: 5000,
    });
    await breakAlerts();
    try {
      const close = await cashWith(SELLER5, [["cash", 900]]);
      const c = await as(SELLER5, `/cash-sessions/${close}/close`, {
        countedCash: 100,
        countedCard: 0,
        countedTransfer: 0,
        notes: "Cierre con faltante",
        differenceReason: "Faltante que no supe explicar",
        managerPin: MANAGER_PIN,
      });
      expect(c.status, JSON.stringify(c.body)).toBe(201);
      expect(await closedAt(close)).not.toBeNull();

      const sellerCash = await cashWith(SELLER, []);
      const sale = await as(SELLER, "/sales", {
        offlineUuid: randomUUID(),
        customerId: CUSTOMER,
        cashSessionId: sellerCash,
        items: [{ variantId: id(910 + 3), qty: 1 }],
        payments: [{ method: "cash", amount: PRICE[3] }],
      });
      const refundCash = await cashWith(MANAGER, [], 100000);
      const ret = await as(MANAGER, "/returns", {
        operationId: randomUUID(),
        saleId: sale.body.id,
        cashSessionId: refundCash,
        reason: "Cliente devolvió",
        refundMethod: "cash",
        items: [{ saleItemId: sale.body.items[0].id, qty: 1, restock: true }],
      });
      expect(ret.status, JSON.stringify(ret.body)).toBe(201);
      const [saved] = await t.q(
        `SELECT count(*)::int AS n FROM "SaleReturn" WHERE id=$1::uuid`,
        ret.body.id,
      );
      expect(saved.n).toBe(1);

      const exp = await as(MANAGER, "/expenses", {
        operationId: randomUUID(),
        categoryId: id(950),
        amount: 7000,
        description: "Gasto con alerta rota",
        method: "cash",
      });
      expect(exp.status, JSON.stringify(exp.body)).toBe(201);
      const [gasto] = await t.q(
        `SELECT count(*)::int AS n FROM "Expense" WHERE id=$1::uuid`,
        exp.body.id,
      );
      expect(gasto.n).toBe(1);
      // Ninguna de las tres alertas se pudo crear, y nada se perdió.
      for (const key of [
        "shortfall-week:" + close,
        "return-cash:" + ret.body.id,
        "expense-high:" + exp.body.id,
      ])
        expect(
          await t.q(`SELECT 1 FROM "Alert" WHERE key=$1`, key),
        ).toHaveLength(0);
    } finally {
      await repairAlerts();
    }
  });
});

// Auditoría · devoluciones en efectivo partidas de una misma venta.
describe("Hallazgo 22 · devoluciones en efectivo acumuladas por venta", () => {
  it("tres devoluciones parciales de RD$ 1,900 (cada una bajo el umbral) avisan al sumar RD$ 2,000 o más", async () => {
    const settings = (await t.get("/settings")).body;
    await t.http
      .put("/api/settings")
      .set("Authorization", t.token)
      .send({ ...settings, returnCashAlertLimit: 2000 });
    const sellerCash = await cashWith(SELLER, []);
    const sale = await as(SELLER, "/sales", {
      offlineUuid: randomUUID(),
      customerId: CUSTOMER,
      cashSessionId: sellerCash,
      items: [{ variantId: id(910 + 4), qty: 3 }],
      payments: [{ method: "cash", amount: 5700 }],
    });
    expect(sale.status, JSON.stringify(sale.body)).toBe(201);
    const refundCash = await cashWith(MANAGER, [], 100000);
    const partial = () =>
      as(MANAGER, "/returns", {
        operationId: randomUUID(),
        saleId: sale.body.id,
        cashSessionId: refundCash,
        reason: "Devolución parcial",
        refundMethod: "cash",
        items: [{ saleItemId: sale.body.items[0].id, qty: 1, restock: true }],
      });
    const perSale = () =>
      t.q(
        `SELECT * FROM "Alert" WHERE key=$1`,
        "return-cash-sale:" + sale.body.id,
      );
    expect((await partial()).status).toBe(201);
    expect(await perSale()).toHaveLength(0);
    expect((await partial()).status).toBe(201);
    let alerts = await perSale();
    expect(alerts).toHaveLength(1);
    expect(alerts[0]).toMatchObject({
      severity: "high",
      type: "return_cash_high",
    });
    expect(alerts[0].message).toContain("3,800.00");
    expect(alerts[0].message).toContain(sale.body.number);
    expect((await partial()).status).toBe(201);
    alerts = await perSale();
    expect(alerts).toHaveLength(1);
    expect(alerts[0].message).toContain("5,700.00");
    // Ninguna nota llegó sola al umbral: no hay avisos por nota de esta venta.
    expect(
      await t.q(
        `SELECT 1 FROM "Alert" WHERE type='return_cash_high' AND "entityId"=$1 AND key LIKE 'return-cash:%'`,
        sale.body.id,
      ),
    ).toHaveLength(0);
  });
});

// 2.ª auditoría · la alerta acumulada por venta respeta lo que la dueña resolvió.
describe("Hallazgo 22 · alerta acumulada por venta: estado y duplicados", () => {
  const setLimit = async (limit: number) => {
    const settings = (await t.get("/settings")).body;
    const r = await t.http
      .put("/api/settings")
      .set("Authorization", t.token)
      .send({ ...settings, returnCashAlertLimit: limit });
    expect(r.status, JSON.stringify(r.body)).toBe(200);
  };
  async function saleOf(variant: 1 | 4, qty: number) {
    const sellerCash = await cashWith(SELLER, []);
    const sale = await as(SELLER, "/sales", {
      offlineUuid: randomUUID(),
      customerId: CUSTOMER,
      cashSessionId: sellerCash,
      items: [{ variantId: id(910 + variant), qty }],
      payments: [{ method: "cash", amount: PRICE[variant] * qty }],
    });
    expect(sale.status, JSON.stringify(sale.body)).toBe(201);
    const refundCash = await cashWith(MANAGER, [], 100000);
    const partial = () =>
      as(MANAGER, "/returns", {
        operationId: randomUUID(),
        saleId: sale.body.id,
        cashSessionId: refundCash,
        reason: "Devolución parcial",
        refundMethod: "cash",
        items: [{ saleItemId: sale.body.items[0].id, qty: 1, restock: true }],
      });
    const perSale = () =>
      t.q(
        `SELECT * FROM "Alert" WHERE key=$1`,
        "return-cash-sale:" + sale.body.id,
      );
    return { sale: sale.body, partial, perSale };
  }
  const resolve = (alertId: string) =>
    t.http
      .patch("/api/alerts/" + alertId)
      .set("Authorization", t.token)
      .send({ status: "resolved" });

  it("una alerta resuelta no se reabre al actualizar sin que el monto suba; si el monto sube, vuelve a «nueva»", async () => {
    await setLimit(2000);
    const x = await saleOf(4, 4);
    for (let k = 0; k < 2; k++) expect((await x.partial()).status).toBe(201);
    let [alert] = await x.perSale();
    expect((await resolve(alert.id)).status).toBe(200);
    // Misma suma otra vez (p. ej. el aviso se recalcula): sigue resuelta.
    await tenantScope.run({ tenantId: TENANT }, () =>
      returnCashAlerts(
        t.db,
        { id: MANAGER, name: "Gerente Uno", branchId: "main" },
        {
          returnId: id(1),
          number: "NC-X",
          saleId: x.sale.id,
          saleNumber: x.sale.number,
          amount: 1900,
          limit: 2000,
        },
      ),
    );
    [alert] = await x.perSale();
    expect(alert.status).toBe("resolved");
    expect(alert.message).toContain("3,800.00");
    // Una nota nueva sube el acumulado: se reabre con el monto nuevo.
    expect((await x.partial()).status).toBe(201);
    [alert] = await x.perSale();
    expect(alert.status).toBe("new");
    expect(alert.message).toContain("5,700.00");
  });

  it("dos devoluciones concurrentes de la misma venta no chocan al crear la alerta acumulada", async () => {
    await setLimit(2000);
    const x = await saleOf(4, 4);
    expect((await x.partial()).status).toBe(201);
    const [a, b] = await Promise.all([x.partial(), x.partial()]);
    expect([a.status, b.status]).toEqual([201, 201]);
    const alerts = await x.perSale();
    expect(alerts).toHaveLength(1);
    expect(alerts[0].message).toMatch(/5,700\.00/);
  });

  it("si cada nota ya avisó por sí sola no se crea la alerta acumulada", async () => {
    await setLimit(1000);
    const x = await saleOf(1, 3);
    for (let k = 0; k < 3; k++) expect((await x.partial()).status).toBe(201);
    expect(await x.perSale()).toHaveLength(0);
    expect(
      await t.q(
        `SELECT 1 FROM "Alert" WHERE type='return_cash_high' AND "entityId"=$1`,
        x.sale.id,
      ),
    ).toHaveLength(3);
    await setLimit(2000);
  });
});

// Auditoría · permisos de las alertas, ajustes y aislamiento entre empresas.
describe("Alertas antirrobo: permisos, ajustes y empresas", () => {
  const TYPES = [
    "return_cash_high",
    "shortfall_week",
    "expense_high",
    "card_zero_close",
  ];

  it("quien no tiene «*» no las ve en GET /alerts ni las cambia con PATCH", async () => {
    const mine = await t.q(
      `SELECT id,type,status FROM "Alert" WHERE type = ANY($1::text[])`,
      TYPES,
    );
    expect(new Set(mine.map((a: any) => a.type)).size).toBe(TYPES.length);
    const list = await t.http
      .get("/api/alerts")
      .set("Authorization", bearer[MANAGER]);
    expect(list.status).toBe(200);
    expect(list.body.filter((a: any) => TYPES.includes(a.type))).toHaveLength(
      0,
    );
    // La cajera ni siquiera puede abrir la lista de avisos.
    expect(
      (await t.http.get("/api/alerts").set("Authorization", bearer[SELLER]))
        .status,
    ).toBe(403);
    for (const a of mine.slice(0, 8)) {
      const r = await t.http
        .patch("/api/alerts/" + a.id)
        .set("Authorization", bearer[MANAGER])
        .send({ status: "resolved" });
      expect(r.status).toBeGreaterThanOrEqual(400);
      const [row] = await t.q(
        `SELECT status FROM "Alert" WHERE id=$1::uuid`,
        a.id,
      );
      expect(row.status).toBe(a.status);
    }
    // La dueña sí las ve y las cambia.
    const own = await t.get("/alerts");
    expect(own.body.some((a: any) => TYPES.includes(a.type))).toBe(true);
  });

  it("PUT /settings sin las claves conserva los umbrales y un valor negativo da 400", async () => {
    const settings = (await t.get("/settings")).body;
    const keep = {
      returnCashAlertLimit: 2500,
      shortfallWeekLimit: 700,
      expenseAlertLimit: 6000,
    };
    const put = (body: object) =>
      t.http.put("/api/settings").set("Authorization", t.token).send(body);
    expect((await put({ ...settings, ...keep })).status).toBe(200);
    const {
      returnCashAlertLimit: _a,
      shortfallWeekLimit: _b,
      expenseAlertLimit: _c,
      ...without
    } = settings;
    expect((await put(without)).status).toBe(200);
    const after = (await t.get("/settings")).body;
    for (const [k, v] of Object.entries(keep)) expect(after[k]).toBe(v);
    for (const k of Object.keys(keep)) {
      const bad = await put({ ...settings, [k]: -1 });
      expect(bad.status, k).toBe(400);
    }
    expect((await t.get("/settings")).body.shortfallWeekLimit).toBe(700);
    await put({ ...settings, shortfallWeekLimit: 500 });
  });

  it("la consulta de 7 días no mezcla cierres de otra empresa", async () => {
    await t.q(
      `INSERT INTO "Tenant" (id,slug,name,"updatedAt") VALUES ($1::uuid,'empresa-b-ar','Empresa B',now())`,
      TENANT_B,
    );
    // Misma persona y sucursal, otra empresa: faltantes grandes que no cuentan.
    await t.q(
      `INSERT INTO "CashSession" (id,"tenantId","userId","registerId","openingAmount","openedAt","closedAt","differenceCash","difference") VALUES ($1::uuid,$2::uuid,$3,'terminal-b',0,now() - interval '1 day 1 hour',now() - interval '1 day',-900,-900)`,
      id(1000 + ++n),
      TENANT_B,
      SELLER6,
    );
    const s = await cashWith(SELLER6, [["cash", 200]]);
    const r = await as(SELLER6, `/cash-sessions/${s}/close`, {
      countedCash: 100,
      countedCard: 0,
      countedTransfer: 0,
      notes: "Falta poco",
      differenceReason: "Faltante pequeño del turno",
      managerPin: MANAGER_PIN,
    });
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    expect(
      await t.q(`SELECT 1 FROM "Alert" WHERE key=$1`, "shortfall-week:" + s),
    ).toHaveLength(0);
  });
});

// 2.ª auditoría · los textos de ayuda explican la salida legítima del cierre.
describe("Textos de ayuda del cierre con tarjeta", () => {
  const files = [
    "apps/web/src/Tienda.tsx",
    "apps/web/public/ayuda/cuadre-verifon.md",
    "docs/MANUAL-CAJERO.md",
    "docs/diseno/entradas-local/manual-cajero-s7.md",
  ];
  for (const f of files)
    it(`${f}: el 0 también vale si el verifón anuló el cobro (con justificación y PIN) y existe SIN LOTE`, () => {
      const text = readFileSync(join(root, f), "utf8").replace(/\s+/g, " ");
      expect(text).toMatch(/anuló el cobro/);
      expect(text).toMatch(/SIN LOTE/);
      expect(text).toMatch(/justificación/);
    });
});
