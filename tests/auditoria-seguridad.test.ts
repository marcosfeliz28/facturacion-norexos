// Auditoría de seguridad: configuración de Nginx, cabeceras de la API,
// sesión y renovación, contraseñas, SQL crudo, registros y validación.
// Cada brecha confirmada va como it.fails con un comentario «HALLAZGO» que
// dice por qué y dónde; así la suite sigue en verde y la brecha queda a la
// vista. Cuando alguien la corrija, el it.fails empezará a fallar y habrá que
// convertirlo en una prueba normal.
import { createHash } from "node:crypto";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { createAppModule } from "../apps/api/src/app";
import { AuthController, passwordHash } from "../apps/api/src/auth";
import { canSwitchUserTo } from "../apps/api/src/common";
import {
  generateTemporaryPassword,
  generateTemporaryPasswordForRole,
  isDifferentPassword,
  isNonTrivialCashierPassword,
  isStrongPassword,
  passwordPolicyForRole,
  passwordSchemaForRole,
  temporaryPasswordExpired,
} from "../apps/api/src/password-policy";
import {
  hashTerminalSecret,
  sameTerminalSecret,
  validateSecret,
} from "../apps/api/src/security";

const requireApi = createRequire(
  new URL("../apps/api/package.json", import.meta.url),
);
requireApi("reflect-metadata");
const bcryptjs = requireApi("bcryptjs");
const { RequestMethod } = requireApi("@nestjs/common");

const root = process.cwd();
const apiSrc = join(root, "apps", "api", "src");
const read = (...p: string[]) => readFileSync(join(root, ...p), "utf8");
const api = (file: string) => readFileSync(join(apiSrc, file), "utf8");
function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((n) => {
    const p = join(dir, n);
    if (statSync(p).isDirectory()) return sourceFiles(p);
    return n.endsWith(".ts") && !n.endsWith(".test.ts") ? [p] : [];
  });
}
const apiFiles = sourceFiles(apiSrc).map((f) => ({
  file: f.slice(apiSrc.length + 1),
  text: readFileSync(f, "utf8"),
}));
const lineOf = (text: string, index: number) =>
  text.slice(0, index).split("\n").length;

// ── Nginx ───────────────────────────────────────────────────────────────────
const headers = read("deploy", "render", "security-headers.conf");
const nginx = read("deploy", "render", "nginx.conf.template");
const csp = /Content-Security-Policy "([^"]+)"/.exec(headers)?.[1] ?? "";
const cspDirective = (name: string) =>
  csp
    .split(";")
    .map((d) => d.trim())
    .find((d) => d === name || d.startsWith(name + " ")) ?? "";
// Bloques `location ... { ... }` de primer nivel dentro de `server`.
const locations = [...nginx.matchAll(/^\s{4}location ([^{]+)\{([\s\S]*?)^\s{4}\}/gm)].map(
  (m) => ({ name: m[1].trim(), body: m[2] }),
);
const location = (name: string) => {
  const found = locations.find((l) => l.name === name);
  if (!found) throw new Error("location no encontrada: " + name);
  return found.body;
};

describe("auditoría de seguridad · cabeceras de Nginx (security-headers.conf)", () => {
  it("CSP presente y aplicada también a errores (always)", () => {
    expect(csp.length).toBeGreaterThan(0);
    expect(headers).toMatch(/add_header Content-Security-Policy "[^"]+" always;/);
  });

  it("CSP: default-src 'self'", () => {
    expect(cspDirective("default-src")).toBe("default-src 'self'");
  });

  it("CSP: frame-ancestors 'none'", () => {
    expect(cspDirective("frame-ancestors")).toBe("frame-ancestors 'none'");
  });

  it("CSP: object-src 'none'", () => {
    expect(cspDirective("object-src")).toBe("object-src 'none'");
  });

  it("CSP: base-uri y form-action limitados a 'self'", () => {
    expect(cspDirective("base-uri")).toBe("base-uri 'self'");
    expect(cspDirective("form-action")).toBe("form-action 'self'");
  });

  it("CSP: script-src sin 'unsafe-inline' ni 'unsafe-eval'", () => {
    expect(cspDirective("script-src")).toBe("script-src 'self'");
    expect(cspDirective("script-src")).not.toMatch(/unsafe/);
  });

  it("CSP: connect-src sólo 'self' más el marcador de Sentry", () => {
    expect(cspDirective("connect-src")).toBe(
      "connect-src 'self'${NEXORA_CSP_SENTRY_SRC}",
    );
  });

  it("HSTS de al menos un año con includeSubDomains", () => {
    const hsts = /Strict-Transport-Security "max-age=(\d+)([^"]*)"/.exec(headers);
    expect(hsts).not.toBeNull();
    expect(Number(hsts![1])).toBeGreaterThanOrEqual(31536000);
    expect(hsts![2]).toContain("includeSubDomains");
  });

  it("X-Content-Type-Options: nosniff", () => {
    expect(headers).toMatch(/X-Content-Type-Options "nosniff" always/);
  });

  it("X-Frame-Options: DENY", () => {
    expect(headers).toMatch(/X-Frame-Options "DENY" always/);
  });

  it("Referrer-Policy por mapa: estricta en la web y no-referrer en /api", () => {
    expect(headers).toMatch(/Referrer-Policy \$nexora_referrer_policy always/);
    const map = /map \$uri \$nexora_referrer_policy \{([\s\S]*?)\}/.exec(nginx)?.[1];
    expect(map).toContain('default "strict-origin-when-cross-origin"');
    expect(map).toContain('~^/api/ "no-referrer"');
  });

  it("Permissions-Policy niega micrófono y geolocalización", () => {
    const pp = /Permissions-Policy "([^"]+)"/.exec(headers)?.[1] ?? "";
    expect(pp).toContain("microphone=()");
    expect(pp).toContain("geolocation=()");
  });

  it("toda add_header del snippet lleva «always»", () => {
    const lines = headers
      .split("\n")
      .filter((l) => l.trim().startsWith("add_header"));
    expect(lines.length).toBeGreaterThanOrEqual(6);
    for (const l of lines) expect(l.trim(), l).toMatch(/ always;$/);
  });

  // HALLAZGO: Cross-Origin-Opener-Policy no está en security-headers.conf; la
  // web (index.html y la SPA) se sirve sin COOP y otra ventana que la abra
  // conserva window.opener (deploy/render/security-headers.conf:1-7). Sólo las
  // respuestas de /api lo llevan, porque Helmet lo añade y Nginx no lo oculta.
  it.fails("HALLAZGO: Cross-Origin-Opener-Policy presente en las cabeceras de Nginx", () => {
    expect(headers).toMatch(/Cross-Origin-Opener-Policy "same-origin"/);
  });
});

describe("auditoría de seguridad · nginx.conf.template", () => {
  it("server_tokens off (no expone la versión de Nginx)", () => {
    expect(nginx).toMatch(/^\s*server_tokens off;/m);
  });

  it("el bloque server incluye el snippet de cabeceras de seguridad", () => {
    const server = nginx.slice(nginx.indexOf("server {"));
    const firstLocation = server.indexOf("location ");
    expect(server.slice(0, firstLocation)).toContain(
      "include /etc/nginx/snippets/nexora-security-headers.conf;",
    );
  });

  it("/healthz existe, responde 204 sin cuerpo y no se guarda en caché", () => {
    const body = location("= /healthz");
    expect(body).toMatch(/return 204;/);
    expect(body).toMatch(/Cache-Control "no-store" always/);
  });

  it("/healthz/deep sólo devuelve el estado (auth_request, sin detalles de la API)", () => {
    const body = location("= /healthz/deep");
    expect(body).toContain("auth_request /_nexora_api_ready;");
    expect(location("= /_nexora_api_ready")).toContain("internal;");
  });

  it("toda location que añade cabeceras vuelve a incluir el snippet de seguridad (Nginx no hereda add_header)", () => {
    const sinSnippet = locations
      .filter((l) => /add_header/.test(l.body))
      .filter((l) => !l.body.includes("nexora-security-headers.conf"))
      .map((l) => l.name);
    expect(locations.length).toBeGreaterThan(10);
    expect(sinSnippet).toEqual([]);
  });

  it("/api oculta las cabeceras de Helmet para que Nginx sea la única fuente", () => {
    for (const name of ["^~ /api/", "= /api/events"]) {
      const body = location(name);
      for (const h of [
        "Content-Security-Policy",
        "Strict-Transport-Security",
        "X-Frame-Options",
        "X-Content-Type-Options",
        "Referrer-Policy",
        "Permissions-Policy",
      ])
        expect(body, `${name} ${h}`).toContain(`proxy_hide_header ${h};`);
    }
  });

  it("la IP del cliente viene del mapa de confianza; las cabeceras del borde no pasan a la API", () => {
    expect(nginx).not.toContain("$proxy_add_x_forwarded_for");
    for (const name of ["^~ /api/", "= /api/events"]) {
      const body = location(name);
      expect(body).toContain("proxy_set_header X-Forwarded-For $nexora_client_ip;");
      expect(body).toContain('proxy_set_header CF-Connecting-IP "";');
      expect(body).toContain('proxy_set_header True-Client-IP "";');
    }
  });

  it("archivos ocultos y mapas de código devuelven 404", () => {
    expect(location("~ /\\.")).toMatch(/return 404;/);
    expect(location("~* \\.map$")).toMatch(/return 404;/);
  });

  it("límite de cuerpo de 5 MB en Nginx", () => {
    expect(nginx).toMatch(/client_max_body_size 5m;/);
  });

  it("index.html, sw.js y runtime-config.js no se guardan en caché", () => {
    for (const name of ["= /index.html", "= /sw.js", "= /runtime-config.js"])
      expect(location(name), name).toContain(
        'add_header Cache-Control "no-cache, no-store, must-revalidate" always;',
      );
  });

  // HALLAZGO: ni la location /api/ de Nginx (deploy/render/nginx.conf.template:177)
  // ni la API (apps/api/src/main.ts:43, sólo helmet()) fijan Cache-Control:
  // no-store por defecto; las respuestas JSON con datos de clientes, caja o
  // reportes quedan sin directiva de caché salvo las rutas que la ponen a mano.
  it.fails("HALLAZGO: las respuestas de la API llevan Cache-Control: no-store por defecto", () => {
    const apiNoStore = /Cache-Control "[^"]*no-store/.test(location("^~ /api/"));
    const main = api("main.ts");
    const globalNoStore =
      /no-store/.test(main) || /nocache|noCache/.test(main);
    expect(apiNoStore || globalNoStore).toBe(true);
  });
});

// ── Cache-Control en descargas de la API ────────────────────────────────────
const controllers: any[] = Reflect.getMetadata(
  "controllers",
  createAppModule("clave-de-prueba-local-de-al-menos-32-caracteres"),
);
const getRoutes = new Map<string, { handler: any; controller: any }>();
for (const controller of controllers)
  for (const name of Object.getOwnPropertyNames(controller.prototype)) {
    const handler = controller.prototype[name];
    const m = Reflect.getMetadata("method", handler);
    if (m === undefined) continue;
    const prefix = Reflect.getMetadata("path", controller) ?? "";
    const paths = [Reflect.getMetadata("path", handler) ?? ""].flat();
    for (const p of paths)
      getRoutes.set(
        `${RequestMethod[m]} /` +
          [prefix, p].join("/").split("/").filter(Boolean).join("/"),
        { handler, controller },
      );
  }
const setsNoStore = (key: string) => {
  const r = getRoutes.get(key);
  if (!r) throw new Error("Ruta no encontrada: " + key);
  const declared: { name: string; value: string }[] =
    Reflect.getMetadata("__headers__", r.handler) ?? [];
  return (
    declared.some(
      (h) => /cache-control/i.test(h.name) && /no-store/.test(h.value),
    ) || /no-store/.test(r.handler.toString())
  );
};

describe("auditoría de seguridad · descargas de la API con Cache-Control: no-store", () => {
  it("las ocho descargas señaladas existen en la API (los it.fails de abajo no fallan por una ruta mal escrita)", () => {
    for (const key of [
      "GET /reports/:name/export",
      "GET /goods-receipts/export",
      "GET /incentives/export.xlsx",
      "GET /incentives/receipt.pdf",
      "GET /returns/:id/credit-note.pdf",
      "GET /sales/:id/receipt.pdf",
      "GET /cash-sessions/:id/reports/:name",
      "GET /gv/reports/export",
    ])
      expect(() => setsNoStore(key), key).not.toThrow();
  });

  it.each([
    "GET /reports/income-by-day",
    "GET /reports/formal",
    "GET /credit-accounts/:id/statement.pdf",
    "GET /payments/:id/proof",
    "GET /gv/payments/:id/proof",
    "GET /gv/cash/:id/proof",
  ])("%s envía Cache-Control: no-store", (key) => {
    expect(setsNoStore(key)).toBe(true);
  });

  // HALLAZGO: descargas con datos de ventas, clientes, caja o comisiones sin
  // Cache-Control: no-store; un navegador o proxy compartido puede guardar el
  // archivo.
  // HALLAZGO: GET /reports/:name/export sin no-store (apps/api/src/reports.ts:868)
  it.fails("HALLAZGO: GET /reports/:name/export envía no-store", () => {
    expect(setsNoStore("GET /reports/:name/export")).toBe(true);
  });
  // HALLAZGO: GET /goods-receipts/export sin no-store (apps/api/src/inventory.ts:1459)
  it.fails("HALLAZGO: GET /goods-receipts/export envía no-store", () => {
    expect(setsNoStore("GET /goods-receipts/export")).toBe(true);
  });
  // HALLAZGO: GET /incentives/export.xlsx sin no-store (apps/api/src/incentives.ts:984)
  it.fails("HALLAZGO: GET /incentives/export.xlsx envía no-store", () => {
    expect(setsNoStore("GET /incentives/export.xlsx")).toBe(true);
  });
  // HALLAZGO: GET /incentives/receipt.pdf sin no-store (apps/api/src/incentives.ts:1079)
  it.fails("HALLAZGO: GET /incentives/receipt.pdf envía no-store", () => {
    expect(setsNoStore("GET /incentives/receipt.pdf")).toBe(true);
  });
  // HALLAZGO: GET /returns/:id/credit-note.pdf sin no-store (apps/api/src/sales.ts:4928)
  it.fails("HALLAZGO: GET /returns/:id/credit-note.pdf envía no-store", () => {
    expect(setsNoStore("GET /returns/:id/credit-note.pdf")).toBe(true);
  });
  // HALLAZGO: GET /sales/:id/receipt.pdf sin no-store (apps/api/src/sales.ts:5912)
  it.fails("HALLAZGO: GET /sales/:id/receipt.pdf envía no-store", () => {
    expect(setsNoStore("GET /sales/:id/receipt.pdf")).toBe(true);
  });
  // HALLAZGO: GET /cash-sessions/:id/reports/:name sin no-store (apps/api/src/cash.ts:1988)
  it.fails("HALLAZGO: GET /cash-sessions/:id/reports/:name envía no-store", () => {
    expect(setsNoStore("GET /cash-sessions/:id/reports/:name")).toBe(true);
  });
  // HALLAZGO: GET /gv/reports/export sin no-store (apps/api/src/gv.ts:794)
  it.fails("HALLAZGO: GET /gv/reports/export envía no-store", () => {
    expect(setsNoStore("GET /gv/reports/export")).toBe(true);
  });
});

// ── Sesión y renovación ─────────────────────────────────────────────────────
const USER_ID = "8f2b1c1e-5c1a-4a43-9d37-3a5b0c1d2e3f";
const SESSION_ID = "0b6c9a8e-1f2d-4e3c-8b7a-6d5e4f3a2b1c";
const COOKIE_VALUE = "a".repeat(96);
type Saved = {
  id: string;
  userId: string;
  sessionId: string | null;
  authVersion: number;
  expiresAt: Date;
} | null;
function authHarness(opts: { saved?: Saved; consumed?: number; user?: any } = {}) {
  const calls: Record<string, any[]> = {
    cookie: [],
    sign: [],
    refreshCreate: [],
    refreshDeleteMany: [],
    sessionDeleteMany: [],
  };
  const user = opts.user ?? {
    id: USER_ID,
    active: true,
    mustChangePassword: false,
    authVersion: 1,
    branchId: "main",
    name: "Persona",
    email: "persona@example.test",
    role: { name: "manager", permissions: ["sale:manage"] },
  };
  const saved: Saved =
    opts.saved === undefined
      ? {
          id: "rt-1",
          userId: USER_ID,
          sessionId: SESSION_ID,
          authVersion: 1,
          expiresAt: new Date(Date.now() + 86400000),
        }
      : opts.saved;
  const tx: any = {
    $queryRaw: async () => [],
    user: { findUniqueOrThrow: async () => user },
    authSession: {
      findFirst: async () => ({ id: SESSION_ID, lastActivityAt: new Date() }),
      create: async () => ({ id: SESSION_ID, lastActivityAt: new Date() }),
    },
    refreshToken: {
      create: async (args: any) => {
        calls.refreshCreate.push(args);
        return {};
      },
    },
  };
  const db: any = {
    refreshToken: {
      findUnique: async () => saved,
      deleteMany: async (args: any) => {
        calls.refreshDeleteMany.push(args);
        return { count: opts.consumed ?? 1 };
      },
    },
    authSession: {
      deleteMany: async (args: any) => {
        calls.sessionDeleteMany.push(args);
        return { count: 1 };
      },
    },
    user: { findUnique: async () => user },
    settings: { findUnique: async () => null },
    $transaction: async (fn: any) => fn(tx),
  };
  const jwt: any = {
    sign: (payload: any, options: any) => {
      calls.sign.push([payload, options]);
      return "token-de-acceso";
    },
    verify: () => ({}),
  };
  const limits: any = { assert: () => undefined };
  const controller = new AuthController(db, jwt, limits);
  const res: any = {
    cookie: (...args: any[]) => calls.cookie.push(args),
    clearCookie: () => undefined,
  };
  const refresh = (cookie: string | undefined = COOKIE_VALUE) =>
    controller.refresh(
      {
        cookies: cookie ? { fitstore_refresh: cookie } : {},
        headers: {},
        socket: { remoteAddress: "127.0.0.1" },
        ip: "127.0.0.1",
      } as any,
      res,
    );
  return { refresh, calls };
}

describe("auditoría de seguridad · cookie y rotación del token de renovación", () => {
  const nodeEnv = process.env.NODE_ENV;
  afterEach(() => {
    process.env.NODE_ENV = nodeEnv;
  });

  it("la cookie de renovación es httpOnly, SameSite=Strict, limitada a /api/auth y dura 7 días", async () => {
    const h = authHarness();
    await h.refresh();
    expect(h.calls.cookie).toHaveLength(1);
    const [name, value, options] = h.calls.cookie[0];
    expect(name).toBe("fitstore_refresh");
    expect(value).toMatch(/^[0-9a-f]{96}$/);
    expect(options).toMatchObject({
      httpOnly: true,
      sameSite: "strict",
      path: "/api/auth",
      maxAge: 7 * 86400000,
    });
  });

  it("en producción la cookie de renovación lleva secure", async () => {
    process.env.NODE_ENV = "production";
    const h = authHarness();
    await h.refresh();
    expect(h.calls.cookie[0][2].secure).toBe(true);
  });

  it("fuera de producción secure va apagado (desarrollo en http://localhost)", async () => {
    process.env.NODE_ENV = "test";
    const h = authHarness();
    await h.refresh();
    expect(h.calls.cookie[0][2].secure).toBe(false);
  });

  it("en la base sólo se guarda el SHA-256 del token, nunca el valor", async () => {
    const h = authHarness();
    await h.refresh();
    const value = h.calls.cookie[0][1];
    const stored = h.calls.refreshCreate[0].data;
    expect(stored.hash).toBe(createHash("sha256").update(value).digest("hex"));
    expect(JSON.stringify(stored)).not.toContain(value);
    expect(stored.sessionId).toBe(SESSION_ID);
  });

  it("el token de acceso dura 15 minutos y lleva tipo access, versión y sesión", async () => {
    const h = authHarness();
    await h.refresh();
    const [payload, options] = h.calls.sign[0];
    expect(payload).toMatchObject({
      sub: USER_ID,
      type: "access",
      version: 1,
      sid: SESSION_ID,
    });
    expect(options).toEqual({ expiresIn: "15m" });
  });

  it("la renovación consume el token anterior (uso único)", async () => {
    const h = authHarness();
    await h.refresh();
    expect(h.calls.refreshDeleteMany[0]).toEqual({ where: { id: "rt-1" } });
  });

  it("sin cookie: 400 y no se emite nada", async () => {
    const h = authHarness();
    await expect(h.refresh("")).rejects.toMatchObject({
      status: 400,
    });
    expect(h.calls.cookie).toHaveLength(0);
  });

  it("token vencido: 400 y no se emite nada", async () => {
    const h = authHarness({
      saved: {
        id: "rt-1",
        userId: USER_ID,
        sessionId: SESSION_ID,
        authVersion: 1,
        expiresAt: new Date(Date.now() - 1000),
      },
    });
    await expect(h.refresh()).rejects.toMatchObject({ status: 400 });
    expect(h.calls.cookie).toHaveLength(0);
  });

  it("dos renovaciones simultáneas con el mismo token: sólo una gana", async () => {
    const h = authHarness({ consumed: 0 });
    await expect(h.refresh()).rejects.toMatchObject({
      status: 400,
      response: "La sesión ya fue renovada.",
    });
    expect(h.calls.cookie).toHaveLength(0);
  });

  it("si cambió la contraseña (authVersion) el token de renovación ya no sirve", async () => {
    const h = authHarness({
      saved: {
        id: "rt-1",
        userId: USER_ID,
        sessionId: SESSION_ID,
        authVersion: 0,
        expiresAt: new Date(Date.now() + 86400000),
      },
    });
    await expect(h.refresh()).rejects.toMatchObject({ status: 400 });
    expect(h.calls.cookie).toHaveLength(0);
  });

  it("el cierre de sesión borra la cookie en la misma ruta /api/auth", () => {
    expect(api("auth.ts")).toContain(
      'res.clearCookie("fitstore_refresh", { path: "/api/auth" });',
    );
  });

  it.each(["login", "changePassword", "refresh", "pin"])(
    "AuthController.%s responde con Cache-Control: no-store",
    (name) => {
      const handler = (AuthController.prototype as any)[name];
      expect(handler, name).toBeTypeOf("function");
      const declared: { name: string; value: string }[] =
        Reflect.getMetadata("__headers__", handler) ?? [];
      expect(declared).toContainEqual({
        name: "Cache-Control",
        value: "no-store",
      });
    },
  );

  // HALLAZGO: sin detección de reutilización del token de renovación. Al
  // renovar, el token usado se borra; si alguien presenta después un token ya
  // consumido (robado y reutilizado), la API sólo responde «La sesión ha
  // expirado» y no revoca la sesión ni los demás tokens de esa familia, así que
  // quien lo robó y renovó primero sigue dentro (apps/api/src/auth.ts:766-779).
  it.fails("HALLAZGO: presentar un token de renovación ya consumido revoca la sesión entera", async () => {
    const h = authHarness({ saved: null });
    await expect(h.refresh()).rejects.toMatchObject({ status: 400 });
    expect(
      h.calls.sessionDeleteMany.length + h.calls.refreshDeleteMany.length,
    ).toBeGreaterThan(0);
  });
});

describe("auditoría de seguridad · cambio rápido de usuario con PIN", () => {
  it("/auth/pin valida que no se suba de privilegios antes de comparar el PIN", () => {
    const src = api("auth.ts");
    const start = src.indexOf('@Post("pin")');
    const body = src.slice(start);
    expect(start).toBeGreaterThan(0);
    const guard = body.indexOf("canSwitchUserTo(");
    const compare = body.indexOf("compare(data.pin");
    expect(guard).toBeGreaterThan(0);
    expect(compare).toBeGreaterThan(guard);
  });

  it.each([
    ["gerente → cajera", ["sale:write", "sale:manage", "cash:write"], ["sale:write", "cash:write"], true],
    ["cajera → gerente", ["sale:write", "cash:write"], ["sale:write", "sale:manage"], false],
    ["gerente → admin", ["sale:write", "sale:manage"], ["*"], false],
    ["admin → cualquiera", ["*"], ["sale:manage", "profit:read"], true],
  ] as const)("canSwitchUserTo: %s → %s", (_label, from, to, expected) => {
    expect(canSwitchUserTo([...from], [...to])).toBe(expected);
  });

  // HALLAZGO: POST /auth/pin abre una sesión nueva de otra persona pero no
  // exige @RequireTerminal(); se puede usar desde un navegador no registrado
  // ni aprobado como equipo (apps/api/src/auth.ts:829).
  it.fails("HALLAZGO: POST /auth/pin exige equipo registrado (@RequireTerminal)", () => {
    const handler = (AuthController.prototype as any).pin;
    expect(Reflect.getMetadata("terminal", handler)).toBe(true);
  });
});

// ── Contraseñas ─────────────────────────────────────────────────────────────
describe("auditoría de seguridad · política de contraseñas", () => {
  it("acepta una contraseña fuerte (12+, mayúscula, minúscula, número y símbolo)", () => {
    expect(isStrongPassword("Caja-Segura-2026")).toBe(true);
  });

  it.each([
    ["menos de 12 caracteres", "Ab1!corta"],
    ["sin mayúscula", "sin-mayuscula-2026"],
    ["sin minúscula", "SIN-MINUSCULA-2026"],
    ["sin número", "Sin-Numeros-Aqui"],
    ["sin símbolo", "SinSimbolo2026xx"],
    ["más de 72 bytes (bcrypt la truncaría)", "Áa1!" + "ñ".repeat(40)],
  ])("rechaza una contraseña %s", (_label, value) => {
    expect(isStrongPassword(value)).toBe(false);
  });

  it("acepta un PIN de cajero de 6 dígitos no trivial", () => {
    expect(isNonTrivialCashierPassword("482915")).toBe(true);
  });

  it.each([
    "123456",
    "000000",
    "121212",
    "123123",
    "789012",
    "210987",
    "12345a",
    "1234567",
  ])("rechaza la contraseña de cajero trivial o mal formada %s", (value) => {
    expect(isNonTrivialCashierPassword(value)).toBe(false);
  });

  it("sólo el rol seller usa la contraseña de 6 dígitos; el resto, la fuerte", () => {
    expect(passwordPolicyForRole("seller")).toBe("cashier-six-digits");
    for (const role of ["admin", "manager", "warehouse", "gv", "gerente_gv"])
      expect(passwordPolicyForRole(role), role).toBe("strong");
  });

  it("el esquema por rol aplica la política correcta", () => {
    expect(passwordSchemaForRole("admin").safeParse("482915").success).toBe(false);
    expect(passwordSchemaForRole("seller").safeParse("482915").success).toBe(true);
    expect(
      passwordSchemaForRole("manager").safeParse("Caja-Segura-2026").success,
    ).toBe(true);
  });

  it("las contraseñas temporales generadas cumplen siempre la política fuerte", () => {
    for (let i = 0; i < 50; i++) {
      const p = generateTemporaryPassword();
      expect(p).toHaveLength(16);
      expect(isStrongPassword(p), p.length + " caracteres").toBe(true);
      expect(generateTemporaryPasswordForRole("manager")).toHaveLength(16);
    }
  });

  it("las temporales de cajero son 6 dígitos no triviales", () => {
    for (let i = 0; i < 50; i++)
      expect(
        isNonTrivialCashierPassword(generateTemporaryPasswordForRole("seller")),
      ).toBe(true);
  });

  it("la contraseña temporal vence (sólo si debe cambiarse)", () => {
    const now = new Date("2026-12-18T12:00:00Z");
    const past = new Date("2026-12-17T12:00:00Z");
    expect(
      temporaryPasswordExpired({ mustChangePassword: true, passwordExpiresAt: past }, now),
    ).toBe(true);
    expect(
      temporaryPasswordExpired({ mustChangePassword: false, passwordExpiresAt: past }, now),
    ).toBe(false);
    expect(
      temporaryPasswordExpired({ mustChangePassword: true, passwordExpiresAt: null }, now),
    ).toBe(false);
  });

  it("la nueva contraseña debe ser distinta de la actual", () => {
    expect(isDifferentPassword("Caja-Segura-2026", "Caja-Segura-2026")).toBe(false);
    expect(isDifferentPassword("Caja-Segura-2026", "Caja-Segura-2027")).toBe(true);
  });
});

describe("auditoría de seguridad · bcrypt", () => {
  it("passwordHash usa coste 12 o más", async () => {
    const h = await passwordHash("Caja-Segura-2026");
    expect(bcryptjs.getRounds(h)).toBeGreaterThanOrEqual(12);
    expect(await bcryptjs.compare("Caja-Segura-2026", h)).toBe(true);
  });

  it("toda llamada a hash() de bcrypt en apps/api/src usa coste ≥ 12", () => {
    const calls = apiFiles.flatMap(({ file, text }) =>
      [...text.matchAll(/\bhash\([^()]*(?:\([^()]*\)[^()]*)*,\s*(\d+)\)/g)].map(
        (m) => ({ where: `${file}:${lineOf(text, m.index!)}`, cost: Number(m[1]) }),
      ),
    );
    expect(calls.length).toBeGreaterThanOrEqual(4);
    expect(calls.filter((c) => c.cost < 12)).toEqual([]);
  });
});

describe("auditoría de seguridad · secretos", () => {
  it("JWT_SECRET de menos de 32 caracteres se rechaza siempre", () => {
    expect(() => validateSecret("corto", false)).toThrow();
    expect(() => validateSecret(undefined, true)).toThrow();
  });

  it("en producción un JWT_SECRET repetido o secuencial se rechaza", () => {
    expect(() => validateSecret("a".repeat(40), true)).toThrow();
    expect(() =>
      validateSecret("abcdefghijklmnopqrstuvwxyz0123456789", true),
    ).toThrow();
  });

  it("un secreto aleatorio de 32 bytes se acepta en producción", () => {
    const secret = Buffer.from(
      Array.from({ length: 32 }, (_, i) => (i * 97 + 13) % 256),
    ).toString("base64");
    expect(validateSecret(secret, true)).toBe(secret);
  });

  it("el secreto de un equipo se guarda como hash y se compara en tiempo constante", () => {
    const stored = hashTerminalSecret("secreto-del-equipo");
    expect(stored).toMatch(/^[0-9a-f]{64}$/);
    expect(sameTerminalSecret("secreto-del-equipo", stored)).toBe(true);
    expect(sameTerminalSecret("otro", stored)).toBe(false);
    expect(sameTerminalSecret("secreto-del-equipo", "corto")).toBe(false);
    expect(api("security.ts")).toContain("timingSafeEqual(a, b)");
  });
});

// ── SQL crudo ───────────────────────────────────────────────────────────────
describe("auditoría de seguridad · SQL crudo", () => {
  it("ningún archivo de apps/api/src usa $queryRawUnsafe", () => {
    expect(
      apiFiles.filter((f) => f.text.includes("$queryRawUnsafe")).map((f) => f.file),
    ).toEqual([]);
  });

  it("ningún archivo de apps/api/src usa $executeRawUnsafe", () => {
    expect(
      apiFiles.filter((f) => f.text.includes("$executeRawUnsafe")).map((f) => f.file),
    ).toEqual([]);
  });

  it("$queryRaw/$executeRaw sólo como plantilla etiquetada o con Prisma.sql", () => {
    const bad = apiFiles.flatMap(({ file, text }) =>
      [...text.matchAll(/\$(?:queryRaw|executeRaw)\(\s*(?!Prisma\.sql`|sql`|Prisma\.join)/g)].map(
        (m) => `${file}:${lineOf(text, m.index!)}`,
      ),
    );
    // Se admite una variable que ya es un Prisma.Sql (se comprueba aparte).
    for (const where of bad) {
      const [file, line] = where.split(":");
      const text = api(file);
      const snippet = text.split("\n").slice(Number(line) - 1, Number(line) + 1).join(" ");
      expect(snippet, where).not.toMatch(/\$(?:queryRaw|executeRaw)\(\s*["'`]/);
    }
  });
});

// ── Registros (logs) ────────────────────────────────────────────────────────
// Devuelve la llamada console.error que empieza cerca de la línea indicada.
function consoleErrorNear(file: string, line: number) {
  const lines = api(file).split("\n");
  for (let i = Math.max(0, line - 4); i < Math.min(lines.length, line + 3); i++) {
    const col = lines[i].indexOf("console.error(");
    if (col < 0) continue;
    const text = lines.slice(i).join("\n").slice(col);
    let depth = 0;
    for (let j = "console.error".length; j < text.length; j++) {
      if (text[j] === "(") depth++;
      if (text[j] === ")" && --depth === 0)
        return { line: i + 1, call: text.slice(0, j + 1).replace(/\s+/g, " ") };
    }
  }
  return null;
}
// ¿Pasa el objeto de error completo (no sólo su mensaje o tipo)?
const passesRawError = (call: string) =>
  /[(,]\s*(?:error|e|err)\s*,?\s*\)$/.test(call);

const RAW_ERROR_LOGS: [string, number][] = [
  ["reports.ts", 2093],
  ["alerts.ts", 367],
  ["assistant.ts", 637],
  ["ai-usage.ts", 80],
  ["sales.ts", 2029],
];

describe("auditoría de seguridad · registros sin datos personales", () => {
  it("ninguna llamada a console.* recibe la petición, el usuario, el actor o el cuerpo completos", () => {
    const bad = apiFiles.flatMap(({ file, text }) =>
      [
        ...text.matchAll(
          /console\.(?:log|error|warn|info)\([^;]*?[(,]\s*(?:req|request|user|actor|body|data|payload)\s*[,)]/g,
        ),
      ].map((m) => `${file}:${lineOf(text, m.index!)}`),
    );
    expect(bad).toEqual([]);
  });

  it("el filtro de excepciones registra sólo tipo, código, ruta y stack (B7)", () => {
    const src = api("common.ts");
    const at = src.indexOf("const errorId = status === 500");
    const block = src.slice(at, at + 700);
    expect(block).toContain("JSON.stringify({");
    expect(block).not.toMatch(/message:|exception\.message|body/);
  });

  it("las cinco llamadas señaladas existen y hoy registran el objeto de error completo", () => {
    for (const [file, line] of RAW_ERROR_LOGS) {
      const found = consoleErrorNear(file, line);
      expect(found, `${file}:${line}`).not.toBeNull();
      expect(passesRawError(found!.call), found!.call).toBe(true);
    }
  });

  // HALLAZGO: console.error(error) vuelca el error completo; un error de Prisma
  // copia en su mensaje los datos de la consulta (nombres, teléfonos, cédulas),
  // lo mismo que B7 evitó en el filtro de excepciones (apps/api/src/reports.ts:2093).
  it.fails("HALLAZGO: reports.ts no registra el objeto de error completo al cortar una descarga", () => {
    expect(passesRawError(consoleErrorNear("reports.ts", 2093)!.call)).toBe(false);
  });
  // HALLAZGO: igual que el anterior, en la evaluación de alertas (apps/api/src/alerts.ts:367).
  it.fails("HALLAZGO: alerts.ts no registra el objeto de error completo al evaluar alertas", () => {
    expect(passesRawError(consoleErrorNear("alerts.ts", 367)!.call)).toBe(false);
  });
  // HALLAZGO: guarda el uso de IA y, si falla, vuelca el error de Prisma con
  // los datos del registro (apps/api/src/assistant.ts:637).
  it.fails("HALLAZGO: assistant.ts no registra el objeto de error completo al guardar el uso", () => {
    expect(passesRawError(consoleErrorNear("assistant.ts", 637)!.call)).toBe(false);
  });
  // HALLAZGO: mismo patrón en el registro de uso de IA (apps/api/src/ai-usage.ts:80).
  it.fails("HALLAZGO: ai-usage.ts no registra el objeto de error completo", () => {
    expect(passesRawError(consoleErrorNear("ai-usage.ts", 80)!.call)).toBe(false);
  });
  // HALLAZGO: la sincronización de ventas sin conexión vuelca el error
  // inesperado completo, con datos de la venta y del cliente
  // (apps/api/src/sales.ts:2029).
  it.fails("HALLAZGO: sales.ts no registra el objeto de error completo al sincronizar ventas", () => {
    expect(passesRawError(consoleErrorNear("sales.ts", 2029)!.call)).toBe(false);
  });
});

// ── Validación (zod) ────────────────────────────────────────────────────────
// Línea del primer `name: z.string()` después del manejador indicado.
function nameSchemaAfter(handler: string) {
  const src = api("admin.ts");
  const start = src.indexOf(handler);
  if (start < 0) return null;
  const rel = src.slice(start).search(/name: z\.string\(\)[^,\n]*/);
  if (rel < 0) return null;
  const at = start + rel;
  const text = /name: z\.string\(\)[^,\n]*/.exec(src.slice(at))![0];
  return { line: lineOf(src, at), text };
}

describe("auditoría de seguridad · límites de longitud en zod", () => {
  it("usuario: username ≤ 80 y contraseña ≤ 128 al crear y editar", () => {
    const src = api("admin.ts");
    const create = src.slice(src.indexOf('@Post("users")'), src.indexOf('@Patch("users/:id")'));
    const edit = src.slice(src.indexOf('@Patch("users/:id")'));
    for (const body of [create, edit.slice(0, 1500)]) {
      expect(body).toContain("username: z.string().trim().min(2).max(80)");
      expect(body).toMatch(/password: z\.string\(\)\.min\(1\)\.max\(128\)/);
    }
  });

  it("los tres esquemas de nombre señalados existen en admin.ts", () => {
    expect(nameSchemaAfter("async user(")?.line).toBe(1201);
    expect(nameSchemaAfter("async editUser(")?.line).toBe(1260);
    expect(nameSchemaAfter("async expenseCategory(")?.line).toBe(706);
  });

  // HALLAZGO: el nombre al crear un usuario no tiene longitud máxima
  // (z.string().min(2) sin .max) (apps/api/src/admin.ts:1201).
  it.fails("HALLAZGO: POST /users limita la longitud del nombre", () => {
    expect(nameSchemaAfter("async user(")!.text).toMatch(/\.max\(\d+\)/);
  });
  // HALLAZGO: el nombre al editar un usuario no tiene longitud máxima
  // (apps/api/src/admin.ts:1260).
  it.fails("HALLAZGO: PATCH /users/:id limita la longitud del nombre", () => {
    expect(nameSchemaAfter("async editUser(")!.text).toMatch(/\.max\(\d+\)/);
  });
  // HALLAZGO: el nombre de una categoría de gasto no tiene longitud máxima
  // (apps/api/src/admin.ts:706).
  it.fails("HALLAZGO: POST /expense-categories limita la longitud del nombre", () => {
    expect(nameSchemaAfter("async expenseCategory(")!.text).toMatch(/\.max\(\d+\)/);
  });
});

// ── Subida de archivos ──────────────────────────────────────────────────────
const interceptors = apiFiles.flatMap(({ file, text }) =>
  [...text.matchAll(/FileInterceptor\("file",\s*(\{[\s\S]*?\})\s*\),?\s*\)/g)].map(
    (m) => [`${file}:${lineOf(text, m.index!)}`, m[1]] as const,
  ),
);

describe("auditoría de seguridad · subida de archivos", () => {
  it("se localizan todas las llamadas a FileInterceptor", () => {
    const total = apiFiles.reduce(
      (n, f) => n + (f.text.match(/FileInterceptor\("/g)?.length ?? 0),
      0,
    );
    expect(interceptors.length).toBe(total);
    expect(total).toBeGreaterThanOrEqual(7);
  });

  it.each(interceptors)("%s limita el tamaño del archivo", (_where, options) => {
    expect(options).toMatch(/limits:\s*\{[^}]*fileSize:/);
  });

  it("la importación de productos (catalog.ts:598) limita a 5 MB y valida el ZIP antes de abrirlo", () => {
    const src = api("catalog.ts");
    expect(src.split("\n")[597]).toContain(
      'FileInterceptor("file", { limits: { fileSize: 5 * 1024 * 1024 } })',
    );
    const body = src.slice(src.indexOf('@Post("products/import")'));
    expect(body.indexOf("assertSafeXlsx(file.buffer)")).toBeLessThan(
      body.indexOf("workbook.xlsx.load"),
    );
  });
});
