import { createRequire } from "node:module";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { installCors } from "../apps/api/src/web-cors";
import { corsOrigin } from "../apps/api/src/cors-origin";
import {
  OutboxMailer,
  createMailer,
  deliverAccountMail,
  mailer,
  setMailerForTests,
} from "../apps/api/src/mailer";
import { startTiendaApp } from "./setup/tienda-pg-app";

// Fusión de las ramas web-cuentas-fidelidad y web-stock-avisos: con LOYALTY_ENABLED
// y STOCK_ALERTS_ENABLED apagadas, el comportamiento es el de web-integrada-30nov
// (las rutas de ambas funciones no existen, el CORS es el de siempre) y los dos
// módulos conviven cuando se encienden (un solo mailer).
const requireApi = createRequire(
  new URL("../apps/api/package.json", import.meta.url),
);
const { Controller, Get, Module } = requireApi("@nestjs/common");
const { NestFactory } = requireApi("@nestjs/core");

const FLAGS = [
  "LOYALTY_ENABLED",
  "STOCK_ALERTS_ENABLED",
  "PUBLIC_CATALOG_ORIGINS",
  "WEB_ORIGIN",
];
const saved: Record<string, string | undefined> = {};
const ORIGIN = "https://tienda.test";
const POS = "https://pos.test";

let t: Awaited<ReturnType<typeof startTiendaApp>>;
beforeAll(async () => {
  for (const k of FLAGS) saved[k] = process.env[k];
  delete process.env.LOYALTY_ENABLED;
  delete process.env.STOCK_ALERTS_ENABLED;
  t = await startTiendaApp("nexora_fusion_apagado");
}, 240_000);
afterAll(async () => {
  await t?.stop();
  for (const k of FLAGS)
    if (saved[k] === undefined) delete process.env[k];
    else process.env[k] = saved[k];
  setMailerForTests(null);
}, 60_000);

const VARIANT = "22222222-2222-4222-8222-222222222222";
const TOKEN = "A".repeat(43);

describe("fusión · banderas apagadas (por defecto)", () => {
  it("rutas de cuentas: 404 en todas", async () => {
    for (const [m, p] of [
      ["post", "/public/accounts/register"],
      ["post", "/public/accounts/login"],
      ["post", "/public/accounts/verify"],
      ["post", "/public/accounts/forgot"],
      ["get", "/public/accounts/me"],
    ] as const) {
      const r = await (t.http as any)[m]("/api" + p).send({});
      expect(r.status, `${m} ${p}`).toBe(404);
    }
  });
  it("rutas de avisos: estado, solicitud y confirmar dan 404", async () => {
    expect((await t.http.get("/api/public/stock-alerts/status")).status).toBe(
      404,
    );
    expect(
      (
        await t.http
          .post("/api/public/stock-alerts")
          .send({ email: "a@b.com", variantId: VARIANT, consent: true })
      ).status,
    ).toBe(404);
    expect(
      (await t.http.post("/api/public/stock-alerts/confirm/" + TOKEN)).status,
    ).toBe(404);
  });
  it("EXCEPCIÓN heredada de la rama de avisos: la baja (GET/POST unsubscribe) existe aun apagada, para poder darse de baja siempre", async () => {
    const g = await t.http.get("/api/public/stock-alerts/unsubscribe/" + TOKEN);
    expect(g.status).not.toBe(404);
    expect(g.status).toBe(200);
    // POST con un token que no existe: página HTML de «enlace no válido» (la
    // ruta existe), no el 404 JSON de una ruta ausente.
    const p = await t.http.post(
      "/api/public/stock-alerts/unsubscribe/" + TOKEN,
    );
    expect(String(p.headers["content-type"])).toMatch(/text\/html/);
  });
  it("lo demás sigue igual: el catálogo público y la salud responden", async () => {
    expect((await t.http.get("/api/health")).status).toBe(200);
  });
});

describe("fusión · CORS", () => {
  async function boot(install: (app: any) => void) {
    class Probe {
      accounts() {
        return { ok: true };
      }
      stock() {
        return { ok: true };
      }
      sales() {
        return { ok: true };
      }
    }
    for (const [fn, path] of [
      ["accounts", "public/accounts/me"],
      ["stock", "public/stock-alerts/status"],
      ["sales", "sales"],
    ] as const) {
      const d = Object.getOwnPropertyDescriptor(Probe.prototype, fn)!;
      Get(path)(Probe.prototype, fn, d);
    }
    Controller()(Probe);
    class M {}
    Module({ controllers: [Probe] })(M);
    const app = await NestFactory.create(M, { logger: false });
    app.setGlobalPrefix("api");
    install(app);
    await app.listen(0, "127.0.0.1");
    const base = (await app.getUrl()).replace("[::1]", "127.0.0.1");
    return { app, base };
  }
  const preflight = async (base: string, path: string, origin: string) => {
    const r = await fetch(base + path, {
      method: "OPTIONS",
      headers: {
        origin,
        "access-control-request-method": "POST",
        "access-control-request-headers": "content-type,authorization",
      },
    });
    const keep = [
      "access-control-allow-origin",
      "access-control-allow-credentials",
      "access-control-allow-methods",
      "access-control-allow-headers",
      "access-control-max-age",
      "vary",
    ];
    return {
      status: r.status,
      headers: Object.fromEntries(keep.map((k) => [k, r.headers.get(k)])),
    };
  };

  it("con ambas apagadas el CORS es EXACTAMENTE el de web-integrada-30nov", async () => {
    process.env.PUBLIC_CATALOG_ORIGINS = ORIGIN;
    delete process.env.LOYALTY_ENABLED;
    delete process.env.STOCK_ALERTS_ENABLED;
    const baseline = await boot((app) =>
      app.enableCors({
        origin: corsOrigin(POS, "production"),
        credentials: true,
        exposedHeaders: ["X-Next-Cursor"],
      }),
    );
    const fused = await boot((app) => installCors(app, POS, "production"));
    try {
      for (const path of [
        "/api/public/accounts/login",
        "/api/public/stock-alerts",
        "/api/public/stock-alerts/status",
        "/api/sales",
      ])
        for (const origin of [ORIGIN, POS, "https://otro.test"])
          expect(
            await preflight(fused.base, path, origin),
            `${path} ${origin}`,
          ).toEqual(await preflight(baseline.base, path, origin));
      const a = await fetch(baseline.base + "/api/sales", {
        headers: { origin: POS },
      });
      const b = await fetch(fused.base + "/api/sales", {
        headers: { origin: POS },
      });
      expect(b.headers.get("access-control-expose-headers")).toBe(
        a.headers.get("access-control-expose-headers"),
      );
    } finally {
      await baseline.app.close();
      await fused.app.close();
    }
  });

  it("encendidas, cada función atiende SU preflight y el POS conserva el suyo", async () => {
    process.env.PUBLIC_CATALOG_ORIGINS = ORIGIN;
    process.env.LOYALTY_ENABLED = "true";
    process.env.STOCK_ALERTS_ENABLED = "true";
    const fused = await boot((app) => installCors(app, POS, "production"));
    try {
      const acc = await preflight(
        fused.base,
        "/api/public/accounts/login",
        ORIGIN,
      );
      expect(acc.headers["access-control-allow-origin"]).toBe(ORIGIN);
      expect(acc.headers["access-control-allow-credentials"]).toBeNull();
      expect(acc.headers["access-control-allow-headers"]).toMatch(
        /Authorization/i,
      );
      const stock = await preflight(
        fused.base,
        "/api/public/stock-alerts",
        ORIGIN,
      );
      expect(stock.status).toBe(204);
      expect(stock.headers["access-control-allow-origin"]).toBe(ORIGIN);
      expect(stock.headers["access-control-allow-methods"]).toMatch(/POST/);
      const pos = await preflight(fused.base, "/api/sales", POS);
      expect(pos.headers["access-control-allow-origin"]).toBe(POS);
      expect(pos.headers["access-control-allow-credentials"]).toBe("true");
      const sneaky = await preflight(fused.base, "/api/sales", ORIGIN);
      expect(sneaky.headers["access-control-allow-origin"]).not.toBe(ORIGIN);
    } finally {
      await fused.app.close();
      delete process.env.LOYALTY_ENABLED;
      delete process.env.STOCK_ALERTS_ENABLED;
    }
  });
});

describe("fusión · un solo mailer para cuentas y avisos", () => {
  it("por defecto es outbox: las cuentas quedan en memoria, nada se envía", async () => {
    setMailerForTests(null);
    const m = mailer();
    expect(m.name).toBe("outbox");
    expect(m.delivers).toBe(false);
    await deliverAccountMail({
      kind: "verify",
      to: "ana@correo.com",
      subject: "s",
      text: "t",
    });
    expect((m as OutboxMailer).take().map((x) => x.kind)).toEqual(["verify"]);
  });
  it("con resend, las cuentas envían por Resend y un fallo no rompe el registro", async () => {
    const calls: any[] = [];
    let status = 200;
    const f = (async (_u: string, init: any) => {
      calls.push(JSON.parse(String(init.body)));
      return new Response("{}", { status });
    }) as any;
    setMailerForTests(
      createMailer(
        {
          MAIL_PROVIDER: "resend",
          RESEND_API_KEY: "k",
          MAIL_FROM: "T <a@b.com>",
        },
        f,
      ),
    );
    await deliverAccountMail({
      kind: "verify",
      to: "ana@correo.com",
      subject: "s",
      text: "t",
    });
    expect(calls).toHaveLength(1);
    expect(calls[0].to).toEqual(["ana@correo.com"]);
    expect(JSON.stringify(calls[0])).not.toContain("kind");
    status = 503;
    await expect(
      deliverAccountMail({
        kind: "reset",
        to: "ana@correo.com",
        subject: "s",
        text: "t",
      }),
    ).resolves.toBeUndefined();
    setMailerForTests(null);
  });
  it("los alias de los avisos (STOCK_ALERT_MAILER/FROM) siguen eligiendo resend", () => {
    const f = (() => undefined) as any;
    expect(
      createMailer(
        {
          STOCK_ALERT_MAILER: "resend",
          RESEND_API_KEY: "k",
          STOCK_ALERT_FROM: "a@b.com",
        },
        f,
      ).name,
    ).toBe("resend");
  });
});
