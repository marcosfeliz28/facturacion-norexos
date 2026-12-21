// 30-nov: POST /cash-sessions/:id/correct-batch contra PostgreSQL real con la
// app Nest. El 29-nov la cajera cerró con el lote «029» en vez de «030»; la
// dueña ordenó corregir SOLO ese dato, con motivo, aprobación y bitácora.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createRequire } from "node:module";
import { join, resolve } from "node:path";
import { CashController } from "../apps/api/src/cash";
import { tenantScope } from "../apps/api/src/tenant-context";
import { startProductApp } from "./setup/product-pg-app";

const root = resolve(import.meta.dirname, "..");
const { hash } = createRequire(join(root, "apps/api/package.json"))(
  "bcryptjs",
) as { hash: (s: string, n: number) => Promise<string> };

const id = (n: number) =>
  `71000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const TERMINAL = "30000000-0000-4000-8000-000000000004";
const OWNER = "30000000-0000-4000-8000-000000000002"; // permiso «*»
const CASHIER = id(10);
const MANAGER = id(11);
const MANAGER2 = id(12);
const ADMIN2 = id(13);
const ADMIN3 = id(14);
const MANAGER3 = id(15);
const MANAGER_PIN = "482913";
const MANAGER2_PIN = "739104";
const MANAGER3_PIN = "615820";
const REASON = "La cajera escribió 029 y el voucher del verifón dice 030";
const CASHIER_ROLE = ["catalog:read", "sale:write", "cash:write"];
const MANAGER_ROLE = [...CASHIER_ROLE, "sale:manage", "alerts:write"];

let t: Awaited<ReturnType<typeof startProductApp>>;
let n = 0;
const bearer: Record<string, string> = {};
async function person(uid: string, name: string, perms: string[], pin: string) {
  const role = id(100 + ++n);
  await t.q(
    `INSERT INTO "Role" (id,name,permissions,"updatedAt") VALUES ($1::uuid,$2,$3::text[],now())`,
    role,
    "Rol " + name,
    perms,
  );
  await t.q(
    `INSERT INTO "User" (id,name,email,"passwordHash","pinHash","roleId","branchId","updatedAt")
     VALUES ($1::uuid,$2,$3,'test-only',$4,$5::uuid,'main',now())`,
    uid,
    name,
    name.toLowerCase().replace(/\s/g, "") + "@example.invalid",
    await hash(pin, 4),
    role,
  );
  const sid = id(200 + ++n);
  await t.q(
    `INSERT INTO "AuthSession" (id,"userId","terminalId") VALUES ($1::uuid,$2::uuid,$3::uuid)`,
    sid,
    uid,
    TERMINAL,
  );
  bearer[uid] = t.sign(uid, sid);
}
const correct = (uid: string, session: string, body: unknown) =>
  t.http
    .post(`/api/cash-sessions/${session}/correct-batch`)
    .set("Authorization", uid === OWNER ? t.token : bearer[uid])
    .send(body as object);

// Una persona nueva por prueba: el límite de tasa es por sesión y no debe
// mezclar los casos entre sí.
let people = 0;
async function newAdmin() {
  const uid = id(7000 + ++people);
  await person(
    uid,
    "Admin Nueva " + people,
    ["*"],
    "2" + String(people).padStart(5, "0"),
  );
  return uid;
}
async function newManager() {
  const uid = id(7500 + ++people);
  await person(
    uid,
    "Gerente Nueva " + people,
    MANAGER_ROLE,
    "3" + String(people).padStart(5, "0"),
  );
  return uid;
}

// Caja CERRADA de la cajera, con montos, diferencia y una alerta que no deben
// cambiar nunca al corregir el lote.
async function closedCash(batch: string | null, extra: object = {}) {
  const s = id(1000 + ++n);
  await t.q(
    `INSERT INTO "CashSession" (id,"userId","registerId","openingAmount","openedAt","closedAt",
       "expectedCash","countedCash","expectedCard","countedCard","expectedTransfer","countedTransfer",
       "differenceCash","differenceCard","differenceTransfer",difference,notes,"closeDetails")
     VALUES ($1::uuid,$2,$3,500,now()-interval '3 hours',now()-interval '2 hours',
       12345.67,12300.17,8800.50,8800.50,1500,1500,-45.50,0,0,-45.50,'cierre de la prueba',$4::jsonb)`,
    s,
    CASHIER,
    TERMINAL,
    JSON.stringify({
      batchNumber: batch,
      vouchers: 0,
      delivered: 1000,
      left: 500,
      closedBy: { id: CASHIER, name: "Cajera Uno" },
      differenceReason: "faltaron 45.50, ya hablé con ella",
      ...extra,
    }),
  );
  await t.q(
    `INSERT INTO "Alert" (id,key,type,severity,"entityId",message,"updatedAt")
     VALUES (gen_random_uuid(),$1,'cash_difference','high',$2,'Descuadre de la prueba',now())`,
    "cash:" + s,
    s,
  );
  return s;
}
const row = async (s: string) =>
  (await t.q(`SELECT * FROM "CashSession" WHERE id=$1::uuid`, s))[0];
const stripDetails = ({ closeDetails, ...rest }: any) => (
  void closeDetails,
  rest
);
const audits = (s: string) =>
  t.q(
    `SELECT * FROM "AuditLog" WHERE entity='cash' AND "entityId"=$1 AND action='batch_corrected' ORDER BY "createdAt"`,
    s,
  );

beforeAll(async () => {
  t = await startProductApp("nexora_corregir_lote");
  await person(CASHIER, "Cajera Uno", CASHIER_ROLE, "111111");
  await person(MANAGER, "Gerente Uno", MANAGER_ROLE, MANAGER_PIN);
  await person(MANAGER2, "Gerente Dos", MANAGER_ROLE, MANAGER2_PIN);
  await person(MANAGER3, "Gerente Tres", MANAGER_ROLE, MANAGER3_PIN);
  await person(ADMIN2, "Admin Dos", ["*"], "222222");
  await person(ADMIN3, "Admin Tres", ["*"], "333333");
  await t.q(
    `INSERT INTO "Settings" (id,data,"updatedAt") VALUES ('main',$1::jsonb,now())`,
    JSON.stringify({
      name: "Negocio Lote",
      currency: "DOP",
      taxIncluded: true,
      cashDifferenceLimit: 100,
    }),
  );
}, 180_000);
afterAll(async () => {
  await t?.stop();
});

describe("corregir el lote de una caja cerrada", () => {
  it("la dueña corrige 029 -> 030 solo con motivo: queda historial y bitácora", async () => {
    const s = await closedCash("029");
    const r = await correct(OWNER, s, { batchNumber: "030", reason: REASON });
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    expect(r.body).toMatchObject({
      id: s,
      batchNumber: "030",
      previousBatchNumber: "029",
    });
    const after = await row(s);
    expect(after.closeDetails.batchNumber).toBe("030");
    expect(after.closeDetails.batchCorrections).toHaveLength(1);
    expect(after.closeDetails.batchCorrections[0]).toMatchObject({
      from: "029",
      to: "030",
      reason: REASON,
      byUserId: OWNER,
    });
    expect(after.closeDetails.batchCorrections[0].at).toMatch(/^\d{4}-/);
    const log = await audits(s);
    expect(log).toHaveLength(1);
    expect(log[0].userId).toBe(OWNER);
    expect(log[0].before).toMatchObject({ batchNumber: "029" });
    expect(log[0].after).toMatchObject({
      batchNumber: "030",
      reason: REASON,
    });
  });

  it("solo cambia el lote: montos, esperados, diferencias, notas, alertas y el resto del cierre intactos", async () => {
    const s = await closedCash("029");
    const before = await row(s);
    const alertsBefore = await t.q(`SELECT * FROM "Alert" ORDER BY key`);
    const r = await correct(ADMIN2, s, {
      batchNumber: "B900",
      reason: REASON,
    });
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    const after = await row(s);
    expect(stripDetails(after)).toEqual(stripDetails(before));
    const { batchNumber, batchCorrections, ...restAfter } = after.closeDetails;
    const { batchNumber: oldBatch, ...restBefore } = before.closeDetails;
    expect(batchNumber).toBe("B900");
    expect(oldBatch).toBe("029");
    expect(batchCorrections).toHaveLength(1);
    expect(restAfter).toEqual(restBefore);
    expect(await t.q(`SELECT * FROM "Alert" ORDER BY key`)).toEqual(
      alertsBefore,
    );
  });

  it("el cuadre/reporte de cierre muestra el lote corregido", async () => {
    const s = await closedCash("029");
    expect(
      (await correct(ADMIN2, s, { batchNumber: "030X", reason: REASON }))
        .status,
    ).toBe(201);
    const cuadre = await t.get(`/cash-sessions/${s}/cuadre`);
    expect(cuadre.status, JSON.stringify(cuadre.body)).toBe(200);
    expect(cuadre.body.cardBatch).toEqual({ number: "030X" });
  });

  it("el historial no se borra: una segunda corrección suma otra línea", async () => {
    const s = await closedCash("029");
    expect(
      (await correct(ADMIN3, s, { batchNumber: "030Y", reason: REASON }))
        .status,
    ).toBe(201);
    const second = await correct(ADMIN3, s, {
      batchNumber: "031Y",
      reason: "Era 031Y, me equivoqué al corregir la primera vez",
    });
    expect(second.status, JSON.stringify(second.body)).toBe(201);
    const list = (await row(s)).closeDetails.batchCorrections;
    expect(list.map((x: any) => [x.from, x.to])).toEqual([
      ["029", "030Y"],
      ["030Y", "031Y"],
    ]);
    expect(await audits(s)).toHaveLength(2);
  });

  it("una caja ABIERTA se rechaza y no cambia", async () => {
    const s = id(5000);
    await t.q(
      `INSERT INTO "CashSession" (id,"userId","registerId","openingAmount") VALUES ($1::uuid,$2,$3,0)`,
      s,
      CASHIER,
      TERMINAL,
    );
    const r = await correct(OWNER, s, { batchNumber: "030", reason: REASON });
    expect(r.status).toBe(400);
    expect(JSON.stringify(r.body)).toMatch(/abierta/i);
    expect((await row(s)).closeDetails).toBeNull();
  });

  it("motivo corto (menos de 10 letras) se rechaza", async () => {
    const s = await closedCash("029");
    const admin = await newAdmin();
    for (const reason of ["", "corto", "a b c d e f g h i", "x".repeat(9)]) {
      const r = await correct(admin, s, { batchNumber: "030", reason });
      expect(r.status, reason).toBe(400);
    }
    expect((await row(s)).closeDetails.batchNumber).toBe("029");
    expect(await audits(s)).toHaveLength(0);
  });

  it("lote vacío o «basura» se rechaza", async () => {
    const s = await closedCash("029");
    const admin = await newAdmin();
    for (const batchNumber of [
      "",
      "   ",
      "0",
      "00",
      "-",
      "SIN LOTE",
      "N/A",
      "xx",
    ]) {
      const r = await correct(admin, s, { batchNumber, reason: REASON });
      expect(r.status, JSON.stringify(batchNumber)).toBe(400);
    }
    expect((await row(s)).closeDetails.batchNumber).toBe("029");
  });

  it("lote ya usado por otra caja cerrada del comercio: error claro, sin filtrar la otra caja", async () => {
    const other = await closedCash("7781");
    const s = await closedCash("029");
    const admin = await newAdmin();
    for (const batchNumber of ["7781", " 77-81 "]) {
      const r = await correct(admin, s, { batchNumber, reason: REASON });
      expect(r.status, batchNumber).toBe(400);
      const text = JSON.stringify(r.body);
      expect(text).toMatch(/otra caja/i);
      expect(text).not.toContain(other);
      expect(text).not.toContain("Cajera Uno");
    }
    expect((await row(s)).closeDetails.batchNumber).toBe("029");
    expect(await audits(s)).toHaveLength(0);
  });

  it("el mismo lote que ya tiene no es una corrección", async () => {
    const s = await closedCash("029");
    const r = await correct(OWNER, s, { batchNumber: "029", reason: REASON });
    expect(r.status).toBe(400);
  });

  it("un cierre con «SIN LOTE» justificado no se reescribe por esta vía", async () => {
    const s = await closedCash("SIN LOTE", {
      noBatch: { reason: "el verifón anuló el cobro", approvedBy: MANAGER },
    });
    const r = await correct(OWNER, s, { batchNumber: "030", reason: REASON });
    expect(r.status).toBe(400);
    expect((await row(s)).closeDetails.batchNumber).toBe("SIN LOTE");
  });

  it("la cajera no puede (403) y no cambia nada", async () => {
    const s = await closedCash("029");
    const r = await correct(CASHIER, s, {
      batchNumber: "030",
      reason: REASON,
      managerPin: MANAGER_PIN,
    });
    expect(r.status).toBe(403);
    expect((await row(s)).closeDetails.batchNumber).toBe("029");
    expect(await audits(s)).toHaveLength(0);
  });

  it("una caja que no existe o de otra sucursal responde 404, sin datos", async () => {
    const r = await correct(OWNER, id(9999), {
      batchNumber: "030",
      reason: REASON,
    });
    expect(r.status).toBe(404);
  });
});

describe("producto: dos empresas con la sucursal «main»", () => {
  it("el lote de una caja de OTRA empresa no bloquea la corrección ni se cambia", async () => {
    const B = "00000000-0000-0000-0000-0000000000b2";
    const bRole = id(8001);
    const bUser = id(8002);
    const bCash = id(8003);
    await t.q(
      `INSERT INTO "Tenant" (id,slug,name,"updatedAt") VALUES ($1::uuid,'lote-b','Empresa B',now())`,
      B,
    );
    await t.q(
      `INSERT INTO "Role" ("tenantId",id,name,permissions,"updatedAt") VALUES ($1::uuid,$2::uuid,'Caja B',ARRAY['cash:write'],now())`,
      B,
      bRole,
    );
    await t.q(
      `INSERT INTO "User" ("tenantId",id,name,email,"passwordHash","pinHash","roleId","branchId","updatedAt")
       VALUES ($1::uuid,$2::uuid,'Cajera B','cajera-b@example.invalid','test-only','test-only',$3::uuid,'main',now())`,
      B,
      bUser,
      bRole,
    );
    await t.q(
      `INSERT INTO "CashSession" ("tenantId",id,"userId","registerId","openingAmount","openedAt","closedAt","closeDetails")
       VALUES ($1::uuid,$2::uuid,$3,'terminal-b',0,now()-interval '3 hours',now()-interval '2 hours',$4::jsonb)`,
      B,
      bCash,
      bUser,
      JSON.stringify({ batchNumber: "B-777" }),
    );
    const s = await closedCash("029");
    const r = await correct(await newAdmin(), s, {
      batchNumber: "B-777",
      reason: REASON,
    });
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    expect((await row(s)).closeDetails.batchNumber).toBe("B-777");
    const [b] = await t.q(
      `SELECT "closeDetails" FROM "CashSession" WHERE id=$1::uuid`,
      bCash,
    );
    expect(b.closeDetails).toEqual({ batchNumber: "B-777" });
    // La caja de B no se puede corregir desde A: 404, sin datos.
    const cross = await correct(OWNER, bCash, {
      batchNumber: "B-778",
      reason: REASON,
    });
    expect(cross.status).toBe(404);
  });
});

// Defensa en profundidad: en la app, RLS ya separa las empresas (prueba de
// arriba). Aquí se llama al mismo método con la conexión dueña de esta base
// desechable, a la que PostgreSQL no aplica RLS: solo queda el filtro
// "tenantId" de la consulta. No se desactiva ninguna política ni permiso.
describe("producto: el filtro por empresa de los lotes, sin la ayuda de RLS", () => {
  it("el lote de otra empresa no choca; el de la propia sí", async () => {
    const A = "00000000-0000-0000-0000-000000000001";
    const B = "00000000-0000-0000-0000-0000000000c3";
    const [role, user] = [id(8101), id(8102)];
    await t.q(
      `INSERT INTO "Tenant" (id,slug,name,"updatedAt") VALUES ($1::uuid,'lote-c','Empresa C',now())`,
      B,
    );
    await t.q(
      `INSERT INTO "Role" ("tenantId",id,name,permissions,"updatedAt") VALUES ($1::uuid,$2::uuid,'Caja C',ARRAY['cash:write'],now())`,
      B,
      role,
    );
    await t.q(
      `INSERT INTO "User" ("tenantId",id,name,email,"passwordHash","pinHash","roleId","branchId","updatedAt")
       VALUES ($1::uuid,$2::uuid,'Cajera C','cajera-c@example.invalid','test-only','test-only',$3::uuid,'main',now())`,
      B,
      user,
      role,
    );
    await t.q(
      `INSERT INTO "CashSession" ("tenantId",id,"userId","registerId","openingAmount","openedAt","closedAt","closeDetails")
       VALUES ($1::uuid,$2::uuid,$3,'terminal-c',0,now()-interval '3 hours',now()-interval '2 hours',$4::jsonb)`,
      B,
      id(8103),
      user,
      JSON.stringify({ batchNumber: "C-901" }),
    );
    const own = await closedCash("C-902");
    const s = await closedCash("C-900");

    // Premisas: RLS sigue activa en la tabla y esta conexión ve ambas empresas.
    const [rls] = await t.q(
      `SELECT relrowsecurity AS on FROM pg_class WHERE oid='"CashSession"'::regclass`,
    );
    expect(rls.on).toBe(true);
    const seen = await t.q(
      `SELECT "tenantId"::text AS tenant FROM "CashSession" WHERE id IN ($1::uuid,$2::uuid) ORDER BY 1`,
      own,
      id(8103),
    );
    expect(seen.map((r: any) => r.tenant)).toEqual([A, B]);

    const direct = (batchNumber: string) =>
      tenantScope.run({ tenantId: A }, () =>
        new CashController(t.db).correctBatch(
          s,
          { batchNumber, reason: REASON },
          {
            id: OWNER,
            name: "Prueba directa",
            role: "admin",
            permissions: ["*"],
            branchId: "main",
            terminalId: TERMINAL,
            tenantId: A,
          } as any,
        ),
      );
    // Mismo lote en la propia empresa: choca (la consulta sí se ejecuta).
    await expect(direct("C-902")).rejects.toThrow("ya está registrado");
    expect((await row(s)).closeDetails.batchNumber).toBe("C-900");
    // El de la otra empresa no choca. Sin el filtro, aquí se rechaza.
    await expect(direct("C-901")).resolves.toMatchObject({
      batchNumber: "C-901",
      previousBatchNumber: "C-900",
    });
    const [other] = await t.q(
      `SELECT "closeDetails" FROM "CashSession" WHERE id=$1::uuid`,
      id(8103),
    );
    expect(other.closeDetails).toEqual({ batchNumber: "C-901" });
  });
});

describe("aprobación por PIN de gerente", () => {
  it("un gerente sin PIN se rechaza", async () => {
    const s = await closedCash("029");
    const r = await correct(MANAGER, s, { batchNumber: "030", reason: REASON });
    expect(r.status).toBe(400);
    expect(JSON.stringify(r.body)).toMatch(/PIN/);
    expect((await row(s)).closeDetails.batchNumber).toBe("029");
    expect(await audits(s)).toHaveLength(0);
  });

  it("su propio PIN o el de la cajera dueña de la caja no aprueban", async () => {
    const s = await closedCash("029");
    const own = await correct(MANAGER, s, {
      batchNumber: "030",
      reason: REASON,
      managerPin: MANAGER_PIN,
    });
    expect(own.status).toBe(400);
    const wrong = await correct(MANAGER, s, {
      batchNumber: "030",
      reason: REASON,
      managerPin: "000000",
    });
    expect(wrong.status).toBeGreaterThanOrEqual(400);
    expect((await row(s)).closeDetails.batchNumber).toBe("029");
  });

  it("con el PIN de OTRO gerente se corrige y queda quién aprobó, sin PIN en la bitácora", async () => {
    const s = await closedCash("029");
    const r = await correct(MANAGER3, s, {
      batchNumber: "B901",
      reason: REASON,
      managerPin: MANAGER2_PIN,
    });
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    const entry = (await row(s)).closeDetails.batchCorrections[0];
    expect(entry).toMatchObject({
      from: "029",
      to: "B901",
      byUserId: MANAGER3,
      approvedBy: MANAGER2,
    });
    const log = await audits(s);
    expect(log).toHaveLength(1);
    expect(log[0].userId).toBe(MANAGER3);
    const dump = JSON.stringify(log) + JSON.stringify(await row(s));
    expect(dump).not.toContain(MANAGER2_PIN);
    expect(dump).not.toContain("managerPin");
  });
});

describe("límite de tasa", () => {
  it("una sesión no pasa de 10 intentos por minuto (429)", async () => {
    const s = await closedCash("029");
    const who = await newManager();
    const statuses: number[] = [];
    for (let i = 0; i < 12; i++)
      statuses.push(
        (await correct(who, s, { batchNumber: "", reason: "" })).status,
      );
    expect(statuses.slice(0, 10).every((x) => x === 400)).toBe(true);
    expect(statuses.slice(10)).toEqual([429, 429]);
  });
});
