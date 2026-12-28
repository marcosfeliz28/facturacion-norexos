import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { execFile } from "node:child_process";
import { randomUUID } from "node:crypto";
import { createServer } from "node:net";
import { mkdtemp, rm } from "node:fs/promises";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import EmbeddedPostgres from "embedded-postgres";
import { CashController } from "../apps/api/src/cash";

// PIN de apertura de un solo uso (Marcos, 26-dic) con PostgreSQL real.
const root = resolve(fileURLToPath(new URL("..", import.meta.url)));
const requireApi = createRequire(join(root, "apps/api/package.json"));
const { PrismaClient } = requireApi("@prisma/client");
const prismaCli = requireApi.resolve("prisma/build/index.js");
const DB_NAME = "nexora_pin_apertura";
const freePort = () =>
  new Promise<number>((done) => {
    const server = createServer().listen(0, "127.0.0.1", () => {
      const { port } = server.address() as { port: number };
      server.close(() => done(port));
    });
  });
const saved = {
  secret: process.env.JWT_SECRET,
  holder: process.env.OPENING_PIN_USER_ID,
};
let database: any, dataDir: string, db: any, cash: CashController;
let holder: any, admin: any;

async function person(permissions: string[]) {
  const role = await db.role.create({
    data: { name: "QA " + randomUUID(), permissions },
  });
  const user = await db.user.create({
    data: {
      name: "QA",
      email: `qa-${randomUUID()}@example.invalid`,
      passwordHash: "x",
      pinHash: "x",
      roleId: role.id,
      branchId: "main",
    },
  });
  return { id: user.id, name: "QA", permissions, branchId: "main" } as any;
}
// Una cajera cuyo último cierre dejó 1000 en la gaveta.
async function cashier(permissions = ["cash:write"]) {
  const actor = await person(permissions);
  await db.cashSession.create({
    data: {
      userId: actor.id,
      branchId: "main",
      openingAmount: 1000,
      countedCash: 1000,
      openedAt: new Date(Date.now() - 60_000),
      closedAt: new Date(),
    },
  });
  return actor;
}
const open = (actor: any, openingPin?: string, openingAmount = 400) =>
  cash.open(
    { openingAmount, openingNote: "Falta efectivo", openingPin },
    actor,
  );
const failure = async (work: Promise<unknown>) => {
  const error: any = await work.then(
    () => null,
    (e) => e,
  );
  return error ? String(error.response?.message ?? error.message) : null;
};
const pin = async () => (await cash.openingPin(holder)).pin!;
const wrong = async () => ((await pin()) === "000000" ? "000001" : "000000");
const openCount = (actor: any) =>
  db.cashSession.count({ where: { userId: actor.id, closedAt: null } });

beforeAll(async () => {
  process.env.JWT_SECRET = "qa-secreto-solo-para-esta-prueba-000000";
  dataDir = await mkdtemp(join(tmpdir(), "nexora-pin-apertura-"));
  const port = await freePort();
  database = new EmbeddedPostgres({
    databaseDir: join(dataDir, "db"),
    port,
    user: "qa",
    password: "pin_apertura_prueba",
    persistent: true,
    initdbFlags: ["--encoding=UTF8", "--locale=C"],
    onLog: () => undefined,
  });
  await database.initialise();
  await database.start();
  await database.createDatabase(DB_NAME);
  const url = `postgresql://qa:pin_apertura_prueba@127.0.0.1:${port}/${DB_NAME}?connection_limit=10`;
  await promisify(execFile)(
    process.execPath,
    [prismaCli, "migrate", "deploy"],
    {
      cwd: join(root, "apps/api"),
      env: { ...process.env, DATABASE_URL: url, PRISMA_HIDE_UPDATE_MESSAGE: "1" },
    },
  );
  db = new PrismaClient({ datasources: { db: { url } } });
  cash = new CashController(db);
  holder = await person(["*"]);
  admin = await person(["*"]);
  process.env.OPENING_PIN_USER_ID = holder.id;
}, 180_000);

afterAll(async () => {
  for (const [key, value] of [
    ["JWT_SECRET", saved.secret],
    ["OPENING_PIN_USER_ID", saved.holder],
  ] as const)
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  await db?.$disconnect();
  await database?.stop();
  if (dataDir) await rm(dataDir, { recursive: true, force: true });
});

describe("PIN de apertura de un solo uso", () => {
  it("solo lo recibe la cuenta designada, no otro administrador", async () => {
    expect(await pin()).toMatch(/^\d{6}$/);
    expect(await cash.openingPin(admin)).toEqual({ pin: null });
  });

  it("sin PIN o con uno malo no abre; con el bueno abre una vez y cambia", async () => {
    const [ana, bea] = [await cashier(), await cashier()];
    expect(await cash.openingSuggestion(ana)).toMatchObject({
      pinRequired: true,
    });
    expect(await failure(open(ana))).toMatch(/PIN de apertura/);
    expect(await failure(open(ana, await wrong()))).toMatch(/incorrecto/);
    expect(await openCount(ana)).toBe(0);
    const used = await pin();
    const session = await open(ana, used);
    expect(await pin()).not.toBe(used);
    expect(await failure(open(bea, used))).toMatch(/incorrecto/);
    // Repetir la misma petición (respuesta perdida) devuelve la misma caja.
    const next = await pin();
    expect((await open(ana, used)).id).toBe(session.id);
    expect(await pin()).toBe(next);
    // El PIN no queda en la bitácora ni en la alerta.
    const traces = JSON.stringify([
      await db.auditLog.findMany({ where: { entityId: session.id } }),
      await db.alert.findMany({ where: { entityId: session.id } }),
    ]);
    expect(traces).toContain(holder.id);
    expect(traces).not.toContain(`"${used}"`);
  });

  it("igual o mayor al último cierre abre sin PIN y sin gastarlo", async () => {
    const before = await pin();
    await open(await cashier(), undefined, 1000);
    expect(await pin()).toBe(before);
  });

  it("ningún administrador se salta el PIN", async () => {
    expect(await failure(open(await cashier(["*"])))).toMatch(
      /PIN de apertura/,
    );
  });

  it("dos aperturas a la vez con el mismo PIN: abre una sola", async () => {
    const people = [await cashier(), await cashier()];
    const shared = await pin();
    const results = await Promise.all(
      people.map((actor) => failure(open(actor, shared))),
    );
    expect(results.filter((r) => r === null)).toHaveLength(1);
  });

  it("si la caja se cierra mientras se pide abrir, no se salta el control", async () => {
    const ivy = await cashier();
    const current = await open(ivy, undefined, 1000);
    // La primera consulta aún la ve abierta; al llegar al candado ya cerró.
    const racing = new CashController(
      new Proxy(db, {
        get: (target, key) =>
          key !== "$transaction"
            ? target[key]
            : async (work: any, options: any) => {
                await db.cashSession.update({
                  where: { id: current.id },
                  data: { closedAt: new Date(), countedCash: 1000 },
                });
                return db.$transaction(work, options);
              },
      }),
    );
    expect(
      await failure(
        racing.open({ openingAmount: 400, registerId: "t" }, ivy),
      ),
    ).toMatch(/se acaba de cerrar/);
    expect(await openCount(ivy)).toBe(0);
  });

  it("cinco fallos bloquean aunque después llegue el PIN bueno", async () => {
    const eva = await cashier();
    for (let i = 0; i < 5; i++) await failure(open(eva, await wrong()));
    expect(await failure(open(eva, await pin()))).toMatch(/bloqueado/);
    expect(await openCount(eva)).toBe(0);
  });

  it("apagado (sin cuenta designada) pide solo la nota, como antes", async () => {
    delete process.env.OPENING_PIN_USER_ID;
    try {
      const luz = await cashier();
      expect(await cash.openingSuggestion(luz)).not.toHaveProperty(
        "pinRequired",
      );
      await open(luz);
      expect(await openCount(luz)).toBe(1);
      expect(await cash.openingPin(holder)).toEqual({ pin: null });
    } finally {
      process.env.OPENING_PIN_USER_ID = holder.id;
    }
  });
});
