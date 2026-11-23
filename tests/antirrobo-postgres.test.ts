// Antirrobo (hallazgos 5, 19, 22, 24 y 27 de QA nube, 22-nov): pruebas contra
// PostgreSQL real con la app Nest. Producto, empresa con administradora.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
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
async function cashWith(uid: string, pays: [string, number][]) {
  const s = id(1000 + ++n);
  // Una sola caja abierta por persona: se cierra la que dejó la prueba anterior.
  await t.q(
    `UPDATE "CashSession" SET "closedAt"=now() WHERE "userId"=$1 AND "closedAt" IS NULL`,
    uid,
  );
  await t.q(
    `INSERT INTO "CashSession" (id,"tenantId","userId","registerId","openingAmount") VALUES ($1::uuid,$2::uuid,$3,$4,0)`,
    s,
    TENANT,
    uid,
    TERMINAL,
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

beforeAll(async () => {
  t = await startProductApp("nexora_antirrobo");
  await person(SELLER, "Cajera Uno", SELLER_ROLE, "111111");
  await person(MANAGER, "Gerente Uno", MANAGER_ROLE, MANAGER_PIN);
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
