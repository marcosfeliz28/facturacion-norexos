/* eslint-disable @typescript-eslint/no-require-imports */
/* global require, __dirname, process, console */
const { Client } = require(require.resolve("pg", { paths: [require("node:path").resolve(__dirname, "../../../node_modules/.pnpm/node_modules")] }));
const crypto = require("node:crypto");
const u = (t) => { const h = crypto.createHash("md5").update(t).digest("hex"); return `${h.slice(0,8)}-${h.slice(8,12)}-${h.slice(12,16)}-${h.slice(16,20)}-${h.slice(20)}`; };
const A = u("tenant-A"), B = u("tenant-B");
const TABLES = ["Sale","Product","Variant","Customer","CashSession","Expense","AuditLog","Payment","PurchaseOrder","SupplierPayment","InventoryCount","Settings","Branch"];
const POL = `WITH wanted AS (SELECT unnest($1::text[]) AS tabla)
SELECT w.tabla, c.relrowsecurity AS enabled, c.relforcerowsecurity AS forced, pg_get_userbyid(c.relowner) AS propietario,
 row_security_active(c.oid) AS activa, p.policyname, p.permissive, p.roles::text, p.cmd, p.qual, p.with_check
FROM wanted w LEFT JOIN pg_class c ON c.relname=w.tabla AND c.relnamespace='public'::regnamespace
LEFT JOIN pg_policies p ON p.schemaname='public' AND p.tablename=w.tabla ORDER BY w.tabla, p.policyname`;
async function inTenant(c, tid, fn) {
  await c.query("BEGIN READ ONLY"); await c.query("SET LOCAL ROLE nexora_tenant_runtime");
  if (tid) await c.query("SELECT set_config('app.tenant_id', $1::text, true)", [tid]);
  try { return await fn(); } finally { await c.query("ROLLBACK"); }
}
(async () => {
  const db = process.argv[2]; const out = { db };
  const c = new Client({ host: "127.0.0.1", port: 55433, user: "qa_reader", database: db }); await c.connect();
  const su = new Client({ host: "127.0.0.1", port: 55433, user: "postgres", database: db }); await su.connect();
  out.sessionUser = (await c.query("SELECT session_user, rolsuper, rolbypassrls FROM pg_roles WHERE rolname=session_user")).rows[0];
  out.identidad = await inTenant(c, A, async () => (await c.query(`SELECT current_user, session_user, rolbypassrls, rolsuper, current_setting('row_security') AS row_security, current_setting('app.tenant_id', true) AS contexto FROM pg_roles WHERE rolname=current_user`)).rows[0]);
  out.contextoEsA = out.identidad.contexto === A;
  const pol = await inTenant(c, A, async () => (await c.query(POL, [TABLES])).rows);
  out.politicas = pol.map(p => [p.tabla, p.enabled, p.forced, p.activa, p.policyname, p.cmd, p.roles, p.qual, p.with_check]);
  out.todasEnabledYActivas = TABLES.every(t => pol.some(p => p.tabla === t && p.enabled && p.activa && p.policyname));
  out.forcePorTabla = Object.fromEntries(TABLES.map(t => [t, pol.find(p => p.tabla === t)?.forced]));
  // Conteos por empresa bajo RLS frente a la referencia (superusuario, filtro explícito).
  out.conteos = {};
  let ok = true;
  for (const tid of [A, B, A]) for (const t of TABLES) {
    const r = await inTenant(c, tid, async () => (await c.query(`SELECT "tenantId"::text AS t, count(*)::int AS n FROM public."${t}" GROUP BY 1`)).rows);
    const ref = (await su.query(`SELECT count(*)::int AS n FROM public."${t}" WHERE "tenantId"=$1::uuid`, [tid])).rows[0].n;
    const good = r.every(x => x.t === tid) && (r[0]?.n ?? 0) === ref && (t === "Settings" || ref > 0);
    if (!good) ok = false;
    out.conteos[(tid === A ? "A" : "B") + ":" + t] = [r.map(x => (x.t === A ? "A" : x.t === B ? "B" : "OTRA") + "=" + x.n).join(","), "ref=" + ref, good ? "PASA" : "FALLA"];
  }
  out.conteosPorEmpresaPasan = ok;
  // Totales de ventas distintos A/B.
  out.totales = {};
  for (const [k, tid] of [["A", A], ["B", B]]) out.totales[k] = await inTenant(c, tid, async () => (await c.query(`SELECT sum(total)::text s FROM "Sale" WHERE status='completed'`)).rows[0].s);
  // Sin contexto: filas invisibles.
  out.sinContexto = await inTenant(c, null, async () => { try { return (await c.query(`SELECT count(*)::int n FROM "Sale"`)).rows[0].n; } catch (e) { return "error: " + e.code; } });
  // Sin contexto residual tras ROLLBACK.
  out.residual = await inTenant(c, null, async () => (await c.query(`SELECT current_setting('app.tenant_id', true) AS v`)).rows[0].v);
  // Paralelo: dos conexiones a la vez.
  const c2 = new Client({ host: "127.0.0.1", port: 55433, user: "qa_reader", database: db }); await c2.connect();
  const [pa, pb] = await Promise.all([inTenant(c, A, async () => (await c.query(`SELECT array_agg(DISTINCT "tenantId"::text) v, count(*)::int n FROM "Sale"`)).rows[0]),
                                      inTenant(c2, B, async () => (await c2.query(`SELECT array_agg(DISTINCT "tenantId"::text) v, count(*)::int n FROM "Sale"`)).rows[0])]);
  out.paralelo = { A: [pa.v?.length === 1 && pa.v[0] === A, pa.n], B: [pb.v?.length === 1 && pb.v[0] === B, pb.n] };
  // Escritura cruzada: insertar con tenantId de B estando en A debe fallar (WITH CHECK).
  await c.query("BEGIN"); await c.query("SET LOCAL ROLE nexora_tenant_runtime"); await c.query("SELECT set_config('app.tenant_id',$1::text,true)", [A]);
  try { await c.query(`INSERT INTO "Customer"(id,"tenantId",name,"updatedAt") VALUES (gen_random_uuid(), $1::uuid, 'x', now())`, [B]); out.escrituraCruzada = "FALLA: se permitió"; }
  catch (e) { out.escrituraCruzada = "rechazada " + e.code; } finally { await c.query("ROLLBACK"); }
  console.log(JSON.stringify(out, null, 1));
  await c.end(); await c2.end(); await su.end();
})().catch(e => { console.error(e); process.exit(1); });
