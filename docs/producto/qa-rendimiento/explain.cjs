/* eslint-disable @typescript-eslint/no-require-imports */
/* global require, __dirname, process, console */
const { Client } = require(require.resolve("pg", { paths: [require("node:path").resolve(__dirname, "../../../node_modules/.pnpm/node_modules")] }));
const crypto = require("node:crypto");
const u = (t) => { const h = crypto.createHash("md5").update(t).digest("hex"); return `${h.slice(0,8)}-${h.slice(8,12)}-${h.slice(12,16)}-${h.slice(16,20)}-${h.slice(20)}`; };
const T = { A: u("tenant-A"), B: u("tenant-B") };
// Rango de reporte: noviembre 2026 en UTC-4 (incluye el final).
const D1 = "2026-11-01T04:00:00.000Z", D2 = "2026-12-01T03:59:59.999Z";
const CASES = [
 ["01", "Sale courier/pending", `SELECT "id","number","createdAt","courierName","courierFee","customerId" FROM public."Sale" WHERE "tenantId"=$1::uuid AND "branchId"=$2::text AND "status"='completed' AND "courierFee">0 AND "courierPaidAt" IS NULL AND "createdAt">=$3::timestamp AND "createdAt"<=$4::timestamp ORDER BY "createdAt" DESC, "id" DESC`, (t,b)=>[t,b,D1,D2]],
 ["02", "Sale agregado reporte", `SELECT COUNT(*)::int n, SUM("total")::text s, SUM("taxTotal")::text tx, SUM("costTotal")::text c FROM public."Sale" WHERE "tenantId"=$1::uuid AND "branchId"=$2::text AND "status"='completed' AND "createdAt">=$3::timestamp AND "createdAt"<=$4::timestamp`, (t,b)=>[t,b,D1,D2]],
 ["03a", "Product activos página 1", `SELECT "id","name","sku","categoryId","active" FROM public."Product" WHERE "tenantId"=$1::uuid AND "branchId"=$2::text AND "active"=$3::boolean ORDER BY "name" ASC LIMIT $4 OFFSET $5`, (t,b)=>[t,b,true,60,0]],
 ["03b", "Product inactivos página 1", `SELECT "id","name","sku","categoryId","active" FROM public."Product" WHERE "tenantId"=$1::uuid AND "branchId"=$2::text AND "active"=$3::boolean ORDER BY "name" ASC LIMIT $4 OFFSET $5`, (t,b)=>[t,b,false,60,0]],
 ["04f", "Variant por categoría frecuente", `SELECT v."id",v."sku" FROM public."Variant" v WHERE v."tenantId"=$1::uuid AND v."branchId"=$2::text AND v."productId" IN (SELECT p."id" FROM public."Product" p WHERE p."categoryId"=$3::uuid) ORDER BY v."id"`, (t,b,k)=>[t,b,u(k+b+"cat1")]],
 ["04r", "Variant por categoría rara", `SELECT v."id",v."sku" FROM public."Variant" v WHERE v."tenantId"=$1::uuid AND v."branchId"=$2::text AND v."productId" IN (SELECT p."id" FROM public."Product" p WHERE p."categoryId"=$3::uuid) ORDER BY v."id"`, (t,b,k)=>[t,b,u(k+b+"cat3")]],
 ["04v", "Variant por categoría vacía", `SELECT v."id",v."sku" FROM public."Variant" v WHERE v."tenantId"=$1::uuid AND v."branchId"=$2::text AND v."productId" IN (SELECT p."id" FROM public."Product" p WHERE p."categoryId"=$3::uuid) ORDER BY v."id"`, (t,b,k)=>[t,b,u(k+b+"cat4")]],
 ["05", "Variant activas por SKU", `SELECT "id","sku","stock","costAvg","productId" FROM public."Variant" WHERE "tenantId"=$1::uuid AND "branchId"=$2::text AND "active"=true ORDER BY "sku" ASC`, (t,b)=>[t,b]],
 ["06", "Customer activos por nombre", `SELECT "id","name","active" FROM public."Customer" WHERE "tenantId"=$1::uuid AND "branchId"=$2::text AND "active"=true ORDER BY "name" ASC`, (t,b)=>[t,b]],
 ["07", "CashSession apertura en rango", `SELECT "id","openedAt","closedAt","userId" FROM public."CashSession" WHERE "tenantId"=$1::uuid AND "branchId"=$2::text AND "openedAt">=$3::timestamp AND "openedAt"<=$4::timestamp ORDER BY "id"`, (t,b)=>[t,b,D1,D2]],
 ["08", "CashSession últimos 30 cierres", `SELECT "id","closedAt" FROM public."CashSession" WHERE "tenantId"=$1::uuid AND "branchId"=$2::text AND "closedAt" IS NOT NULL ORDER BY "closedAt" DESC LIMIT $3::int`, (t,b)=>[t,b,30]],
 ["09", "Expense en rango no anulados", `SELECT "id","amount","categoryId","date" FROM public."Expense" WHERE "tenantId"=$1::uuid AND "branchId"=$2::text AND "voided"=false AND "date">=$3::timestamp AND "date"<=$4::timestamp ORDER BY "id"`, (t,b)=>[t,b,D1,D2]],
 ["10", "AuditLog bitácora 300", `SELECT "id","action","createdAt" FROM public."AuditLog" WHERE "tenantId"=$1::uuid AND "branchId"=$2::text AND NOT ("action" LIKE $3::text) ORDER BY "createdAt" DESC LIMIT $4`, (t,b)=>[t,b,"gv\\_%",300]],
 ["11", "AuditLog cost_change en rango", `SELECT "createdAt","entityId","userId" FROM public."AuditLog" WHERE "tenantId"=$1::uuid AND "branchId"=$2::text AND "action"=$3::text AND "createdAt">=$4::timestamp AND "createdAt"<=$5::timestamp ORDER BY "createdAt","entityId"`, (t,b)=>[t,b,"cost_change",D1,D2]],
 ["12", "Payment comisiones de abonos", `SELECT SUM("feeAmount")::text s, COUNT(*)::int n FROM public."Payment" WHERE "tenantId"=$1::uuid AND "entryType"='installment' AND "status"='ok' AND "createdAt">=$3::timestamp AND "createdAt"<=$4::timestamp AND "saleId" IN (SELECT s."id" FROM public."Sale" s WHERE s."branchId"=$2::text AND s."status"='completed')`, (t,b)=>[t,b,D1,D2]],
 ["13", "PurchaseOrder por fecha desc", `SELECT "id","number","createdAt","total" FROM public."PurchaseOrder" WHERE "tenantId"=$1::uuid AND "branchId"=$2::text ORDER BY "createdAt" DESC, "id"`, (t,b)=>[t,b]],
 ["14", "SupplierPayment en rango", `SELECT "id","amount","createdAt" FROM public."SupplierPayment" WHERE "tenantId"=$1::uuid AND "branchId"=$2::text AND "createdAt">=$3::timestamp AND "createdAt"<=$4::timestamp ORDER BY "id"`, (t,b)=>[t,b,D1,D2]],
 ["15", "InventoryCount por fecha desc", `SELECT "id","createdAt","status" FROM public."InventoryCount" WHERE "tenantId"=$1::uuid AND "branchId"=$2::text ORDER BY "createdAt" DESC, "id"`, (t,b)=>[t,b]],
];
function walk(n, acc) { acc.nodes.push(n["Node Type"] + (n["Index Name"] ? "(" + n["Index Name"] + ")" : "")); for (const c of n.Plans || []) walk(c, acc); return acc; }
const med = (a) => { const s=[...a].sort((x,y)=>x-y); return s[Math.floor(s.length/2)]; };
(async () => {
  const db = process.argv[2], reps = Number(process.argv[3] || 7);
  const c = new Client({ host: "127.0.0.1", port: 55433, user: "qa_reader", database: db }); await c.connect();
  const out = [];
  for (const [code, label, sql, params] of CASES)
   for (const [k, b] of [["A","main"],["B","main"],["A","sucursal2"]]) {
    const p = params(T[k], b, k);
    const runs = []; let rows, plan;
    for (let i = 0; i < reps + 2; i++) {
      await c.query("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
      await c.query("SET LOCAL ROLE nexora_tenant_runtime");
      await c.query("SELECT set_config('app.tenant_id', $1::text, true)", [T[k]]);
      const who = (await c.query("SELECT current_user, current_setting('row_security') rs")).rows[0];
      if (who.current_user !== "nexora_tenant_runtime" || who.rs !== "on") throw new Error("rol");
      const t0 = process.hrtime.bigint();
      const r = await c.query(sql, p);
      const ms = Number(process.hrtime.bigint() - t0) / 1e6;
      if (i === 0) rows = r.rows;
      if (i >= 2) runs.push(ms);
      if (i === reps + 1) plan = (await c.query("EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON) " + sql, p)).rows[0]["QUERY PLAN"][0];
      await c.query("ROLLBACK");
    }
    const root = plan.Plan;
    out.push({ code, label, tenant: k, branch: b, filas: rows.length,
      huella: crypto.createHash("md5").update(JSON.stringify(rows)).digest("hex"),
      nodos: walk(root, { nodes: [] }).nodes, estimadas: root["Plan Rows"], reales: root["Actual Rows"],
      hit: root["Shared Hit Blocks"], read: root["Shared Read Blocks"], tempW: root["Temp Written Blocks"] || 0,
      planMs: plan["Planning Time"], execMs: plan["Execution Time"], rutaMediana: +med(runs).toFixed(3), muestras: runs.length });
  }
  console.log(JSON.stringify(out));
  await c.end();
})().catch(e => { console.error(e); process.exit(1); });
