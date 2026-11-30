import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// HTTP real (Nest + Express) del módulo de avisos de reposición con un
// servicio simulado: apagado = 404, respuesta idéntica, campo trampa, topes de
// tasa, preflight CORS desde el origen de la tienda y páginas de confirmar/baja.
const requireApi = createRequire(
  new URL("../apps/api/package.json", import.meta.url),
);
const { Module } = requireApi("@nestjs/common");
const { NestFactory } = requireApi("@nestjs/core");

const VARIANT = "22222222-2222-4222-8222-222222222222";
const TOKEN = "A".repeat(43);
const ORIGIN = "https://tienda.test";

const ENV = [
  "STOCK_ALERTS_ENABLED",
  "PUBLIC_CATALOG_ORIGINS",
  "STOCK_ALERT_IP_RATE_LIMIT",
  "STOCK_ALERT_IP_HOURLY_LIMIT",
  "STOCK_ALERT_EMAIL_HOURLY_LIMIT",
];
const saved: Record<string, string | undefined> = {};
beforeEach(() => {
  for (const k of ENV) saved[k] = process.env[k];
  process.env.PUBLIC_CATALOG_ORIGINS = ORIGIN;
});
afterEach(() => {
  for (const k of ENV)
    if (saved[k] === undefined) delete process.env[k];
    else process.env[k] = saved[k];
});

async function boot(fake: Record<string, any>) {
  // Módulo nuevo en cada prueba: los contadores de tasa viven en el módulo.
  vi.resetModules();
  const mod = await import("../apps/api/src/stock-alerts");
  const { ApiExceptionFilter } = await import("../apps/api/src/common");
  class TestModule {}
  Module({
    controllers: [mod.StockAlertsController],
    providers: [
      mod.StockAlertsGuard,
      { provide: mod.StockAlertsService, useValue: fake },
    ],
  })(TestModule);
  const app = await NestFactory.create(TestModule, { logger: false });
  app.setGlobalPrefix("api");
  app.use(mod.stockAlertsPreflight);
  // Igual que main.ts: el CORS global (solo el origen del POS, con
  // credenciales) va DESPUÉS del preflight de los avisos.
  app.enableCors({
    origin: "https://pos.test",
    credentials: true,
    exposedHeaders: ["X-Next-Cursor"],
  });
  app.useGlobalFilters(new ApiExceptionFilter());
  await app.listen(0, "127.0.0.1");
  const base =
    (await app.getUrl()).replace("[::1]", "127.0.0.1") +
    "/api/public/stock-alerts";
  return { app, base };
}
const service = (over: Record<string, any> = {}) => ({
  enabled: () => process.env.STOCK_ALERTS_ENABLED === "true",
  request: vi.fn(async () => undefined),
  confirm: vi.fn(async (t: string) => (t === TOKEN ? "ok" : "invalid")),
  unsubscribe: vi.fn(async (t: string) => (t === TOKEN ? "ok" : "invalid")),
  ...over,
});
const post = (
  base: string,
  body: unknown,
  headers: Record<string, string> = {},
) =>
  fetch(base, {
    method: "POST",
    headers: { "content-type": "application/json", ...headers },
    body: JSON.stringify(body),
  });
const good = {
  email: "Ana@Correo.com",
  variantId: VARIANT,
  consent: true,
  website: "",
};

describe("avisos de reposición · apagado (por defecto)", () => {
  it("el POST y el estado responden 404; confirmar también; la baja sigue funcionando", async () => {
    delete process.env.STOCK_ALERTS_ENABLED;
    const svc = service();
    const { app, base } = await boot(svc);
    try {
      expect((await post(base, good)).status).toBe(404);
      expect((await fetch(`${base}/status`)).status).toBe(404);
      expect((await fetch(`${base}/confirm/${TOKEN}`)).status).toBe(404);
      expect(svc.request).not.toHaveBeenCalled();
      const baja = await fetch(`${base}/unsubscribe/${TOKEN}`);
      expect(baja.status).toBe(200);
    } finally {
      await app.close();
    }
  });
});

describe("avisos de reposición · encendido", () => {
  beforeEach(() => {
    process.env.STOCK_ALERTS_ENABLED = "true";
  });

  it("estado: la tienda sabe que el formulario puede mostrarse", async () => {
    const { app, base } = await boot(service());
    try {
      const r = await fetch(`${base}/status`);
      expect(r.status).toBe(200);
      expect(await r.json()).toEqual({ enabled: true });
    } finally {
      await app.close();
    }
  });

  it("respuesta idéntica exista o no el correo, o falle el servicio por dentro", async () => {
    const calls: any[] = [];
    const svc = service({
      request: vi.fn(async (i: any) => {
        calls.push(i);
        if (i.email === "roto@correo.com")
          throw new Error("boom roto@correo.com");
      }),
    });
    const { app, base } = await boot(svc);
    try {
      const a = await post(base, good);
      const b = await post(base, { ...good, email: "otro@correo.com" });
      const c = await post(base, { ...good, email: "roto@correo.com" });
      for (const r of [a, b, c]) expect(r.status).toBe(202);
      const texts = await Promise.all([a, b, c].map((r) => r.text()));
      expect(new Set(texts).size).toBe(1);
      expect(texts[0]).not.toMatch(/correo\.com/);
      // el servidor recibe el correo normalizado
      expect(calls[0]).toEqual({ email: "ana@correo.com", variantId: VARIANT });
      expect(a.headers.get("set-cookie")).toBeNull();
    } finally {
      await app.close();
    }
  });

  it("validación estricta: correo, consentimiento, variante", async () => {
    const svc = service();
    const { app, base } = await boot(svc);
    try {
      for (const bad of [
        { ...good, email: "no-es-correo" },
        { ...good, email: "a@b.com\r\nBcc: x@y.com" },
        { ...good, email: 5 },
        { ...good, consent: false },
        { ...good, consent: "true" },
        { ...good, consent: undefined },
        { ...good, variantId: "x" },
        { ...good, variantId: undefined },
        [],
        "texto",
      ]) {
        const r = await post(base, bad);
        expect(r.status, JSON.stringify(bad)).toBe(400);
      }
      expect(svc.request).not.toHaveBeenCalled();
    } finally {
      await app.close();
    }
  });

  it("el tenant jamás se toma del cliente: campos extra se ignoran", async () => {
    const svc = service();
    const { app, base } = await boot(svc);
    try {
      await post(base, {
        ...good,
        tenantId: "11111111-1111-4111-8111-111111111111",
        status: "confirmado",
      });
      expect(svc.request).toHaveBeenCalledWith({
        email: "ana@correo.com",
        variantId: VARIANT,
      });
    } finally {
      await app.close();
    }
  });

  it("campo trampa: un bot recibe el mismo éxito y no se guarda nada", async () => {
    const svc = service();
    const { app, base } = await boot(svc);
    try {
      const human = await post(base, good);
      const bot = await post(base, { ...good, website: "http://spam.example" });
      expect(bot.status).toBe(202);
      expect(await bot.text()).toBe(await human.text());
      expect(svc.request).toHaveBeenCalledTimes(1);
    } finally {
      await app.close();
    }
  });

  it("tope por IP: pasado el límite responde 429", async () => {
    process.env.STOCK_ALERT_IP_RATE_LIMIT = "3";
    const { app, base } = await boot(service());
    try {
      const codes: number[] = [];
      for (let i = 0; i < 5; i++)
        codes.push(
          (await post(base, { ...good, email: `u${i}@correo.com` })).status,
        );
      expect(codes).toEqual([202, 202, 202, 429, 429]);
    } finally {
      await app.close();
    }
  });

  it("tope por correo: el 4.º intento en una hora responde igual (202) pero no se procesa", async () => {
    process.env.STOCK_ALERT_EMAIL_HOURLY_LIMIT = "3";
    const svc = service();
    const { app, base } = await boot(svc);
    try {
      const codes: number[] = [];
      const bodies = new Set<string>();
      for (let i = 0; i < 5; i++) {
        const r = await post(base, good);
        codes.push(r.status);
        bodies.add(await r.text());
      }
      expect(codes).toEqual([202, 202, 202, 202, 202]);
      expect(bodies.size).toBe(1);
      expect(svc.request).toHaveBeenCalledTimes(3);
    } finally {
      await app.close();
    }
  });

  it("CORS: el preflight desde el origen de la tienda se permite; desde otro, no", async () => {
    const { app, base } = await boot(service());
    try {
      const ok = await fetch(base, {
        method: "OPTIONS",
        headers: {
          origin: ORIGIN,
          "access-control-request-method": "POST",
          "access-control-request-headers": "content-type",
        },
      });
      expect(ok.status).toBe(204);
      expect(ok.headers.get("access-control-allow-origin")).toBe(ORIGIN);
      expect(ok.headers.get("access-control-allow-methods")).toMatch(/POST/);
      expect(ok.headers.get("access-control-allow-headers")).toMatch(
        /content-type/i,
      );
      expect(ok.headers.get("access-control-allow-credentials")).toBeNull();
      const no = await fetch(base, {
        method: "OPTIONS",
        headers: {
          origin: "https://malo.test",
          "access-control-request-method": "POST",
        },
      });
      expect(no.headers.get("access-control-allow-origin")).toBeNull();
      // y la respuesta real lleva el origen permitido
      const real = await post(base, good, { origin: ORIGIN });
      expect(real.headers.get("access-control-allow-origin")).toBe(ORIGIN);
      const other = await post(base, good, { origin: "https://malo.test" });
      expect(other.headers.get("access-control-allow-origin")).toBeNull();
    } finally {
      await app.close();
    }
  });

  it("un escáner de enlaces que abre por GET confirmar y baja NO cambia nada, en ningún orden", async () => {
    const svc = service();
    const { app, base } = await boot(svc);
    try {
      for (const order of [
        ["confirm", "unsubscribe"],
        ["unsubscribe", "confirm"],
      ]) {
        for (const kind of order) {
          const r = await fetch(`${base}/${kind}/${TOKEN}`);
          expect(r.status).toBe(200);
          const html = await r.text();
          expect(html).toContain('<form method="post"');
          expect(html).not.toContain(TOKEN);
        }
      }
      expect(svc.confirm).not.toHaveBeenCalled();
      expect(svc.unsubscribe).not.toHaveBeenCalled();
      // Solo el POST (botón de la página) actúa.
      expect(
        (await fetch(`${base}/confirm/${TOKEN}`, { method: "POST" })).status,
      ).toBe(200);
      expect(svc.confirm).toHaveBeenCalledTimes(1);
      expect(svc.unsubscribe).not.toHaveBeenCalled();
    } finally {
      await app.close();
    }
  });

  it("confirmar y dar de baja: páginas en español, sin ecos del token ni caché", async () => {
    const svc = service();
    const { app, base } = await boot(svc);
    try {
      const page = await fetch(`${base}/confirm/${TOKEN}`);
      expect(page.headers.get("content-type")).toMatch(/text\/html/);
      expect(page.headers.get("cache-control")).toBe("no-store");
      expect(page.headers.get("referrer-policy")).toBe("no-referrer");
      expect(page.headers.get("content-security-policy")).toContain(
        "form-action 'self'",
      );
      expect(await page.text()).toContain("Confirma tu aviso");
      const ok = await fetch(`${base}/confirm/${TOKEN}`, { method: "POST" });
      expect(ok.status).toBe(200);
      expect(await ok.text()).toContain("Aviso confirmado");
      const bad = await fetch(`${base}/confirm/${"B".repeat(43)}`, {
        method: "POST",
      });
      expect(bad.status).toBe(404);
      const html = await bad.text();
      expect(html).toContain("Enlace no válido");
      expect(html).not.toContain("BBBB");
      expect((await fetch(`${base}/confirm/nada`)).status).toBe(404);
      expect((await fetch(`${base}/unsubscribe/nada`)).status).toBe(404);
      const unsub = await fetch(`${base}/unsubscribe/${TOKEN}`, {
        method: "POST",
      });
      expect(unsub.status).toBe(200);
      expect(await unsub.text()).toContain("Te diste de baja");
      // «Un clic» de los clientes de correo (RFC 8058): cuerpo urlencoded.
      const one = await fetch(`${base}/unsubscribe/${TOKEN}`, {
        method: "POST",
        headers: { "content-type": "application/x-www-form-urlencoded" },
        body: "List-Unsubscribe=One-Click",
      });
      expect(one.status).toBe(200);
      expect(
        (await fetch(`${base}/unsubscribe/nada`, { method: "POST" })).status,
      ).toBe(404);
    } finally {
      await app.close();
    }
  });
});

describe("avisos de reposición · fuente", () => {
  it("el módulo no usa SQL inseguro ni escribe correos en logs", () => {
    const src = readFileSync(
      new URL("../apps/api/src/stock-alerts.ts", import.meta.url),
      "utf8",
    );
    expect(src).not.toMatch(/\$(queryRaw|executeRaw)Unsafe/);
    // ningún console.* recibe un correo ni un mensaje de error crudo
    for (const m of src.matchAll(/console\.\w+\(([\s\S]*?)\);/g))
      expect(m[1]).not.toMatch(/email|\.message|toEmail/);
  });
});
