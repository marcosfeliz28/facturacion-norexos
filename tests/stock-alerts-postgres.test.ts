import { execFile } from "node:child_process";
import { createServer } from "node:net";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { createRequire } from "node:module";
import { promisify } from "node:util";
import { fileURLToPath } from "node:url";
import EmbeddedPostgres from "embedded-postgres";
import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import {
  StockAlertsService,
  StockAlertsWorker,
} from "../apps/api/src/stock-alerts";
import { noteStockEntry } from "../apps/api/src/stock-alerts-signal";
import { MailerError, type Mailer } from "../apps/api/src/mailer";

// Avisos de reposición contra PostgreSQL real (NEXORA_TEST_PG_URL local o uno
// embebido): migración aditiva repetible, RLS por tenant con un rol que no es
// el dueño, solicitud/confirmación/baja, disparo sin duplicados y envío.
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

const DATABASE = "nexora_stock_alerts";
const TENANT_A = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const TENANT_B = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
let adminUrl = "";
let stopServer: () => Promise<void> = async () => undefined;
let prisma: any;
let sql: any;
const urlFor = (db: string) => {
  const u = new URL(adminUrl);
  u.pathname = "/" + db;
  return u.toString();
};

beforeAll(async () => {
  const external = process.env.NEXORA_TEST_PG_URL;
  // Esta prueba crea y borra una base: solo contra un servidor local o el embebido.
  if (
    external &&
    !["127.0.0.1", "localhost", "[::1]"].includes(new URL(external).hostname)
  )
    throw new Error("NEXORA_TEST_PG_URL debe ser local para esta prueba.");
  if (external) adminUrl = external;
  else {
    const dataDir = await mkdtemp(join(tmpdir(), "nexora-stockalert-db-"));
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
  prisma = new PrismaClient({ datasources: { db: { url: urlFor(DATABASE) } } });
  sql = new Client({ connectionString: urlFor(DATABASE) });
  await sql.connect();
}, 240_000);

afterAll(async () => {
  await sql?.end().catch(() => undefined);
  await prisma?.$disconnect().catch(() => undefined);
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

describe("migración 202611300002_stock_alerts", () => {
  it("es aditiva y repetible: correrla otra vez no falla ni borra nada", async () => {
    const file = join(
      root,
      "apps/api/prisma/migrations/202611300002_stock_alerts/migration.sql",
    );
    const text = await readFile(file, "utf8");
    expect(text).not.toMatch(
      /\bDROP\s+(TABLE|COLUMN)\b|\bRENAME\b|\bTRUNCATE\b/i,
    );
    await sql.query(
      `INSERT INTO "StockAlertRequest" (id, "tenantId", email, "productId", "variantId", "consentAt", "confirmToken", "unsubscribeToken")
       VALUES (gen_random_uuid(), $1, 'repetible@correo.com', gen_random_uuid(), gen_random_uuid(), now(), 'ct-repetible', 'ut-repetible')`,
      [TENANT_A],
    );
    await sql.query(text);
    await sql.query(text);
    const { rows } = await sql.query(
      `SELECT count(*)::int AS n FROM "StockAlertRequest" WHERE email = 'repetible@correo.com'`,
    );
    expect(rows[0].n).toBe(1);
    await sql.query(
      `DELETE FROM "StockAlertRequest" WHERE email = 'repetible@correo.com'`,
    );
  });

  it("RLS: un rol que no es el dueño solo ve y escribe su tenant", async () => {
    const insert = (tenant: string, email: string) =>
      sql.query(
        `INSERT INTO "StockAlertRequest" (id, "tenantId", email, "productId", "variantId", "consentAt", "confirmToken", "unsubscribeToken")
         VALUES (gen_random_uuid(), $1, $2, gen_random_uuid(), gen_random_uuid(), now(), $3, $4)`,
        [tenant, email, "c-" + email, "u-" + email],
      );
    await insert(TENANT_A, "rls-a@correo.com");
    await insert(TENANT_B, "rls-b@correo.com");
    const role = await sql.query(
      `SELECT rolsuper FROM pg_roles WHERE rolname = 'nexora_tenant_runtime'`,
    );
    expect(role.rows).toHaveLength(1);
    expect(role.rows[0].rolsuper).toBe(false);
    const c = new Client({ connectionString: urlFor(DATABASE) });
    await c.connect();
    try {
      await c.query("BEGIN");
      await c.query("SET LOCAL ROLE nexora_tenant_runtime");
      // Sin tenant fijado: no ve nada.
      expect(
        (await c.query(`SELECT * FROM "StockAlertRequest"`)).rowCount,
      ).toBe(0);
      await c.query(`SELECT set_config('app.tenant_id', $1, true)`, [TENANT_A]);
      const seen = await c.query(
        `SELECT email FROM "StockAlertRequest" ORDER BY email`,
      );
      expect(seen.rows.map((r: any) => r.email)).toEqual(["rls-a@correo.com"]);
      // No puede escribir en otro tenant.
      await c.query("SAVEPOINT s");
      await expect(
        c.query(
          `INSERT INTO "StockAlertRequest" (id, "tenantId", email, "productId", "variantId", "consentAt", "confirmToken", "unsubscribeToken")
           VALUES (gen_random_uuid(), $1, 'x@correo.com', gen_random_uuid(), gen_random_uuid(), now(), 'cx', 'ux')`,
          [TENANT_B],
        ),
      ).rejects.toThrow(/row-level security/i);
      await c.query("ROLLBACK TO SAVEPOINT s");
      // Ni actualizar ni borrar filas ajenas.
      const upd = await c.query(
        `UPDATE "StockAlertRequest" SET status = 'baja' WHERE email = 'rls-b@correo.com'`,
      );
      expect(upd.rowCount).toBe(0);
      // La tabla de avisos también está protegida.
      expect((await c.query(`SELECT * FROM "StockAlertNotice"`)).rowCount).toBe(
        0,
      );
      await c.query("ROLLBACK");
    } finally {
      await c.end();
    }
    await sql.query(`DELETE FROM "StockAlertRequest" WHERE email LIKE 'rls-%'`);
  });
});

// ---- Servicio ----------------------------------------------------------
const ENV_KEYS = [
  "STOCK_ALERTS_ENABLED",
  "STOCK_ALERT_TENANT_ID",
  "STOCK_ALERT_API_URL",
  "STOCK_ALERT_STORE_URL",
  "PUBLIC_CATALOG_BRANCH",
];
const saved: Record<string, string | undefined> = {};
const setEnv = (tenant = TENANT_A) => {
  process.env.STOCK_ALERTS_ENABLED = "true";
  process.env.STOCK_ALERT_TENANT_ID = tenant;
  process.env.STOCK_ALERT_API_URL = "https://api.ejemplo.com";
  process.env.STOCK_ALERT_STORE_URL = "https://tienda.ejemplo.com";
  delete process.env.PUBLIC_CATALOG_BRANCH;
};
beforeAll(() => {
  for (const k of ENV_KEYS) saved[k] = process.env[k];
});
afterAll(() => {
  for (const k of ENV_KEYS)
    if (saved[k] === undefined) delete process.env[k];
    else process.env[k] = saved[k];
});

let seq = 0;
async function seed(stock: number, name = "Labial mate " + ++seq) {
  const category = await prisma.category.upsert({
    where: { name: "Maquillaje" },
    update: {},
    create: { name: "Maquillaje" },
  });
  const product = await prisma.product.create({
    data: {
      name,
      sku: "SKU-INT-" + seq + "-" + Math.random().toString(36).slice(2, 8),
      categoryId: category.id,
      description: "Mate",
    },
  });
  const variant = await prisma.variant.create({
    data: {
      productId: product.id,
      sku: "V-" + seq + "-" + Math.random().toString(36).slice(2, 8),
      barcode: "B-" + seq + "-" + Math.random().toString(36).slice(2, 8),
      attributes: { tono: "Rosa" },
      costAvg: "100",
      price: "300",
      stock: String(stock),
    },
  });
  return { product, variant };
}
const setStock = (variantId: string, stock: number) =>
  prisma.variant.update({
    where: { id: variantId },
    data: { stock: String(stock) },
  });
const reqs = (email?: string) =>
  prisma.stockAlertRequest.findMany({
    where: email ? { email } : {},
    orderBy: { createdAt: "asc" },
  });
const notices = (kind?: string) =>
  prisma.stockAlertNotice.findMany({
    where: kind ? { kind } : {},
    orderBy: { createdAt: "asc" },
  });
const tokenFrom = (body: string, kind: "confirm" | "unsubscribe") =>
  body.match(new RegExp(`/${kind}/([A-Za-z0-9_-]{43})`))?.[1] as string;

describe("StockAlertsService", () => {
  let svc: StockAlertsService;
  beforeEach(async () => {
    setEnv();
    await sql.query(`DELETE FROM "StockAlertNotice"`);
    await sql.query(`DELETE FROM "StockAlertRequest"`);
    svc = new StockAlertsService(prisma);
  });

  it("solicitud: guarda pendiente con consentimiento, tenant del servidor y un correo de confirmación en cola", async () => {
    const { product, variant } = await seed(0);
    await svc.request({ email: "ana@correo.com", variantId: variant.id });
    const [r] = await reqs();
    expect(r).toMatchObject({
      email: "ana@correo.com",
      status: "pendiente",
      tenantId: TENANT_A,
      productId: product.id,
      variantId: variant.id,
      cycle: 1,
    });
    expect(r.consentAt).toBeInstanceOf(Date);
    const [n] = await notices();
    expect(n).toMatchObject({
      kind: "confirm",
      status: "queued",
      toEmail: "ana@correo.com",
    });
    expect(tokenFrom(n.body, "confirm")).toBe(r.confirmToken);
    expect(tokenFrom(n.body, "unsubscribe")).toBe(r.unsubscribeToken);
    expect(n.body).toContain(
      "https://api.ejemplo.com/api/public/stock-alerts/confirm/",
    );
    expect(n.body).toContain("Labial mate");
    expect(n.subject).not.toMatch(/[\r\n]/);
  });

  it("todo acceso a las tablas corre con el rol de RLS y el tenant del servidor", async () => {
    const seen = await (svc as any).withTenant(
      async (tx: any, tenantId: string) => ({
        tenantId,
        user: (await tx.$queryRaw`SELECT current_user AS u`)[0].u,
        setting: (
          await tx.$queryRaw`SELECT current_setting('app.tenant_id', true) AS t`
        )[0].t,
      }),
    );
    expect(seen).toEqual({
      tenantId: TENANT_A,
      user: "nexora_tenant_runtime",
      setting: TENANT_A,
    });
  });

  it("respuesta idéntica exista o no: repetir la solicitud no duplica filas ni correos", async () => {
    const { variant } = await seed(0);
    for (let i = 0; i < 3; i++)
      await svc.request({ email: "ana@correo.com", variantId: variant.id });
    expect(await reqs()).toHaveLength(1);
    expect(await notices()).toHaveLength(1);
  });

  it("variante inexistente, en stock o de producto no publicado: no se guarda nada y no falla", async () => {
    const inStock = await seed(5);
    await svc.request({ email: "a@correo.com", variantId: inStock.variant.id });
    await svc.request({
      email: "a@correo.com",
      variantId: "00000000-0000-4000-8000-000000000000",
    });
    const unpublished = await seed(0);
    await prisma.product.update({
      where: { id: unpublished.product.id },
      data: { active: false },
    });
    await svc.request({
      email: "a@correo.com",
      variantId: unpublished.variant.id,
    });
    const kit = await seed(0);
    await prisma.product.update({
      where: { id: kit.product.id },
      data: { isKit: true },
    });
    await svc.request({ email: "a@correo.com", variantId: kit.variant.id });
    expect(await reqs()).toHaveLength(0);
    expect(await notices()).toHaveLength(0);
  });

  it("apagado: no hace nada", async () => {
    process.env.STOCK_ALERTS_ENABLED = "false";
    const { variant } = await seed(0);
    await svc.request({ email: "ana@correo.com", variantId: variant.id });
    expect(await reqs()).toHaveLength(0);
  });

  it("doble confirmación: sin confirmar no hay aviso; con el enlace pasa a confirmado (idempotente)", async () => {
    const { variant } = await seed(0);
    await svc.request({ email: "ana@correo.com", variantId: variant.id });
    await setStock(variant.id, 5);
    expect(await svc.onRestock([variant.id])).toBe(0); // pendiente: nada
    await setStock(variant.id, 0);
    const [r] = await reqs();
    expect(await svc.confirm("x".repeat(43))).toBe("invalid");
    expect(await svc.confirm("basura")).toBe("invalid");
    expect(await svc.confirm(r.confirmToken)).toBe("ok");
    expect(await svc.confirm(r.confirmToken)).toBe("ok");
    expect((await reqs())[0]).toMatchObject({ status: "confirmado" });
    expect((await reqs())[0].confirmedAt).toBeInstanceOf(Date);
  });

  it("confirmar con el producto ya repuesto lo avisa de inmediato", async () => {
    const { variant } = await seed(0);
    await svc.request({ email: "ana@correo.com", variantId: variant.id });
    await setStock(variant.id, 5);
    const [r] = await reqs();
    await svc.confirm(r.confirmToken);
    expect(await notices("restock")).toHaveLength(1);
  });

  it("un enlace de confirmación vencido (más de 7 días) no sirve", async () => {
    const { variant } = await seed(0);
    await svc.request({ email: "ana@correo.com", variantId: variant.id });
    await sql.query(
      `UPDATE "StockAlertRequest" SET "confirmSentAt" = now() - interval '8 days'`,
    );
    const [r] = await reqs();
    expect(await svc.confirm(r.confirmToken)).toBe("invalid");
  });

  it("reposición: cuando la existencia pasa de 0 a más de 0 avisa a TODOS los confirmados, una sola vez", async () => {
    const { variant } = await seed(0);
    for (const email of ["a@correo.com", "b@correo.com", "c@correo.com"]) {
      await svc.request({ email, variantId: variant.id });
    }
    for (const r of await reqs()) await svc.confirm(r.confirmToken);
    await svc.request({ email: "d@correo.com", variantId: variant.id }); // sin confirmar
    expect(await svc.onRestock([variant.id])).toBe(0); // sigue en 0
    await setStock(variant.id, 4);
    expect(await svc.onRestock([variant.id])).toBe(3);
    expect(await svc.onRestock([variant.id])).toBe(0);
    const restock = await notices("restock");
    expect(restock.map((n: any) => n.toEmail).sort()).toEqual([
      "a@correo.com",
      "b@correo.com",
      "c@correo.com",
    ]);
    expect((await reqs("a@correo.com"))[0].status).toBe("enviado");
    expect((await reqs("d@correo.com"))[0].status).toBe("pendiente");
    for (const n of restock) {
      expect(n.body).toContain("https://tienda.ejemplo.com/p/");
      expect(n.body).toMatch(/\/unsubscribe\/[A-Za-z0-9_-]{43}/);
      expect(n.body.replace(/https?:\/\/\S+/g, "")).not.toMatch(
        /quedan|\bRD\$|sku/i,
      );
    }
  });

  it("concurrencia: varios disparos a la vez no duplican avisos", async () => {
    const { variant } = await seed(0);
    for (const email of ["a@correo.com", "b@correo.com"])
      await svc.request({ email, variantId: variant.id });
    for (const r of await reqs()) await svc.confirm(r.confirmToken);
    await setStock(variant.id, 3);
    const total = (
      await Promise.all([1, 2, 3, 4, 5].map(() => svc.onRestock([variant.id])))
    ).reduce((a, b) => a + b, 0);
    expect(total).toBe(2);
    expect(await notices("restock")).toHaveLength(2);
  });

  it("barrido sin ids: encuentra las variantes con confirmados y existencia", async () => {
    const one = await seed(0);
    const two = await seed(0);
    for (const v of [one.variant, two.variant])
      await svc.request({ email: "a@correo.com", variantId: v.id });
    for (const r of await reqs()) await svc.confirm(r.confirmToken);
    await setStock(two.variant.id, 2);
    expect(await svc.onRestock()).toBe(1);
    expect((await notices("restock"))[0].subject).toContain(two.product.name);
  });

  it("lotes vencidos no cuentan como existencia (igual que la tienda)", async () => {
    const { product, variant } = await seed(0);
    await svc.request({ email: "a@correo.com", variantId: variant.id });
    for (const r of await reqs()) await svc.confirm(r.confirmToken);
    // La categoría exige vencimiento: 5 en stock, pero todo en un lote vencido.
    await prisma.category.update({
      where: { id: product.categoryId },
      data: { requiresExpiry: true },
    });
    try {
      await setStock(variant.id, 5);
      await prisma.lot.create({
        data: {
          variantId: variant.id,
          lotNumber: "L1",
          lotNumberNormalized: "l1",
          qty: "5",
          cost: "100",
          expiryDate: new Date("2020-01-01"),
        },
      });
      expect(await svc.onRestock([variant.id])).toBe(0);
      expect((await reqs())[0].status).toBe("confirmado");
      await prisma.lot.updateMany({
        where: { variantId: variant.id },
        data: { expiryDate: new Date("2099-01-01") },
      });
      expect(await svc.onRestock([variant.id])).toBe(1);
    } finally {
      await prisma.category.update({
        where: { id: product.categoryId },
        data: { requiresExpiry: false },
      });
    }
  });

  it("baja de un clic: deja de recibir y cancela lo encolado; idempotente", async () => {
    const { variant } = await seed(0);
    await svc.request({ email: "a@correo.com", variantId: variant.id });
    const [r] = await reqs();
    expect(await svc.unsubscribe("nope")).toBe("invalid");
    expect(await svc.unsubscribe(r.unsubscribeToken)).toBe("ok");
    expect(await svc.unsubscribe(r.unsubscribeToken)).toBe("ok");
    expect((await reqs())[0].status).toBe("baja");
    expect((await notices())[0].status).toBe("cancelled");
    await svc.confirm(r.confirmToken); // un enlace viejo no revive la baja
    expect((await reqs())[0].status).toBe("baja");
    await setStock(variant.id, 5);
    expect(await svc.onRestock([variant.id])).toBe(0);
  });

  it("volver a pedir tras la baja pide confirmar de nuevo (tokens nuevos, ciclo nuevo)", async () => {
    const { variant } = await seed(0);
    await svc.request({ email: "a@correo.com", variantId: variant.id });
    const [before] = await reqs();
    await svc.unsubscribe(before.unsubscribeToken);
    await svc.request({ email: "a@correo.com", variantId: variant.id });
    const [after] = await reqs();
    expect(after.status).toBe("pendiente");
    expect(after.cycle).toBe(2);
    expect(after.confirmToken).not.toBe(before.confirmToken);
    expect(await notices("confirm")).toHaveLength(2);
  });

  it("tras un aviso, si se agota otra vez y lo vuelve a pedir, recibe un segundo aviso", async () => {
    const { variant } = await seed(0);
    await svc.request({ email: "a@correo.com", variantId: variant.id });
    await svc.confirm((await reqs())[0].confirmToken);
    await setStock(variant.id, 2);
    await svc.onRestock([variant.id]);
    await setStock(variant.id, 0);
    await svc.request({ email: "a@correo.com", variantId: variant.id });
    expect((await reqs())[0]).toMatchObject({ status: "confirmado", cycle: 2 });
    await setStock(variant.id, 6);
    expect(await svc.onRestock([variant.id])).toBe(1);
    expect(await notices("restock")).toHaveLength(2);
  });

  it("aislamiento por tenant: otro tenant no ve ni confirma ni avisa lo ajeno", async () => {
    const { variant } = await seed(0);
    await svc.request({ email: "a@correo.com", variantId: variant.id });
    const [r] = await reqs();
    setEnv(TENANT_B);
    const other = new StockAlertsService(prisma);
    expect(await other.confirm(r.confirmToken)).toBe("invalid");
    expect(await other.unsubscribe(r.unsubscribeToken)).toBe("invalid");
    setEnv(TENANT_A);
    expect(await svc.confirm(r.confirmToken)).toBe("ok");
    await setStock(variant.id, 5);
    setEnv(TENANT_B);
    expect(await other.onRestock([variant.id])).toBe(0);
    setEnv(TENANT_A);
    expect(await svc.onRestock([variant.id])).toBe(1);
  });

  it("nunca registra un correo completo en logs", async () => {
    const logs: string[] = [];
    const spies = (["log", "info", "warn", "error"] as const).map((m) =>
      vi.spyOn(console, m).mockImplementation((...a: unknown[]) => {
        logs.push(a.map(String).join(" "));
      }),
    );
    try {
      const { variant } = await seed(0);
      await svc.request({
        email: "secreto.ana@correo.com",
        variantId: variant.id,
      });
      await svc.confirm((await reqs())[0].confirmToken);
      await setStock(variant.id, 3);
      await svc.onRestock([variant.id]);
      const bad: Mailer = {
        name: "resend",
        delivers: true,
        send: async () => {
          throw new MailerError("falló secreto.ana@correo.com", 500, true);
        },
      };
      await new StockAlertsService(prisma, bad).deliverQueued();
    } finally {
      spies.forEach((s) => s.mockRestore());
    }
    expect(logs.join("\n")).not.toContain("secreto.ana");
  });

  it("trabajador: una entrada anotada encola el aviso y el barrido recoge lo que no se anotó", async () => {
    const anotada = await seed(0);
    const sinNota = await seed(0);
    for (const v of [anotada.variant, sinNota.variant])
      await svc.request({ email: "a@correo.com", variantId: v.id });
    for (const r of await reqs()) await svc.confirm(r.confirmToken);
    const worker = new StockAlertsWorker(svc);
    await worker.tick();
    expect(await notices("restock")).toHaveLength(0); // sigue agotado
    // Entrada de mercancía de la primera: el POS anota (tras confirmar la transacción).
    await setStock(anotada.variant.id, 4);
    noteStockEntry(anotada.variant.id, 0, 4);
    await worker.tick();
    expect(await notices("restock")).toHaveLength(1);
    // La segunda entró sin que el proceso lo supiera (p. ej. reinicio): el barrido la encuentra.
    await setStock(sinNota.variant.id, 2);
    await worker.tick();
    expect(await notices("restock")).toHaveLength(2);
    await worker.tick();
    expect(await notices("restock")).toHaveLength(2); // sin duplicar
  });

  describe("envío", () => {
    const setup = async () => {
      const { variant } = await seed(0);
      await svc.request({ email: "ana@correo.com", variantId: variant.id });
      await svc.confirm((await reqs())[0].confirmToken);
      await setStock(variant.id, 3);
      await svc.onRestock([variant.id]);
      return variant;
    };
    const fake = (impl: Mailer["send"]): Mailer & { sent: any[] } => {
      const sent: any[] = [];
      return {
        name: "resend",
        delivers: true,
        sent,
        send: async (m) => {
          sent.push(m);
          return impl(m);
        },
      };
    };

    it("outbox (por defecto): guarda y NO envía; todo queda en cola", async () => {
      await setup();
      const outbox = new StockAlertsService(prisma); // createMailer() → outbox
      const r = await outbox.deliverQueued();
      expect(r).toEqual({ sent: 0, failed: 0 });
      expect((await notices()).every((n: any) => n.status === "queued")).toBe(
        true,
      );
    });

    it("proveedor real: envía una vez, marca enviado, borra el cuerpo y manda cabeceras de baja", async () => {
      await setup();
      const mailer = fake(async () => ({ id: "re_1" }));
      const s = new StockAlertsService(prisma, mailer);
      expect(await s.deliverQueued()).toEqual({ sent: 2, failed: 0 });
      expect(await s.deliverQueued()).toEqual({ sent: 0, failed: 0 });
      expect(mailer.sent).toHaveLength(2);
      for (const m of mailer.sent) {
        expect(m.to).toBe("ana@correo.com");
        expect(m.headers["List-Unsubscribe"]).toMatch(
          /^<https:\/\/api\.ejemplo\.com\/api\/public\/stock-alerts\/unsubscribe\/[\w-]{43}>$/,
        );
        expect(m.headers["List-Unsubscribe-Post"]).toBe(
          "List-Unsubscribe=One-Click",
        );
        expect(m.text).toMatch(/unsubscribe\//);
      }
      const all = await notices();
      expect(
        all.every((n: any) => n.status === "sent" && n.body === "" && n.sentAt),
      ).toBe(true);
    });

    it("falla reintentable: queda en cola con espera; falla definitiva: failed", async () => {
      await setup();
      const retry = new StockAlertsService(
        prisma,
        fake(async () => {
          throw new MailerError("x", 503, true);
        }),
      );
      expect(await retry.deliverQueued()).toEqual({ sent: 0, failed: 2 });
      let all = await notices();
      expect(
        all.every((n: any) => n.status === "queued" && n.attempts === 1),
      ).toBe(true);
      expect(all.every((n: any) => n.nextAttemptAt > new Date())).toBe(true);
      expect(await retry.deliverQueued()).toEqual({ sent: 0, failed: 0 }); // en espera
      await sql.query(
        `UPDATE "StockAlertNotice" SET "nextAttemptAt" = now() - interval '1 minute'`,
      );
      const hard = new StockAlertsService(
        prisma,
        fake(async () => {
          throw new MailerError("x", 422, false);
        }),
      );
      await hard.deliverQueued();
      all = await notices();
      expect(all.every((n: any) => n.status === "failed")).toBe(true);
      expect(all.every((n: any) => !/@/.test(n.lastError ?? ""))).toBe(true);
    });

    it("avisos viejos vencen sin enviarse (confirmación 2 días, reposición 7)", async () => {
      await setup();
      await sql.query(
        `UPDATE "StockAlertNotice" SET "createdAt" = now() - interval '8 days'`,
      );
      const mailer = fake(async () => ({}));
      const s = new StockAlertsService(prisma, mailer);
      expect(await s.deliverQueued()).toEqual({ sent: 0, failed: 0 });
      expect(mailer.sent).toHaveLength(0);
      expect((await notices()).every((n: any) => n.status === "expired")).toBe(
        true,
      );
    });

    it("un aviso de reposición de alguien que se dio de baja no sale", async () => {
      await setup();
      const [r] = await reqs();
      await sql.query(
        `UPDATE "StockAlertRequest" SET status = 'baja' WHERE id = $1`,
        [r.id],
      );
      const mailer = fake(async () => ({}));
      const s = new StockAlertsService(prisma, mailer);
      await s.deliverQueued();
      expect(mailer.sent.map((m: any) => m.subject).join("|")).not.toMatch(
        /Ya llegó/,
      );
    });
  });
});
