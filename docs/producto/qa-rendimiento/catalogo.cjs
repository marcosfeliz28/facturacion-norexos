/* eslint-disable @typescript-eslint/no-require-imports */
/* global require, __dirname, process, console */
const { Client } = require(require.resolve("pg", { paths: [require("node:path").resolve(__dirname, "../../../node_modules/.pnpm/node_modules")] }));
const NAMES = ["Sale_tenantId_branchId_createdAt_idx","Sale_tenantId_branchId_status_createdAt_idx","Product_tenantId_branchId_active_name_idx","Product_categoryId_idx","Variant_tenantId_branchId_active_idx","Customer_tenantId_branchId_active_name_idx","CashSession_tenantId_branchId_openedAt_idx","CashSession_tenantId_branchId_closedAt_idx","Expense_tenantId_branchId_date_idx","AuditLog_tenantId_branchId_createdAt_idx","AuditLog_tenantId_branchId_action_createdAt_idx","Payment_tenantId_entryType_createdAt_idx","PurchaseOrder_tenantId_branchId_createdAt_idx","SupplierPayment_tenantId_branchId_createdAt_idx","InventoryCount_tenantId_branchId_createdAt_idx"];
const SQL = `WITH expected AS (SELECT unnest($1::text[]) AS idx)
SELECT e.idx, t.relname AS tabla, i.oid::int AS oid, am.amname, x.indisvalid, x.indisready, x.indislive, x.indisunique, x.indnkeyatts, x.indnatts,
 pg_get_indexdef(i.oid) AS ddl, pg_get_expr(x.indpred,x.indrelid) AS pred, pg_relation_size(i.oid)::int AS bytes,
 (SELECT array_agg(pg_get_indexdef(i.oid,k,true) ORDER BY k) FROM generate_series(1,x.indnkeyatts) k) AS cols
FROM expected e LEFT JOIN pg_class i ON i.relname=e.idx AND i.relnamespace='public'::regnamespace
LEFT JOIN pg_index x ON x.indexrelid=i.oid LEFT JOIN pg_class t ON t.oid=x.indrelid LEFT JOIN pg_am am ON am.oid=i.relam ORDER BY e.idx`;
(async () => {
  const db = process.argv[2];
  const c = new Client({ host: "127.0.0.1", port: 55433, user: "postgres", database: db });
  await c.connect();
  const r = await c.query(SQL, [NAMES]);
  const ok = r.rows.every(x => x.tabla && x.amname === "btree" && x.indisvalid && x.indisready && x.indislive && !x.indisunique && !x.pred && x.indnkeyatts === x.indnatts);
  console.log(JSON.stringify({ db, filas: r.rows.length, resueltas: r.rows.filter(x => x.tabla).length, tablas: new Set(r.rows.map(x => x.tabla)).size, todasValidasBtreeNoUnicasSinPredNiInclude: ok,
    indices: r.rows.map(x => ({ idx: x.idx, tabla: x.tabla, oid: x.oid, cols: x.cols, bytes: x.bytes })) }));
  await c.end();
})();
