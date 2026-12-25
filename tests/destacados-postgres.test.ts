import { execFile } from "node:child_process";
import { createServer } from "node:net";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { createRequire } from "node:module";
import { promisify } from "node:util";
import { fileURLToPath } from "node:url";
import EmbeddedPostgres from "embedded-postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  priceDropsSql,
  topSellersSql,
} from "../apps/api/src/public-highlights";

// Más vendidos y bajas de precio de la tienda contra PostgreSQL real y datos
// inventados: NEXORA_TEST_PG_URL (solo local) o uno embebido.
const root = resolve(fileURLToPath(new URL("..", import.meta.url)));
const apiRequire = createRequire(join(root, "apps", "api", "package.json"));
const prismaCli = apiRequire.resolve("prisma/build/index.js");
const { PrismaClient } = apiRequire("@prisma/client");
const { Client } = createRequire(
  createRequire(import.meta.url).resolve("embedded-postgres"),
)("pg");
const run = promisify(execFile);

const freePort = () =>
  new Promise<number>((resolvePort, reject) => {
    const server = createServer();
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      if (!address || typeof address === "string") {
        server.close();
        reject(new Error("No se pudo reservar un puerto para PostgreSQL."));
        return;
      }
      server.close((error) =>
        error ? reject(error) : resolvePort(address.port),
      );
    });
  });

const DATABASE = "nexora_destacados";
let adminUrl = "";
let stopServer: () => Promise<void> = async () => undefined;
let prisma: any;

const urlFor = (db: string) => {
  const u = new URL(adminUrl);
  u.pathname = "/" + db;
  return u.toString();
};

beforeAll(async () => {
  const external = process.env.NEXORA_TEST_PG_URL;
  // Esta prueba crea y borra su base: solo contra un servidor local o el embebido.
  if (
    external &&
    !["127.0.0.1", "localhost", "[::1]"].includes(new URL(external).hostname)
  )
    throw new Error(
      "NEXORA_TEST_PG_URL debe ser local para la prueba de destacados.",
    );
  if (external) adminUrl = external;
  else {
    const dataDir = await mkdtemp(join(tmpdir(), "nexora-destacados-db-"));
    const port = await freePort();
    const database = new EmbeddedPostgres({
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
    await database.initialise();
    await database.start();
    adminUrl = `postgresql://nexora_test:nexora_test_only@127.0.0.1:${port}/postgres`;
    stopServer = async () => {
      await database.stop().catch(() => undefined);
      await rm(dataDir, { recursive: true, force: true }).catch(
        () => undefined,
      );
    };
  }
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
      join(root, "apps", "api", "prisma", "schema.prisma"),
    ],
    {
      cwd: root,
      env: {
        ...process.env,
        DATABASE_URL: urlFor(DATABASE),
        PRISMA_HIDE_UPDATE_MESSAGE: "1",
      },
      timeout: 120_000,
    },
  );
  prisma = new PrismaClient({ datasourceUrl: urlFor(DATABASE) });
  await seed();
}, 180_000);

afterAll(async () => {
  await prisma?.$disconnect();
  await stopServer();
});

const DAY = 86_400_000;
const now = new Date("2026-12-21T12:00:00.000Z");
const ago = (days: number, ms = 0) => new Date(now.getTime() - days * DAY - ms);
const id = (n: number) =>
  `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
let serial = 0;

async function product(
  n: number,
  categoryId: string,
  price = 100,
  active = true,
) {
  await prisma.product.create({
    data: { id: id(n), name: `P${n}`, sku: `P${n}`, categoryId },
  });
  await prisma.variant.create({
    data: {
      id: id(n + 1000),
      productId: id(n),
      sku: `V${n}`,
      barcode: `B${n}`,
      costAvg: 1,
      price,
      active,
      createdAt: ago(300),
    },
  });
}
/** Venta de `qty` unidades y, si se pide, su devolución. */
async function sale(
  n: number,
  qty: number,
  at: Date,
  over: Record<string, unknown> = {},
  back?: { qty: number; at: Date },
) {
  const money = { discount: 0, tax: 0 };
  const s = await prisma.sale.create({
    data: {
      number: `S${++serial}`,
      offlineUuid: id(900_000 + serial),
      sellerId: id(1),
      subtotal: qty * 100,
      discountTotal: 0,
      taxTotal: 0,
      total: qty * 100,
      costTotal: qty,
      createdAt: at,
      items: {
        create: {
          variantId: id(n + 1000),
          qty,
          unitPrice: 100,
          unitCost: 1,
          lineTotal: qty * 100,
          ...money,
        },
      },
      ...over,
    },
    include: { items: true },
  });
  if (back)
    await prisma.saleReturn.create({
      data: {
        saleId: s.id,
        number: `R${serial}`,
        reason: "prueba",
        total: back.qty * 100,
        taxTotal: 0,
        costTotal: back.qty,
        refundMethod: "cash",
        userId: id(1),
        items: [{ saleItemId: s.items[0].id, qty: back.qty }],
        createdAt: back.at,
      },
    });
}
const change = (n: number, before: number, after: number, at: Date) =>
  prisma.auditLog.create({
    data: {
      userId: id(1),
      action: "price_change",
      entity: "variant",
      entityId: id(n + 1000),
      before: { price: String(before) },
      after: { price: String(after) },
      createdAt: at,
    },
  });

async function seed() {
  const cat = (
    await prisma.category.create({ data: { name: "Prueba destacados" } })
  ).id;
  const gv = (await prisma.category.create({ data: { name: "GV prueba" } })).id;
  for (let n = 1; n <= 10; n++) await product(n, n === 5 ? gv : cat);
  await sale(1, 5, ago(3), {}, { qty: 2, at: ago(1) }); // neto 3
  await sale(2, 3, ago(3)); // empata con el 1
  await sale(3, 2, ago(3)); // 2 en la ventana…
  await sale(3, 9, ago(50), {}, { qty: 9, at: ago(40) }); // …lo de antes no cuenta
  await sale(4, 9, ago(3), { status: "voided" });
  await sale(5, 9, ago(3)); // GV
  await sale(6, 1, ago(30)); // límite exacto: entra
  await sale(7, 9, ago(30, 1)); // un milisegundo antes: no
  await sale(8, 4, ago(40), {}, { qty: 4, at: ago(2) }); // neto negativo
  await sale(9, 2, ago(3), {}, { qty: 2, at: ago(2) }); // neto cero
  await sale(10, 9, ago(3), { branchId: "otra" });

  // [producto, antes, ahora, fecha de la baja, cambio previo, precio de hoy, activa]
  const drops: [number, number, number, Date, Date?, number?, boolean?][] = [
    [21, 100, 95, ago(10)], // 5 % exacto: entra
    [22, 10_000, 9_501, ago(10)], // 4.99 %
    [23, 100, 30, ago(10)], // 70 % exacto: entra
    [24, 10_000, 2_999, ago(10)], // 70.01 %
    [25, 100, 80, ago(60)], // 60 días exactos: entra
    [26, 100, 80, ago(60, 1)],
    [27, 100, 75, ago(10), ago(40)], // 30 días vigente exactos: entra
    [28, 100, 75, ago(10), ago(40, -1)],
    [29, 100, 75, ago(10), undefined, 74], // cambió luego sin registro
    [30, 100, 75, ago(10), undefined, 75, false], // inactiva
    [31, 75, 100, ago(10)], // subida
  ];
  for (const [n, before, after, at, prev, price, active] of drops) {
    await product(n, cat, price ?? after, active);
    if (prev) await change(n, 90, before, prev);
    await change(n, before, after, at);
  }
  // Bajó y volvió a subir: manda el último cambio.
  await product(32, cat, 100);
  await change(32, 100, 70, ago(50));
  await change(32, 70, 100, ago(5));
}

describe("destacados de la tienda en PostgreSQL", () => {
  it("más vendidos: neto de devoluciones, sin anuladas, GV ni otra sucursal; 30 días exactos y empate estable", async () => {
    const rows = await prisma.$queryRaw(topSellersSql("main", now));
    expect(rows).toEqual([1, 2, 3, 6].map((n) => ({ id: id(n) })));
  });
  it("sin ventas en el período devuelve lista vacía", async () => {
    expect(await prisma.$queryRaw(topSellersSql("main", ago(200)))).toEqual([]);
  });
  it("bajas: límites exactos de 5 %, 70 %, 30 y 60 días, de mayor a menor", async () => {
    const rows = await prisma.$queryRaw(priceDropsSql("main", now));
    expect(
      rows.map((r: any) => [
        r.productId,
        r.variantId,
        Number(r.antes),
        Number(r.ahora),
      ]),
    ).toEqual(
      [
        [23, 100, 30],
        [27, 100, 75],
        [25, 100, 80],
        [21, 100, 95],
      ].map(([n, a, b]) => [id(n!), id(n! + 1000), a, b]),
    );
  });
});
