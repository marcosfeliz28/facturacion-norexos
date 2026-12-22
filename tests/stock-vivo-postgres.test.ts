// N1-035: lector de stock.changed contra PostgreSQL real, con las migraciones
// reales (el disparador real genera los eventos) y el receptor del borde
// servido por HTTP local. Datos FICTICIOS. Base: NEXORA_TEST_PG_URL local o
// PostgreSQL embebido.
import { execFile } from "node:child_process";
import { createServer as createNetServer } from "node:net";
import { createServer, type Server } from "node:http";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { createRequire } from "node:module";
import { promisify } from "node:util";
import { fileURLToPath } from "node:url";
import EmbeddedPostgres from "embedded-postgres";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { LectorStockVivo, enviarHttp } from "../apps/api/src/stock-vivo/lector";
import {
  configStockVivo,
  proximaConciliacionRD,
} from "../apps/api/src/stock-vivo/nucleo";
import {
  arrancarStockVivo,
  urlDedicada,
} from "../apps/api/src/stock-vivo/worker";
import {
  Receptor,
  leerMapaRopa,
  type Almacen,
} from "../apps/stock-vivo-edge/src/receptor";
import { PublicCatalogController } from "../apps/api/src/public-catalog";

const root = resolve(fileURLToPath(new URL("..", import.meta.url)));
const apiRequire = createRequire(join(root, "apps", "api", "package.json"));
const prismaCli = apiRequire.resolve("prisma/build/index.js");
const { PrismaClient } = apiRequire("@prisma/client");
const { Client } = createRequire(
  createRequire(import.meta.url).resolve("embedded-postgres"),
)("pg");
const run = promisify(execFile);
const freePort = () =>
  new Promise<number>((ok, ko) => {
    const s = createNetServer();
    s.once("error", ko);
    s.listen(0, "127.0.0.1", () => {
      const a = s.address();
      s.close(() =>
        a && typeof a !== "string" ? ok(a.port) : ko(new Error("puerto")),
      );
    });
  });

const DATABASE = "nexora_stock_vivo";
const SECRETO = "secreto-ficticio-de-pruebas-n1-035-xx";
// Ids FICTICIOS.
const id = (n: number) =>
  `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const V = {
  A: id(1), // suplemento 10 → disponible
  B: id(2), // suplemento 2 → pocas
  C: id(3), // maquillaje 10 → disponible
  P0: id(4), // precio 0 → consultar
  D: id(5), // con lote que vencerá → disponible, luego agotado
  B2: id(6), // otra sucursal
  R1: id(7), // Ropa con pareja (ficticia)
  R2: id(8), // Ropa sin pareja
};
const ROPA_WEB = "ropa-ficticia-01-m";

let adminUrl = "";
let dbUrl = "";
let stopServer: () => Promise<void> = async () => undefined;
let sql: any;
let prisma: any;
let http: Server;
let receptorUrl = "";
const clientes: any[] = [];

// Receptor del borde en memoria detrás de HTTP local («Cloudflare» simulado).
const m = new Map<string, unknown>();
const almacen: Almacen = {
  get: async <T>(k: string) => m.get(k) as T | undefined,
  put: async (e) => {
    for (const [k, v] of Object.entries(e)) m.set(k, v);
  },
  list: async <T>(p: string) =>
    new Map([...m].filter(([k]) => k.startsWith(p))) as Map<string, T>,
  setAlarm: async () => {},
};
const pestaña: string[] = [];
const receptor = new Receptor(almacen, {
  secreto: SECRETO,
  encendidoVar: true,
  ropa: leerMapaRopa(JSON.stringify({ [V.R1]: ROPA_WEB })),
  origenes: ["https://macgen.store"],
  ahora: () => Date.now(),
  sockets: () => [{ send: (t: string) => pestaña.push(t), close: () => {} }],
});
const recibidos: { instancia: string; cuerpo: any; status: number }[] = [];
const cambiosDe = (desde: number) =>
  recibidos
    .slice(desde)
    .filter((r) => r.cuerpo.tipo === "cambios" && r.status === 200);

let reloj = Date.now();
const cfg = (extra: Record<string, string> = {}) =>
  configStockVivo({
    STOCK_VIVO_ENABLED: "on",
    STOCK_VIVO_URL: receptorUrl,
    STOCK_VIVO_SECRET: SECRETO,
    ...extra,
  });
function lector(extra: Record<string, string> = {}) {
  const db = new PrismaClient({
    datasources: { db: { url: urlDedicada(dbUrl) } },
  });
  clientes.push(db);
  const c = cfg(extra);
  const l: LectorStockVivo = new LectorStockVivo(db, c, {
    ahora: () => reloj,
    esperar: async () => {},
    enviar: (cuerpo) => enviarHttp(c, l.instancia)(cuerpo),
  });
  return Object.assign(l, { db });
}

beforeAll(async () => {
  const external = process.env.NEXORA_TEST_PG_URL;
  if (
    external &&
    !["127.0.0.1", "localhost", "[::1]"].includes(new URL(external).hostname)
  )
    throw new Error("NEXORA_TEST_PG_URL debe ser local para esta prueba.");
  if (external) adminUrl = external;
  else {
    const dataDir = await mkdtemp(join(tmpdir(), "nexora-stockvivo-db-"));
    const port = await freePort();
    const pg = new EmbeddedPostgres({
      databaseDir: dataDir,
      user: "nexora_test",
      password: "nexora_test_only",
      port,
      persistent: false,
      authMethod: "scram-sha-256",
      initdbFlags: ["--encoding=UTF8", "--locale=C"],
      postgresFlags: ["-c", "listen_addresses=127.0.0.1", "-c", "timezone=UTC"],
      onLog: () => undefined,
      onError: () => undefined,
    });
    await pg.initialise();
    await pg.start();
    adminUrl = `postgresql://nexora_test:nexora_test_only@127.0.0.1:${port}/postgres`;
    stopServer = async () => {
      await pg.stop().catch(() => undefined);
      await rm(dataDir, { recursive: true, force: true }).catch(
        () => undefined,
      );
    };
  }
  const u = new URL(adminUrl);
  u.pathname = "/" + DATABASE;
  dbUrl = u.toString();
  const admin = new Client({ connectionString: adminUrl });
  await admin.connect();
  await admin.query(`DROP DATABASE IF EXISTS "${DATABASE}" WITH (FORCE)`);
  await admin.query(`CREATE DATABASE "${DATABASE}"`);
  await admin.end();
  await run(
    process.execPath,
    [
      prismaCli,
      "migrate",
      "deploy",
      "--schema",
      join(root, "apps/api/prisma/schema.prisma"),
    ],
    {
      cwd: root,
      env: {
        ...process.env,
        DATABASE_URL: dbUrl,
        PRISMA_HIDE_UPDATE_MESSAGE: "1",
      },
      timeout: 180_000,
    },
  );
  sql = new Client({ connectionString: dbUrl });
  await sql.connect();
  prisma = new PrismaClient({ datasources: { db: { url: dbUrl } } });

  // Catálogo FICTICIO.
  const cat = async (name: string) =>
    (
      await sql.query(
        `INSERT INTO "Category"(id,name,"updatedAt") VALUES (gen_random_uuid(),$1,now())
         ON CONFLICT (name) DO UPDATE SET name = EXCLUDED.name RETURNING id`,
        [name],
      )
    ).rows[0].id;
  const sup = await cat("Suplementos");
  const maq = await cat("Maquillaje");
  const ropa = await cat("Ropa");
  await sql.query(
    `UPDATE "Category" SET "requiresExpiry" = false WHERE id = ANY($1)`,
    [[sup, maq, ropa]],
  );
  let n = 0;
  const prod = async (catId: string, branch = "main") =>
    (
      await sql.query(
        `INSERT INTO "Product"(id,name,sku,"categoryId","branchId","updatedAt")
         VALUES (gen_random_uuid(),$1,$2,$3,$4,now()) RETURNING id`,
        [`Producto ficticio ${++n}`, `FICT-P-${n}`, catId, branch],
      )
    ).rows[0].id;
  const variante = async (
    vid: string,
    productId: string,
    price: number,
    stock: number,
    branch = "main",
  ) =>
    sql.query(
      `INSERT INTO "Variant"(id,"productId",sku,barcode,"costAvg",price,stock,"branchId","updatedAt")
       VALUES ($1,$2,$3,$3,1,$4,$5,$6,now())`,
      [vid, productId, `FICT-V-${vid.slice(-4)}`, price, stock, branch],
    );
  const pSup = await prod(sup);
  await variante(V.A, pSup, 500, 10);
  await variante(V.B, pSup, 500, 2);
  await variante(V.P0, pSup, 0, 7);
  await variante(V.C, await prod(maq), 300, 10);
  const pD = await prod(sup);
  await variante(V.D, pD, 400, 5);
  await sql.query(
    `INSERT INTO "Lot"(id,"variantId","lotNumber","lotNumberNormalized","expiryDate",qty,cost,"updatedAt")
     VALUES (gen_random_uuid(),$1,'L-FICT','l-fict', now() + interval '30 days',5,1,now())`,
    [V.D],
  );
  await variante(V.B2, await prod(sup, "b2"), 500, 10, "b2");
  const pR = await prod(ropa);
  await variante(V.R1, pR, 900, 10);
  await variante(V.R2, pR, 900, 10);

  http = createServer(async (req, res) => {
    let cuerpo = "";
    for await (const c of req) cuerpo += c;
    const out = await receptor.ingesta(
      cuerpo,
      String(req.headers["x-sv-ts"]),
      String(req.headers["x-sv-firma"]),
    );
    recibidos.push({
      instancia: String(req.headers["x-sv-instancia"]),
      cuerpo: JSON.parse(cuerpo),
      status: out.status,
    });
    res
      .writeHead(out.status, { "content-type": "application/json" })
      .end(JSON.stringify(out.body));
  });
  await new Promise<void>((ok) => http.listen(0, "127.0.0.1", ok));
  const a = http.address();
  receptorUrl = `http://127.0.0.1:${a && typeof a !== "string" ? a.port : 0}`;
}, 300_000);

afterAll(async () => {
  for (const c of clientes) await c.$disconnect().catch(() => undefined);
  await prisma?.$disconnect().catch(() => undefined);
  await sql?.end().catch(() => undefined);
  if (http) await new Promise((ok) => http.close(() => ok(null)));
  if (adminUrl) {
    const admin = new Client({ connectionString: adminUrl });
    await admin.connect().catch(() => undefined);
    await admin
      .query(`DROP DATABASE IF EXISTS "${DATABASE}" WITH (FORCE)`)
      .catch(() => undefined);
    await admin.end().catch(() => undefined);
  }
  await stopServer();
}, 60_000);

const estadoEdge = (vid: string) => m.get("e:" + vid);
const maxEvento = async () =>
  BigInt(
    (await sql.query(`SELECT max(id)::text AS m FROM "RealtimeEvent"`)).rows[0]
      .m ?? 0,
  );

describe("N1-035 · lector de stock.changed (PostgreSQL real)", () => {
  let L1: ReturnType<typeof lector>;

  it("bandera apagada: no abre conexiones con la base", async () => {
    const antes = (
      await sql.query(
        `SELECT count(*)::int n FROM pg_stat_activity WHERE datname = $1`,
        [DATABASE],
      )
    ).rows[0].n;
    expect(
      await arrancarStockVivo({
        DATABASE_URL: dbUrl,
        STOCK_VIVO_URL: receptorUrl,
        STOCK_VIVO_SECRET: SECRETO,
      }),
    ).toBeUndefined();
    await new Promise((r) => setTimeout(r, 200));
    const despues = (
      await sql.query(
        `SELECT count(*)::int n FROM pg_stat_activity WHERE datname = $1`,
        [DATABASE],
      )
    ).rows[0].n;
    expect(despues).toBeLessThanOrEqual(antes); // una conexión de la migración puede estar cerrándose
    expect(recibidos).toHaveLength(0);
  });

  it("arranque: conciliación completa con estados sin ninguna cantidad, y el mismo conjunto que la ruta pública", async () => {
    L1 = lector();
    await L1.paso();
    expect(L1.activo).toBe(true);
    expect(L1.conciliaciones).toBe(1);
    const envios = cambiosDe(0);
    expect(envios).toHaveLength(1);
    const cambios = envios[0]!.cuerpo.cambios;
    for (const c of cambios)
      expect(Object.keys(c).sort()).toEqual(["estado", "id"]);
    expect(JSON.stringify(recibidos)).not.toMatch(
      /qty|quantity|stock|cost|sku|price|precio|cantidad/i,
    );
    expect(
      Object.fromEntries(cambios.map((c: any) => [c.id, c.estado])),
    ).toEqual({
      [V.A]: "disponible",
      [V.B]: "pocas",
      [V.C]: "disponible",
      [V.P0]: "consultar",
      [V.D]: "disponible",
    });
    // Mismo criterio de visibilidad que GET /api/public/catalog sobre la misma base.
    const ruta = new PublicCatalogController(prisma);
    const { items } = await (ruta as any).load();
    const publicas = items
      .flatMap((i: any) => i.variants.map((v: any) => v.id))
      .sort();
    expect(cambios.map((c: any) => c.id).sort()).toEqual(publicas);
  });

  it("un ajuste ficticio genera stock.changed y un envío con el estado correcto", async () => {
    const desde = recibidos.length;
    await sql.query(`UPDATE "Variant" SET stock = 0 WHERE id = $1`, [V.A]);
    const ev = (
      await sql.query(
        `SELECT data FROM "RealtimeEvent" WHERE type='stock.changed' ORDER BY id DESC LIMIT 1`,
      )
    ).rows[0];
    expect(ev.data.variantId).toBe(V.A);
    await L1.paso();
    const envios = cambiosDe(desde);
    expect(envios.map((e) => e.cuerpo.cambios)).toEqual([
      [{ id: V.A, estado: "agotado" }],
    ]);
    expect(envios[0]!.cuerpo.cursor).toBe(String(await maxEvento()));
    expect(estadoEdge(V.A)).toBe("agotado");
  });

  it("un cambio que no cambia el estado no produce envío", async () => {
    const desde = recibidos.length;
    await sql.query(`UPDATE "Variant" SET stock = 20 WHERE id = $1`, [V.C]);
    await L1.paso();
    expect(cambiosDe(desde)).toHaveLength(0);
  });

  it("evento de otra sucursal (o forjado con variante ajena) no se envía y queda registro", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const desde = recibidos.length;
    await sql.query(`UPDATE "Variant" SET stock = 0 WHERE id = $1`, [V.B2]);
    await sql.query(
      `INSERT INTO "RealtimeEvent"("branchId",type,data) VALUES ('main','stock.changed', jsonb_build_object('variantId',$1::text,'qtyOnHand',0))`,
      [V.B2],
    );
    await L1.paso();
    expect(cambiosDe(desde)).toHaveLength(0);
    expect(estadoEdge(V.B2)).toBeUndefined();
    expect(warn.mock.calls.flat().join(" ")).toMatch(/sucursal distinta/);
    warn.mockRestore();
  });

  it("con dos lectores, solo uno lee y envía (candado de sesión)", async () => {
    const L2 = lector();
    const desde = recibidos.length;
    await sql.query(`UPDATE "Variant" SET stock = 5 WHERE id = $1`, [V.B]); // pocas → disponible
    expect(await L2.paso()).toBe(30_000);
    expect(L2.activo).toBe(false);
    await L1.paso();
    expect(recibidos.slice(desde).map((r) => r.instancia)).toEqual([
      L1.instancia,
    ]);
    expect(recibidos.some((r) => r.instancia === L2.instancia)).toBe(false);
    await L2.db.$disconnect();
  });

  it("al reiniciar sigue desde el cursor del receptor, sin duplicar", async () => {
    reloj += 61_000; // fuerza la señal de vida, que lleva el cursor
    await L1.paso();
    const cursor = BigInt(m.get("cursor") as string);
    expect(cursor).toBe(await maxEvento());
    await L1.db.$disconnect(); // reinicio: se suelta el candado
    await sql.query(`UPDATE "Variant" SET stock = 2 WHERE id = $1`, [V.C]);
    const desde = recibidos.length;
    const L3 = lector({ STOCK_VIVO_CONCILIAR_HORAS: "24" });
    await L3.paso();
    expect(L3.activo).toBe(true);
    expect(L3.ultimoDesde).toBe(cursor);
    expect(L3.conciliaciones).toBe(1); // concilia al arrancar, pero sin repetir nada
    expect(cambiosDe(desde).map((e) => e.cuerpo.cambios)).toEqual([
      [{ id: V.C, estado: "pocas" }],
    ]);
    L1 = L3;
  });

  it("vencimiento por la fecha: el disparador no avisa; la conciliación de las 00:05 RD lo detecta", async () => {
    await sql.query(
      `UPDATE "Lot" SET "expiryDate" = now() - interval '2 days' WHERE "variantId" = $1`,
      [V.D],
    );
    const desde = recibidos.length;
    await L1.paso();
    expect(cambiosDe(desde)).toHaveLength(0);
    // Solo pasa las 00:05 de Santo Domingo (menos de las 24 h de la periódica).
    reloj = proximaConciliacionRD(reloj) + 1000;
    await L1.paso();
    expect(L1.conciliaciones).toBe(2);
    expect(cambiosDe(desde).map((e) => e.cuerpo.cambios)).toEqual([
      [{ id: V.D, estado: "agotado" }],
    ]);
  });

  it("cada N horas: precio a 0 y despublicación (sin evento de stock) salen como «consultar»", async () => {
    await L1.db.$disconnect();
    const L6 = lector({ STOCK_VIVO_CONCILIAR_HORAS: "1" });
    await L6.paso(); // arranque: concilia y no hay nada nuevo
    expect(L6.conciliaciones).toBe(1);
    await sql.query(`UPDATE "Variant" SET price = 0 WHERE id = $1`, [V.B]);
    await sql.query(`UPDATE "Variant" SET active = false WHERE id = $1`, [V.C]);
    const desde = recibidos.length;
    reloj += 2 * 3_600_000; // más de 1 h, lejos de las 00:05 RD
    await L6.paso();
    expect(L6.conciliaciones).toBe(2);
    const cambios = cambiosDe(desde).flatMap((e) => e.cuerpo.cambios);
    expect(cambios).toEqual(
      expect.arrayContaining([
        { id: V.B, estado: "consultar" },
        { id: V.C, estado: "consultar" },
      ]),
    );
    expect(cambios).toHaveLength(2);
    L1 = L6;
  });

  it("cursor caducado (eventos borrados por la retención): conciliación completa sin duplicar", async () => {
    await sql.query(`UPDATE "Variant" SET stock = 3 WHERE id = $1`, [V.A]); // A: agotado → pocas
    const max = await maxEvento();
    m.set("cursor", "1");
    await sql.query(`DELETE FROM "RealtimeEvent" WHERE id < $1`, [String(max)]);
    await L1.db.$disconnect();
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const desde = recibidos.length;
    const L4 = lector();
    await L4.paso();
    expect(warn.mock.calls.flat().join(" ")).toMatch(/cursor caducado/);
    warn.mockRestore();
    expect(L4.ultimoDesde).toBe(max);
    expect(L4.conciliaciones).toBe(1);
    expect(cambiosDe(desde).map((e) => e.cuerpo.cambios)).toEqual([
      [{ id: V.A, estado: "pocas" }],
    ]);
    L1 = L4;
  });

  it("Ropa ficticia: con STOCK_VIVO_ROPA=on solo la variante con pareja; la pestaña ve el id de la ficha", async () => {
    await L1.db.$disconnect();
    const desde = recibidos.length;
    pestaña.length = 0;
    const L5 = lector({ STOCK_VIVO_ROPA: "on" });
    await L5.paso();
    expect(cambiosDe(desde).map((e) => e.cuerpo.cambios)).toEqual([
      [{ id: V.R1, estado: "disponible" }],
    ]);
    expect(estadoEdge(V.R2)).toBeUndefined();
    const visto = pestaña.map((t) => JSON.parse(t));
    expect(visto.at(-1)).toEqual({
      t: "cambios",
      seq: expect.any(Number),
      estados: { [ROPA_WEB]: "disponible" },
    });
    expect(pestaña.join()).not.toContain(V.R1);
    expect(pestaña.join()).not.toContain(V.R2);
    await L5.db.$disconnect();
  });
});
