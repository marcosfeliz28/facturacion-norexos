import { execFile } from "node:child_process";
import { createServer } from "node:net";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { createRequire } from "node:module";
import { promisify } from "node:util";
import { createHash } from "node:crypto";
import {
  base32Encode,
  resetTotpReplayState,
  totp,
} from "../apps/api/src/platform-totp";
import EmbeddedPostgres from "embedded-postgres";
import supertest from "supertest";
import { expect, it } from "vitest";
import { createAppModule } from "../apps/api/src/app";
import { ApiExceptionFilter } from "../apps/api/src/common";

const root = resolve(import.meta.dirname, "..");
const prismaDir = join(root, "apps/api/prisma");
const apiRequire = createRequire(join(root, "apps/api/package.json"));
const prismaCli = apiRequire.resolve("prisma/build/index.js");
const { PrismaClient } = apiRequire("@prisma/client");
const run = promisify(execFile);
const platformToken = "operador-plataforma-solo-prueba-".padEnd(
  72,
  "0123456789abcdef",
);
const keys = [
  "DATABASE_URL",
  "PRODUCT_TENANCY",
  "PRODUCT_PUBLIC_REGISTRATION",
  "PLATFORM_ADMIN_TOKEN_SHA256",
  "PLATFORM_TOTP_SECRET",
  "PLATFORM_REQUIRE_TOTP",
  "APP_PUBLIC_URL",
  "TELEGRAM_BOT_TOKEN",
  "TELEGRAM_CHAT_ID",
];

async function port() {
  const server = createServer();
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("Sin puerto");
  await new Promise<void>((done) => server.close(() => done()));
  return address.port;
}

// Como root, embedded-postgres no puede leer su mkdtemp: NEXORA_TEST_PG_URL
// (superusuario de un PostgreSQL local) usa una base desechable en su lugar.
async function database() {
  const external = process.env.NEXORA_TEST_PG_URL;
  if (external) {
    const admin = new PrismaClient({ datasources: { db: { url: external } } });
    await admin.$executeRawUnsafe(
      'DROP DATABASE IF EXISTS "nexora_platform_totp_test" WITH (FORCE)',
    );
    await admin.$executeRawUnsafe(
      'CREATE DATABASE "nexora_platform_totp_test"',
    );
    await admin.$disconnect();
    const url = new URL(external);
    url.pathname = "/nexora_platform_totp_test";
    return { url: url.toString(), stop: async () => undefined };
  }
  const directory = await mkdtemp(join(tmpdir(), "nexora-platform-totp-"));
  const pgPort = await port();
  const db = new EmbeddedPostgres({
    databaseDir: directory,
    user: "platform_test",
    password: "only_local_test",
    port: pgPort,
    persistent: false,
    authMethod: "scram-sha-256",
    initdbFlags: ["--encoding=UTF8", "--locale=C"],
    postgresFlags: ["-c", "listen_addresses=127.0.0.1", "-c", "timezone=UTC"],
    onLog: () => undefined,
    onError: () => undefined,
  });
  await db.initialise();
  await db.start();
  await db.createDatabase("platform_totp_qa");
  return {
    url: `postgresql://platform_test:only_local_test@127.0.0.1:${pgPort}/platform_totp_qa`,
    stop: async () => {
      await db.stop().catch(() => undefined);
      await rm(directory, {
        recursive: true,
        force: true,
        maxRetries: 12,
        retryDelay: 250,
      });
    },
  };
}

it("segundo factor del operador con la API y la base reales: código, sesión, repetición y apagado seguro", async () => {
  const previous = Object.fromEntries(keys.map((k) => [k, process.env[k]]));
  const pg = await database();
  let app: any;
  try {
    process.env.DATABASE_URL = pg.url;
    await run(
      process.execPath,
      [
        prismaCli,
        "migrate",
        "deploy",
        "--schema",
        join(prismaDir, "schema.prisma"),
      ],
      { cwd: root, env: process.env, timeout: 120000 },
    );
    process.env.PRODUCT_TENANCY = "required";
    process.env.APP_PUBLIC_URL = "https://pos.example.invalid";
    delete process.env.PRODUCT_PUBLIC_REGISTRATION;
    delete process.env.TELEGRAM_BOT_TOKEN;
    delete process.env.TELEGRAM_CHAT_ID;
    delete process.env.PLATFORM_REQUIRE_TOTP;
    delete process.env.PLATFORM_TOTP_SECRET;
    process.env.PLATFORM_ADMIN_TOKEN_SHA256 = createHash("sha256")
      .update(platformToken)
      .digest("hex");
    resetTotpReplayState();
    const { NestFactory } = apiRequire("@nestjs/core");
    app = await NestFactory.create(
      createAppModule("test-secret-for-product-platform-totp-at-least-32ch"),
      { logger: false },
    );
    app.getHttpAdapter().getInstance().set("trust proxy", true);
    app.setGlobalPrefix("api");
    app.useGlobalFilters(new ApiExceptionFilter());
    await app.init();
    const http = supertest(app.getHttpServer());
    let n = 0;
    const withIp = (
      req: supertest.Test,
      headers: Record<string, string> = {},
    ) =>
      req
        .set("Authorization", `Platform ${platformToken}`)
        .set("X-Forwarded-For", `198.51.100.${++n}`)
        .set(headers);
    const secret = Buffer.alloc(20, 5);
    const code = () => totp(secret, Date.now());
    const pilot = (companyCode: string) => ({
      businessName: `Piloto ${companyCode}`,
      companyCode,
      businessType: "retail",
      plan: "basico",
      adminName: "Dueña Prueba",
      adminEmail: `${companyCode}@example.invalid`,
      operadora: "Ana Operadora",
      acuerdo: {
        version: "piloto-1",
        fecha: "2026-10-01",
        referencia: "Carpeta 12",
      },
      trialDays: 30,
    });

    // 1. Sin secreto TOTP nada cambia: basta la credencial.
    expect((await withIp(http.get("/api/platform/summary"))).status).toBe(200);
    expect((await withIp(http.post("/api/platform/session")).send({})).status).toBe(404);

    // 2. Con secreto, la credencial sola ya no alcanza y el error no dice qué falta.
    process.env.PLATFORM_TOTP_SECRET = base32Encode(secret);
    const refused = await withIp(http.get("/api/platform/summary"));
    expect(refused.status).toBe(401);
    expect(refused.body.message).toBe("No autorizado.");
    expect(
      (
        await withIp(http.get("/api/platform/summary"), {
          "x-platform-totp": "000000",
        })
      ).body.message,
    ).toBe("No autorizado.");

    // 3. Un código canjea una sesión; con ella el panel completo funciona sin gastar más códigos.
    const first = code();
    const opened = await withIp(http.post("/api/platform/session"), {
      "x-platform-totp": first,
    }).send({});
    expect(opened.status, JSON.stringify(opened.body)).toBe(201);
    const session = { "x-platform-session": opened.body.session };
    const created = await withIp(
      http.post("/api/platform/tenants"),
      session,
    ).send(pilot("totp-a"));
    expect(created.status, JSON.stringify(created.body)).toBe(201);
    const list = await withIp(http.get("/api/platform/tenants"), session);
    expect(list.status).toBe(200);
    expect(list.body.map((t: { slug: string }) => t.slug)).toContain("totp-a");
    expect(
      (await withIp(http.get("/api/platform/summary"), session)).status,
    ).toBe(200);

    // 4. El mismo código no se reutiliza ni para otra ruta ni para otra sesión.
    expect(
      (
        await withIp(http.get("/api/platform/summary"), {
          "x-platform-totp": first,
        })
      ).status,
    ).toBe(401);
    expect(
      (
        await withIp(http.post("/api/platform/session"), {
          "x-platform-totp": first,
        }).send({})
      ).status,
    ).toBe(401);

    // 5. Las rutas de plataforma de otros módulos (soporte) también exigen el segundo factor.
    expect(
      (await withIp(http.get("/api/platform/support-grants"))).status,
    ).toBe(401);
    expect(
      (await withIp(http.get("/api/platform/support-grants"), session)).status,
    ).toBe(200);

    // 6. Apagado seguro: exigir TOTP sin secreto válido deja el panel inexistente.
    process.env.PLATFORM_REQUIRE_TOTP = "true";
    delete process.env.PLATFORM_TOTP_SECRET;
    expect(
      (await withIp(http.get("/api/platform/summary"), session)).status,
    ).toBe(404);
    process.env.PLATFORM_TOTP_SECRET = "no-es-base32";
    expect(
      (await withIp(http.get("/api/platform/summary"), session)).status,
    ).toBe(404);
  } finally {
    await app?.close().catch(() => undefined);
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
    await pg.stop();
  }
}, 180000);
