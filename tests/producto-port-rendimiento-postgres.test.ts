// Port de rendimiento 915dbdbb al producto (21-dic-2026) contra PostgreSQL real:
// - AuthGuard: el plazo de inactividad se guarda por «empresa:sucursal» (A y B
//   tienen «main»); guardar los ajustes se aplica en la petición siguiente;
//   la suspensión sigue frenando las escrituras con la caché caliente.
// - Matriz de variantes en un solo INSERT: mismo resultado, empresa correcta.
// - Plan del levantamiento de Casa: mismo plan que la versión de una consulta
//   por fila (copiada abajo como referencia) y número fijo de consultas.
// - Vista previa del importador: una sola lectura de categorías.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createRequire } from "node:module";
import { createHash } from "node:crypto";
import { join, resolve } from "node:path";
import { startProductApp, TENANT } from "./setup/product-pg-app";
import { planCasa } from "../apps/api/src/inventory-import";
import { previewInventory, type Row } from "../apps/api/src/inventory-import-core";
import { tenantDatabaseProxy } from "../apps/api/src/tenant-database";
import { tenantScope } from "../apps/api/src/tenant-context";

const root = resolve(import.meta.dirname, "..");
const { PrismaClient } = createRequire(join(root, "apps/api/package.json"))(
  "@prisma/client",
);
const B = "00000000-0000-4000-8000-0000000000b2";
const id = (n: number) => `51000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
let t: Awaited<ReturnType<typeof startProductApp>>;
let seq = 100;

async function userIn(tenant: string, branch: string, perms = ["*"]) {
  const role = id(++seq), user = id(++seq);
  await t.q(
    `INSERT INTO "Role" ("tenantId",id,name,permissions,"updatedAt") VALUES ($1::uuid,$2::uuid,$3,$4::text[],now())`,
    tenant, role, "Rol " + role.slice(-6), perms,
  );
  await t.q(
    `INSERT INTO "User" ("tenantId",id,name,email,"passwordHash","pinHash","roleId","branchId","updatedAt")
     VALUES ($1::uuid,$2::uuid,'QA',$3,'test-only','test-only',$4::uuid,$5,now())`,
    tenant, user, `qa-${user.slice(-6)}@example.invalid`, role, branch,
  );
  return user;
}
/** Sesión sin equipo con la última actividad hace `minutes` minutos. */
async function sessionAgo(tenant: string, user: string, minutes: number) {
  const sid = id(++seq);
  await t.q(
    `INSERT INTO "AuthSession" ("tenantId",id,"userId","lastActivityAt") VALUES ($1::uuid,$2::uuid,$3::uuid,now() - ($4 || ' minutes')::interval)`,
    tenant, sid, user, String(minutes),
  );
  return t.sign(user, sid, tenant);
}
async function setTimeout(tenant: string, branch: string, minutes: number) {
  await t.q(
    `INSERT INTO "Settings" ("tenantId",id,data,"updatedAt") VALUES ($1::uuid,$2,$3::jsonb,now())
     ON CONFLICT ("tenantId",id) DO UPDATE SET data = "Settings".data || EXCLUDED.data`,
    tenant, branch, JSON.stringify({ sessionTimeoutMinutes: minutes }),
  );
}
const get = (token: string, path = "/api/auth/me") =>
  t.http.get(path).set("Authorization", token);

beforeAll(async () => {
  t = await startProductApp("rendimiento");
  await t.q(
    `INSERT INTO "Tenant" (id,slug,name,"updatedAt") VALUES ($1::uuid,'rend-b','Empresa B',now())`,
    B,
  );
}, 180_000);
afterAll(() => t?.stop());

describe("AuthGuard · plazo de inactividad por empresa y sucursal", () => {
  it("C1: A/main (5 min), B/main (60 min) y A/otra (15 min) deciden distinto con la misma sesión de 20 min", async () => {
    await setTimeout(TENANT, "main", 5);
    await setTimeout(B, "main", 60);
    await setTimeout(TENANT, "otra", 15);
    const aMain = await userIn(TENANT, "main");
    const bMain = await userIn(B, "main");
    const aOtra = await userIn(TENANT, "otra");
    // Primero B calienta su caché; A no debe heredar sus 60 minutos.
    for (const order of [["B", "A", "O"], ["A", "O", "B"]]) {
      for (const who of order) {
        const r =
          who === "A"
            ? await get(await sessionAgo(TENANT, aMain, 20))
            : who === "B"
              ? await get(await sessionAgo(B, bMain, 20))
              : await get(await sessionAgo(TENANT, aOtra, 20));
        expect(r.status, who).toBe(who === "B" ? 200 : 401);
      }
    }
    // Con 3 minutos A/main y A/otra entran.
    expect((await get(await sessionAgo(TENANT, aMain, 3))).status).toBe(200);
    expect((await get(await sessionAgo(TENANT, aOtra, 3))).status).toBe(200);
  });

  it("C4: guardar los ajustes de A (PUT /settings) se aplica en la petición siguiente y no cambia B", async () => {
    const aMain = await userIn(TENANT, "main");
    const bMain = await userIn(B, "main");
    expect((await get(await sessionAgo(TENANT, aMain, 20))).status).toBe(401);
    const current = await t.get("/settings");
    expect(current.status).toBe(200);
    // Ajustes completos de una tienda ficticia (el formulario los envía todos).
    current.body = {
      name: "Tienda QA", legalId: "000000000", address: "Calle QA", phone: "0000000000",
      currency: "DOP", taxIncluded: true, sellerDiscountLimit: 10, cardFeePercent: 0,
      returnDays: 30, idleDays: 90, expiryDays: 60, lowMargin: 15, cashDifferenceLimit: 100,
      receiptWidth: "80", ...current.body,
    };
    const put = await t.http
      .put("/api/settings")
      .set("Authorization", t.token)
      .send({ ...current.body, sessionTimeoutMinutes: 30 });
    expect(put.status, JSON.stringify(put.body)).toBe(200);
    expect((await get(await sessionAgo(TENANT, aMain, 20))).status).toBe(200);
    // B conserva 60: 50 min entra, 70 min no.
    expect((await get(await sessionAgo(B, bMain, 50))).status).toBe(200);
    expect((await get(await sessionAgo(B, bMain, 70))).status).toBe(401);
    // Vuelve a 5 para A: la sesión de 20 min deja de servir en seguida.
    const back = await t.http
      .put("/api/settings")
      .set("Authorization", t.token)
      .send({ ...current.body, sessionTimeoutMinutes: 5 });
    expect(back.status).toBe(200);
    expect((await get(await sessionAgo(TENANT, aMain, 20))).status).toBe(401);
  });

  it("C7: con la caché caliente, suspender B frena su escritura (403), conserva su lectura y no toca A", async () => {
    const bMain = await userIn(B, "main");
    const bToken = await sessionAgo(B, bMain, 0);
    expect((await get(bToken)).status).toBe(200);
    expect(
      (await t.http.post("/api/categories").set("Authorization", bToken).send({ name: "B antes" })).status,
    ).toBe(201);
    await t.q(`UPDATE "Tenant" SET status='suspended' WHERE id=$1::uuid`, B);
    expect((await get(bToken)).status).toBe(200);
    const denied = await t.http.post("/api/categories").set("Authorization", bToken).send({ name: "B suspendida" });
    expect(denied.status).toBe(403);
    const [{ n }] = await t.q(
      `SELECT count(*)::int n FROM "Category" WHERE "tenantId"=$1::uuid AND name='B suspendida'`,
      B,
    );
    expect(n).toBe(0);
    expect((await t.post("/categories", { name: "A sigue" })).status).toBe(201);
    await t.q(`UPDATE "Tenant" SET status='active' WHERE id=$1::uuid`, B);
    expect(
      (await t.http.post("/api/categories").set("Authorization", bToken).send({ name: "B reactivada" })).status,
    ).toBe(201);
  });

  it("sesión revocada y versión cambiada siguen cerrando aunque los ajustes estén en caché", async () => {
    const aMain = await userIn(TENANT, "main");
    const token = await sessionAgo(TENANT, aMain, 0);
    expect((await get(token)).status).toBe(200);
    await t.q(`UPDATE "User" SET "authVersion"="authVersion"+1 WHERE id=$1::uuid`, aMain);
    expect((await get(token)).status).toBe(401);
    const other = await userIn(TENANT, "main");
    const second = await sessionAgo(TENANT, other, 0);
    expect((await get(second)).status).toBe(200);
    await t.q(`DELETE FROM "AuthSession" WHERE "userId"=$1::uuid`, other);
    expect((await get(second)).status).toBe(401);
  });
});

describe("matriz de variantes · un solo INSERT", () => {
  async function product(tenant: string, sku: string) {
    const cat = id(++seq), prod = id(++seq);
    await t.q(
      `INSERT INTO "Category" ("tenantId",id,name,"updatedAt") VALUES ($1::uuid,$2::uuid,$3,now())`,
      tenant, cat, "Matriz " + cat.slice(-6),
    );
    await t.q(
      `INSERT INTO "Product" ("tenantId",id,name,sku,"categoryId","updatedAt") VALUES ($1::uuid,$2::uuid,$3,$4,$5::uuid,now())`,
      tenant, prod, "Producto " + sku, sku, cat,
    );
    return prod;
  }
  const variants = (prod: string) =>
    t.q(
      `SELECT sku, barcode, attributes, price::text, "costAvg"::text, "tenantId"::text, "branchId" FROM "Variant" WHERE "productId"=$1::uuid ORDER BY sku`,
      prod,
    );

  it("6 combinaciones: códigos en orden, atributos, importes, empresa y bitácora", async () => {
    const prod = await product(TENANT, "MTX-A");
    const r = await t.post(`/products/${prod}/variants`, {
      attributes: { Talla: ["S", "M", "L"], Color: ["Rojo", "Azul"] },
      price: 100,
      costAvg: 40,
    });
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    const list = Array.isArray(r.body) ? r.body : r.body.variants ?? r.body;
    expect(list.map((v: any) => v.sku)).toEqual(
      Array.from({ length: 6 }, (_, i) => `MTX-A-${i + 1}`),
    );
    expect(list.map((v: any) => v.attributes)).toEqual([
      { Talla: "S", Color: "Rojo" }, { Talla: "S", Color: "Azul" },
      { Talla: "M", Color: "Rojo" }, { Talla: "M", Color: "Azul" },
      { Talla: "L", Color: "Rojo" }, { Talla: "L", Color: "Azul" },
    ]);
    const rows = await variants(prod);
    expect(rows).toHaveLength(6);
    for (const v of rows) {
      expect(v.tenantId).toBe(TENANT);
      expect(v.branchId).toBe("main");
      expect(v.barcode).toBe(v.sku);
      expect(Number(v.price)).toBe(100);
      expect(Number(v.costAvg)).toBe(40);
    }
    const [{ n }] = await t.q(
      `SELECT count(*)::int n FROM "AuditLog" WHERE action='matrix' AND "entityId"=$1 AND (after->>'count')::int=6`,
      prod,
    );
    expect(n).toBe(1);
  });

  it("500 combinaciones se crean; 512 se rechazan antes de escribir", async () => {
    const big = await product(TENANT, "MTX-500");
    const vals = (n: number) => Array.from({ length: n }, (_, i) => "v" + i);
    const ok = await t.post(`/products/${big}/variants`, {
      attributes: { A: vals(20), B: vals(25) }, price: 10, costAvg: 5,
    });
    expect(ok.status, JSON.stringify(ok.body).slice(0, 200)).toBe(201);
    expect(await variants(big)).toHaveLength(500);
    const over = await product(TENANT, "MTX-512");
    const no = await t.post(`/products/${over}/variants`, {
      attributes: { A: vals(8), B: vals(8), C: vals(8) }, price: 10, costAvg: 5,
    });
    expect(no.status).toBe(400);
    expect(await variants(over)).toHaveLength(0);
  });

  it("un código ya usado en A rechaza todo sin filas parciales; B puede repetir el SKU", async () => {
    const prod = await product(TENANT, "MTX-DUP");
    const other = await product(TENANT, "OTRO-DUP");
    await t.q(
      `INSERT INTO "Variant" ("tenantId",id,"productId",sku,barcode,"costAvg",price,"updatedAt") VALUES ($1::uuid,$2::uuid,$3::uuid,'OTRO-DUP-1','MTX-DUP-2',1,2,now())`,
      TENANT, id(++seq), other,
    );
    const r = await t.post(`/products/${prod}/variants`, {
      attributes: { Talla: ["S", "M", "L"] }, price: 10, costAvg: 5,
    });
    expect(r.status).toBe(400);
    expect(await variants(prod)).toHaveLength(0);
    // Empresa B: mismo SKU de producto y mismos códigos, sin conflicto con A.
    const bUser = await userIn(B, "main");
    const bToken = await sessionAgo(B, bUser, 0);
    const bProd = await product(B, "MTX-A");
    const rb = await t.http
      .post(`/api/products/${bProd}/variants`)
      .set("Authorization", bToken)
      .send({ attributes: { Talla: ["S", "M"] }, price: 1, costAvg: 1 });
    expect(rb.status, JSON.stringify(rb.body)).toBe(201);
    const rows = await variants(bProd);
    expect(rows.map((v: any) => [v.sku, v.tenantId])).toEqual([
      ["MTX-A-1", B], ["MTX-A-2", B],
    ]);
  });
});

// ── Plan de Casa: versión anterior (una consulta por fila), como referencia ──
async function planCasaAntes(tx: any, rows: Row[], actor: { branchId: string }) {
  const home = await tx.warehouse.findFirst({
    where: { branchId: actor.branchId, kind: "home", active: true },
  });
  if (!home) throw new Error("El almacén de reserva no está disponible.");
  const problems: { row?: number; message: string }[] = [];
  const changes = [];
  const seen = new Set<string>();
  const newBarcodes = new Set<string>();
  for (const row of rows) {
    if (seen.has(row.id)) {
      problems.push({ row: row.line, message: `El ID ${row.id} está repetido en el Excel.` });
      continue;
    }
    seen.add(row.id);
    const variant = await tx.variant.findFirst({
      where: { sku: row.id, branchId: actor.branchId },
      include: { product: { include: { category: true } } },
    });
    if (!variant) {
      const barcode = row.barcode ?? row.id;
      if (newBarcodes.has(barcode)) {
        problems.push({ row: row.line, message: `El código de barras ${barcode} está repetido en productos nuevos del Excel.` });
        continue;
      }
      newBarcodes.add(barcode);
      const skuTaken = await tx.variant.findUnique({ where: { sku: row.id } });
      const barcodeTaken = await tx.variant.findUnique({ where: { barcode: row.barcode ?? row.id } });
      const productTaken = await tx.product.findUnique({ where: { sku: "INV-" + row.id } });
      const category = await tx.category.findUnique({ where: { name: row.category } });
      if (skuTaken || barcodeTaken || productTaken || (category && category.branchId !== actor.branchId)) {
        problems.push({ row: row.line, message: `El ID, código o categoría de ${row.id} ya está usado por otro producto o sucursal.` });
        continue;
      }
      if ((category?.requiresLot || category?.requiresExpiry) && row.qty > 0) {
        problems.push({ row: row.line, message: `${row.id} exige lote. Registra su existencia por lote en ${home.name}.` });
        continue;
      }
      changes.push({ row, variantId: null as string | null, before: 0, after: row.qty, store: 0, costAvg: row.cost });
      continue;
    }
    if ((variant.product.category.requiresLot || variant.product.category.requiresExpiry) && row.qty > 0) {
      problems.push({ row: row.line, message: `${row.id} exige lote. Registra el conteo por lote en ${home.name}.` });
      continue;
    }
    const current = Number(
      (await tx.variantStock.findUnique({
        where: { variantId_warehouseId: { variantId: variant.id, warehouseId: home.id } },
      }))?.qty ?? 0,
    );
    const tracked = Number(
      (await tx.lotStock.aggregate({
        where: { warehouseId: home.id, lot: { variantId: variant.id } },
        _sum: { qty: true },
      }))._sum.qty ?? 0,
    );
    if (row.qty < tracked) {
      problems.push({ row: row.line, message: `${row.id}: el conteo queda por debajo de los lotes de ${home.name}.` });
      continue;
    }
    changes.push({ row, variantId: variant.id as string | null, before: current, after: row.qty, store: Number(variant.stock), costAvg: Number(variant.costAvg) });
  }
  const state = createHash("sha256")
    .update(JSON.stringify(changes.map((x) => [x.variantId ?? x.row.id, x.before, x.after, x.store, x.costAvg, x.row.cost])))
    .digest("hex");
  return { home, changes, problems, state };
}

describe("plan de Casa y vista previa · mismas respuestas, consultas fijas", () => {
  let client: any, proxied: any;
  const sql: string[] = [];
  let HOME = { id: "" };
  beforeAll(async () => {
    client = new PrismaClient({
      datasources: { db: { url: process.env.DATABASE_URL } },
      log: [{ emit: "event", level: "query" }],
    });
    client.$on("query", (e: any) => sql.push(e.query));
    proxied = tenantDatabaseProxy(client);
    [HOME] = await t.q(
      `SELECT id FROM "Warehouse" WHERE "tenantId"=$1::uuid AND "branchId"='main' AND kind='home'`,
      TENANT,
    );
    // Catálogo sintético de A/main: 300 variantes (cada 7.ª con lote decimal),
    // categoría con lote y otra sucursal de A con sus propios códigos.
    const catPlain = id(++seq), catLot = id(++seq), catOtra = id(++seq);
    await t.q(
      `INSERT INTO "Category" ("tenantId",id,name,"branchId","requiresLot","updatedAt") VALUES
       ($1::uuid,$2::uuid,'Plan simple','main',false,now()),($1::uuid,$3::uuid,'Plan lote','main',true,now()),($1::uuid,$4::uuid,'Plan otra','otra',false,now())`,
      TENANT, catPlain, catLot, catOtra,
    );
    await t.q(
      `INSERT INTO "Product" ("tenantId",id,name,sku,"categoryId","branchId","updatedAt")
       SELECT $1::uuid, md5('pp'||g)::uuid, 'Plan '||g, 'PP-'||g, CASE WHEN g%10=0 THEN $3::uuid ELSE $2::uuid END, 'main', now() FROM generate_series(1,300) g`,
      TENANT, catPlain, catLot,
    );
    await t.q(
      `INSERT INTO "Variant" ("tenantId",id,"productId",sku,barcode,"costAvg",price,stock,"branchId","updatedAt")
       SELECT $1::uuid, md5('pv'||g)::uuid, md5('pp'||g)::uuid, 'PLAN-'||g, 'PB-'||g, 10+g%5, 20+g%7, g%13, 'main', now() FROM generate_series(1,300) g`,
      TENANT,
    );
    await t.q(
      `INSERT INTO "VariantStock" ("tenantId","variantId","warehouseId",qty)
       SELECT $1::uuid, md5('pv'||g)::uuid, $2::uuid, g%9 FROM generate_series(1,300) g WHERE g%3<>0`,
      TENANT, HOME.id,
    );
    await t.q(
      `INSERT INTO "Lot" ("tenantId",id,"variantId","lotNumber","lotNumberNormalized",qty,cost,"branchId","updatedAt")
       SELECT $1::uuid, md5('pl'||g||k)::uuid, md5('pv'||g)::uuid, 'L'||k, 'l'||k, 1, 1, 'main', now()
       FROM generate_series(7,300,7) g, generate_series(1,2) k`,
      TENANT,
    );
    await t.q(
      `INSERT INTO "LotStock" ("tenantId","lotId","warehouseId",qty)
       SELECT $1::uuid, md5('pl'||g||k)::uuid, $2::uuid, CASE k WHEN 1 THEN 0.1 ELSE 0.2 END
       FROM generate_series(7,300,7) g, generate_series(1,2) k`,
      TENANT, HOME.id,
    );
    // Códigos de la otra sucursal de A y un producto INV- ya ocupado.
    await t.q(
      `INSERT INTO "Product" ("tenantId",id,name,sku,"categoryId","branchId","updatedAt") VALUES ($1::uuid,md5('po1')::uuid,'Otra','PO-1',$2::uuid,'otra',now()),($1::uuid,md5('pinv')::uuid,'Ocupado','INV-NUEVO-5',$2::uuid,'otra',now())`,
      TENANT, catOtra,
    );
    await t.q(
      `INSERT INTO "Variant" ("tenantId",id,"productId",sku,barcode,"costAvg",price,"branchId","updatedAt") VALUES ($1::uuid,md5('pvo1')::uuid,md5('po1')::uuid,'OTRA-1','OTRA-B1',1,1,'otra',now())`,
      TENANT,
    );
    // Empresa B con los mismos SKU: no debe cambiar el plan de A.
    const catB = id(++seq);
    await t.q(`INSERT INTO "Category" ("tenantId",id,name,"updatedAt") VALUES ($1::uuid,$2::uuid,'Plan simple',now())`, B, catB);
    await t.q(
      `INSERT INTO "Product" ("tenantId",id,name,sku,"categoryId","updatedAt") SELECT $1::uuid, md5('bp'||g)::uuid, 'B '||g, 'INV-NUEVO-'||g, $2::uuid, now() FROM generate_series(1,40) g`,
      B, catB,
    );
    await t.q(
      `INSERT INTO "Variant" ("tenantId",id,"productId",sku,barcode,"costAvg",price,"updatedAt") SELECT $1::uuid, md5('bv'||g)::uuid, md5('bp'||g)::uuid, 'NUEVO-'||g, 'NB-'||g, 1, 1, now() FROM generate_series(1,40) g`,
      B,
    );
  }, 120_000);
  afterAll(() => client?.$disconnect());

  // Filas del archivo: existentes, nuevas, repetidas, de otra sucursal, con lote.
  function rows(n: number, kind: "mix" | "own" | "new" = "mix"): Row[] {
    const out: Row[] = [];
    for (let i = 1; i <= n; i++) {
      const pick = kind === "own" ? 0 : kind === "new" ? 1 : i % 6;
      const k = ((i - 1) % 300) + 1;
      const base = { ref: null, name: "Fila " + i, qty: i % 5, cost: 10, price: 20, line: i + 1 };
      if (pick === 0) out.push({ ...base, id: "PLAN-" + k, barcode: null, category: "Plan simple" });
      else if (pick === 1) out.push({ ...base, id: "NUEVO-" + i, barcode: i % 11 === 0 ? "BAR-DUP" : null, category: i % 4 ? "Plan simple" : "Plan lote" });
      else if (pick === 2) out.push({ ...base, id: "PLAN-" + k, barcode: null, category: "Plan simple", qty: 0.25 });
      else if (pick === 3) out.push({ ...base, id: "OTRA-1", barcode: null, category: "Plan otra" });
      else if (pick === 4) out.push({ ...base, id: "PLAN-" + (i % 7 === 0 ? k : 14), barcode: null, category: "Plan simple", qty: 0.2 });
      else out.push({ ...base, id: "NUEVO-" + i, barcode: "PB-3", category: "Nueva categoría" });
    }
    return out;
  }
  async function inTenant<T>(fn: (tx: any) => Promise<T>) {
    return tenantScope.run({ tenantId: TENANT }, () => proxied.$transaction(fn));
  }
  function counting(tx: any) {
    const calls: string[] = [];
    const wrapped = new Proxy(tx, {
      get(target, prop) {
        const value = Reflect.get(target, prop, target);
        if (value && typeof value === "object" && typeof value.findMany === "function")
          return new Proxy(value, {
            get(d, m) {
              const f = Reflect.get(d, m, d);
              return typeof f === "function"
                ? (...a: unknown[]) => (calls.push(String(prop) + "." + String(m)), f.apply(d, a))
                : f;
            },
          });
        return value;
      },
    });
    return { wrapped, calls };
  }
  const normal = (r: any) => JSON.parse(JSON.stringify({ ...r, home: r.home?.id }));

  it("mismas respuestas que la versión de una consulta por fila (0, 1, 10, 100 y 1 500 filas)", async () => {
    for (const n of [0, 1, 10, 100, 1500]) {
      const file = rows(n);
      const [before, after] = await inTenant(async (tx) => [
        await planCasaAntes(tx, file, { branchId: "main" }),
        await planCasa(tx, file, { branchId: "main" }),
      ]);
      expect(normal(after), `n=${n}`).toEqual(normal(before));
      if (n >= 100) {
        expect(after.problems.length).toBeGreaterThan(0);
        expect(after.changes.some((c: any) => c.variantId)).toBe(true);
        expect(after.changes.some((c: any) => !c.variantId)).toBe(true);
      }
    }
  }, 120_000);

  it("lotes sumados en decimal: 0,1 + 0,2 frena un conteo de 0,25 y deja pasar 0,3", async () => {
    const file: Row[] = [
      { id: "PLAN-7", ref: null, name: "x", barcode: null, category: "Plan simple", qty: 0.25, cost: 1, price: 2, line: 2 },
      { id: "PLAN-14", ref: null, name: "y", barcode: null, category: "Plan simple", qty: 0.3, cost: 1, price: 2, line: 3 },
    ];
    const r = await inTenant((tx) => planCasa(tx, file, { branchId: "main" }));
    expect(r.problems.map((p: any) => p.row)).toEqual([2]);
    expect(r.changes.map((c: any) => c.row.id)).toEqual(["PLAN-14"]);
  });

  it("número fijo de llamadas: ≤ 7 con 1, 10, 100 y 1 500 filas; 4 sólo existentes; 5 sólo nuevas; 1 vacío", async () => {
    const count = async (file: Row[]) =>
      inTenant(async (tx) => {
        const c = counting(tx);
        await planCasa(c.wrapped, file, { branchId: "main" });
        return c.calls.length;
      });
    for (const n of [1, 10, 100, 1500]) expect(await count(rows(n)), `n=${n}`).toBeLessThanOrEqual(7);
    expect(await count(rows(50, "own"))).toBe(4);
    expect(await count(rows(50, "new"))).toBe(5);
    expect(await count([])).toBe(1);
    // La versión anterior crecía con las filas.
    const old = await inTenant(async (tx) => {
      const c = counting(tx);
      await planCasaAntes(c.wrapped, rows(100), { branchId: "main" });
      return c.calls.length;
    });
    expect(old).toBeGreaterThan(100);
  }, 60_000);

  it("SQL emitido: mismo número de sentencias con 10, 100 y 1 000 filas (sin contar la preparación de RLS)", async () => {
    const statements = async (file: Row[]) => {
      sql.length = 0;
      await inTenant((tx) => planCasa(tx, file, { branchId: "main" }));
      return sql.filter((s) => !/^(BEGIN|COMMIT|ROLLBACK|SET |SELECT set_config)/i.test(s)).length;
    };
    const s10 = await statements(rows(10));
    expect(await statements(rows(100))).toBe(s10);
    expect(await statements(rows(1000))).toBe(s10);
    // 7 llamadas Prisma = 10 sentencias: la variante trae producto y categoría
    // (2 más) y las existencias por lote traen su lote (1 más).
    expect(s10).toBe(10);
    // La versión anterior: varias sentencias por fila.
    sql.length = 0;
    await inTenant((tx) => planCasaAntes(tx, rows(100), { branchId: "main" }));
    const old = sql.filter((s) => !/^(BEGIN|COMMIT|ROLLBACK|SET |SELECT set_config)/i.test(s)).length;
    if (process.env.QA_SQL) console.log("QA_SQL antes(100 filas)=" + old + " ahora=" + s10);
    expect(old).toBeGreaterThan(200);
  }, 60_000);

  it("vista previa del importador: una sola lectura de categorías con 1, 10 o 60 categorías", async () => {
    const actor = { id: id(2), branchId: "main", name: "QA", role: "admin", permissions: ["*"], tenantId: TENANT } as any;
    const file = (cats: number, n: number): Row[] =>
      Array.from({ length: n }, (_, i) => ({
        id: "PV-" + i, ref: null, name: "Vista " + i, barcode: null,
        category: i % cats === 0 ? "Plan lote" : "Cat vista " + (i % cats),
        qty: 1, cost: 10, price: 20, line: i + 2,
      }));
    const categoryReads = async (rows: Row[]) =>
      inTenant(async (tx) => {
        const c = counting(tx);
        const report = await previewInventory(c.wrapped, rows, actor, { origen: "qa" } as any);
        return { n: c.calls.filter((k) => k.startsWith("category.")).length, report };
      });
    for (const cats of [1, 10, 60]) {
      const { n } = await categoryReads(file(cats, Math.max(cats, 60)));
      expect(n, `cats=${cats}`).toBe(1);
    }
    const five = await categoryReads(file(5, 5));
    const many = await categoryReads(file(5, 500));
    expect(five.n).toBe(1);
    expect(many.n).toBe(1);
    // «Plan lote» existe y exige lote: la simulación avisa que la carga real se detendría.
    expect(JSON.stringify(many.report.blocking)).toMatch(/Plan lote/);
  }, 60_000);
});
