import { createHash } from "node:crypto";
import { createRequire } from "node:module";
import { join, resolve } from "node:path";
import supertest from "supertest";
import { afterAll, afterEach, beforeAll, beforeEach, expect, it } from "vitest";
import { ApiExceptionFilter } from "../apps/api/src/common";
import { PlatformController } from "../apps/api/src/platform";
import {
  base32Encode,
  resetTotpReplayState,
  totp,
} from "../apps/api/src/platform-totp";
import { RequestRateLimitService } from "../apps/api/src/rate-limit";
import { RegistrationService } from "../apps/api/src/registration";

// El controlador real de plataforma sobre el servidor HTTP real de Nest, con la
// base sustituida por un doble: prueba cabeceras, códigos de estado y orden de
// rutas sin PostgreSQL (la versión con base real es product-platform-totp-postgres).
const apiRequire = createRequire(
  join(resolve(import.meta.dirname, ".."), "apps/api/package.json"),
);
const { NestFactory } = apiRequire("@nestjs/core");
const { Module } = apiRequire("@nestjs/common");

const keys = [
  "PRODUCT_TENANCY",
  "PLATFORM_ADMIN_TOKEN_SHA256",
  "PLATFORM_TOTP_SECRET",
  "PLATFORM_REQUIRE_TOTP",
] as const;
const previous = Object.fromEntries(keys.map((k) => [k, process.env[k]]));
const token = "operador-http-solo-prueba-".padEnd(70, "0123456789abcdef");
const secret = Buffer.alloc(20, 3);
const auth = `Platform ${token}`;

class TestModule {}
Module({
  controllers: [PlatformController],
  providers: [
    {
      provide: RegistrationService,
      useValue: { db: { tenant: { findMany: async () => [] } } },
    },
    {
      provide: RequestRateLimitService,
      useValue: new RequestRateLimitService(),
    },
  ],
})(TestModule);

let app: any;
let http: ReturnType<typeof supertest>;
beforeAll(async () => {
  app = await NestFactory.create(TestModule, { logger: false });
  app.getHttpAdapter().getInstance().set("trust proxy", true);
  app.setGlobalPrefix("api");
  app.useGlobalFilters(new ApiExceptionFilter());
  await app.init();
  http = supertest(app.getHttpServer());
});
afterAll(async () => {
  await app?.close();
});
beforeEach(() => {
  resetTotpReplayState();
  process.env.PRODUCT_TENANCY = "required";
  process.env.PLATFORM_ADMIN_TOKEN_SHA256 = createHash("sha256")
    .update(token)
    .digest("hex");
  process.env.PLATFORM_TOTP_SECRET = base32Encode(secret);
  delete process.env.PLATFORM_REQUIRE_TOTP;
});
afterEach(() => {
  for (const [k, v] of Object.entries(previous))
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
});

let n = 0;
// Cada caso usa su propia IP: los fallos se acumulan por IP.
const from = () => `198.51.100.${++n}`;
const get = (path: string, headers: Record<string, string> = {}, ip = from()) =>
  http
    .get(path)
    .set("Authorization", auth)
    .set("X-Forwarded-For", ip)
    .set(headers);
const code = () => totp(secret, Date.now());

it("sin secreto TOTP el panel responde como antes (solo credencial)", async () => {
  delete process.env.PLATFORM_TOTP_SECRET;
  expect((await get("/api/platform/tenants")).status).toBe(200);
  expect(
    (await http.post("/api/platform/session").set("Authorization", auth))
      .status,
  ).toBe(404);
});

it("con secreto: sin código 401, con código 200 y el mismo código no vuelve a servir", async () => {
  const first = await get("/api/platform/tenants");
  expect(first.status).toBe(401);
  expect(first.body.message).toBe("No autorizado.");
  const c = code();
  expect(
    (await get("/api/platform/tenants", { "x-platform-totp": c })).status,
  ).toBe(200);
  const replay = await get("/api/platform/tenants", { "x-platform-totp": c });
  expect(replay.status).toBe(401);
  expect(replay.body.message).toBe(first.body.message);
  expect(JSON.stringify(replay.body)).not.toContain(c);
});

it("el canje abre una sesión que sirve en todas las rutas hasta que se pierde el secreto", async () => {
  const opened = await http
    .post("/api/platform/session")
    .set("Authorization", auth)
    .set("X-Forwarded-For", from())
    .set("x-platform-totp", code())
    .send({});
  expect(opened.status, JSON.stringify(opened.body)).toBe(201);
  const headers = { "x-platform-session": opened.body.session };
  for (const path of [
    "/api/platform/tenants",
    "/api/platform/tenants",
    "/api/platform/tenants",
  ])
    expect((await get(path, headers)).status).toBe(200);
  // Sin la credencial, la sesión sola no vale.
  expect(
    (
      await http
        .get("/api/platform/tenants")
        .set(headers)
        .set("X-Forwarded-For", from())
    ).status,
  ).toBe(401);
  // Quitar el secreto con REQUIRE apaga el panel: ni la sesión ni el código valen.
  process.env.PLATFORM_REQUIRE_TOTP = "true";
  delete process.env.PLATFORM_TOTP_SECRET;
  expect((await get("/api/platform/tenants", headers)).status).toBe(404);
});

it("seis fallos desde la misma IP bloquean con 429 incluso al presentar un código bueno", async () => {
  const ip = from();
  for (let i = 0; i < 5; i++)
    expect(
      (await get("/api/platform/tenants", { "x-platform-totp": "000000" }, ip))
        .status,
    ).toBe(401);
  expect(
    (await get("/api/platform/tenants", { "x-platform-totp": code() }, ip))
      .status,
  ).toBe(429);
});
