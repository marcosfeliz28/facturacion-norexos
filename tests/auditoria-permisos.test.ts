// Auditoría de permisos: matriz ruta → permiso construida por reflexión sobre
// los metadatos de Nest de todos los controladores de apps/api/src, y
// comprobación de esa matriz con el AuthGuard real para cada rol de
// packages/shared. Sin instantáneas: cada expectativa está escrita a mano.
import { readFileSync, readdirSync, statSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { createAppModule } from "../apps/api/src/app";
import { AuthGuard } from "../apps/api/src/common";
import {
  can,
  permissions as rolePermissions,
} from "../packages/shared/src/index";

const requireApi = createRequire(
  new URL("../apps/api/package.json", import.meta.url),
);
requireApi("reflect-metadata");
const { RequestMethod } = requireApi("@nestjs/common");
const { Reflector, APP_GUARD } = requireApi("@nestjs/core");
const reflector = new Reflector();

const appModule = createAppModule(
  "clave-de-prueba-local-de-al-menos-32-caracteres",
);
const controllers: any[] = Reflect.getMetadata("controllers", appModule);

type Route = {
  key: string;
  method: string;
  path: string;
  controller: any;
  handlerName: string;
  handler: any;
  permission: string | undefined;
  isPublic: boolean;
  terminal: boolean;
  guards: string[];
};

const normalize = (...parts: unknown[]) =>
  "/" +
  parts
    .map((p) => String(p ?? ""))
    .join("/")
    .split("/")
    .filter(Boolean)
    .join("/");

const routes: Route[] = controllers.flatMap((controller) =>
  Object.getOwnPropertyNames(controller.prototype).flatMap((handlerName) => {
    const handler = controller.prototype[handlerName];
    if (typeof handler !== "function") return [];
    const methodId = Reflect.getMetadata("method", handler);
    if (methodId === undefined) return [];
    const prefix = Reflect.getMetadata("path", controller) ?? "";
    const rawPath = Reflect.getMetadata("path", handler) ?? "";
    const paths = Array.isArray(rawPath) ? rawPath : [rawPath];
    const targets = [handler, controller];
    const guards = [
      ...(Reflect.getMetadata("__guards__", controller) ?? []),
      ...(Reflect.getMetadata("__guards__", handler) ?? []),
    ].map((g: any) => g?.name ?? String(g));
    return paths.map((p: string) => {
      const method = RequestMethod[methodId] as string;
      const path = normalize(prefix, p);
      return {
        key: `${method} ${path}`,
        method,
        path,
        controller,
        handlerName,
        handler,
        permission: reflector.getAllAndOverride("permission", targets),
        isPublic: !!reflector.getAllAndOverride("public", targets),
        terminal: !!reflector.getAllAndOverride("terminal", targets),
        guards,
      };
    });
  }),
);
const byKey = new Map(routes.map((r) => [r.key, r]));
const route = (key: string) => {
  const found = byKey.get(key);
  if (!found) throw new Error("Ruta no encontrada en la matriz: " + key);
  return found;
};
const WRITE = new Set(["POST", "PUT", "PATCH", "DELETE"]);
const isWrite = (r: Route) => WRITE.has(r.method);

// ── Controladores declarados en el código fuente ────────────────────────────
function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((n) => {
    const p = join(dir, n);
    if (statSync(p).isDirectory()) return sourceFiles(p);
    return n.endsWith(".ts") && !n.endsWith(".test.ts") ? [p] : [];
  });
}
const apiSrc = join(process.cwd(), "apps", "api", "src");
const sourceControllers = sourceFiles(apiSrc).flatMap((file) => {
  const text = readFileSync(file, "utf8");
  return [
    ...text.matchAll(
      /@Controller\([^)]*\)(?:\s*@\w+\([^)]*\))*\s*export class (\w+)/g,
    ),
  ].map((m) => m[1]);
});

// ── Listas explícitas de la auditoría ───────────────────────────────────────
const PUBLIC_ROUTES = [
  "GET /health/live",
  "GET /health",
  "GET /health/ready",
  "POST /auth/login",
  "POST /auth/change-password",
  "POST /auth/refresh",
  "GET /public/catalog",
  "GET /public/catalog/storefront",
  "GET /public/catalog/:slug",
  "GET /public/stock-alerts/status",
  "POST /public/stock-alerts",
  "GET /public/stock-alerts/confirm/:token",
  "POST /public/stock-alerts/confirm/:token",
  "GET /public/stock-alerts/unsubscribe/:token",
  "POST /public/stock-alerts/unsubscribe/:token",
  "GET /backups/google/callback",
  "POST /public/accounts/register",
  "POST /public/accounts/verify",
  "POST /public/accounts/login",
  "GET /public/accounts/me",
  "POST /public/accounts/logout",
  "POST /public/accounts/forgot",
  "POST /public/accounts/reset",
  "DELETE /public/accounts/me",
];
// Escrituras públicas conocidas: inicio de sesión y renovación del personal,
// avisos de existencia y cuentas de clientes del catálogo público.
const PUBLIC_WRITE_ROUTES = [
  "POST /auth/login",
  "POST /auth/change-password",
  "POST /auth/refresh",
  "POST /public/stock-alerts",
  "POST /public/stock-alerts/confirm/:token",
  "POST /public/stock-alerts/unsubscribe/:token",
  "POST /public/accounts/register",
  "POST /public/accounts/verify",
  "POST /public/accounts/login",
  "POST /public/accounts/logout",
  "POST /public/accounts/forgot",
  "POST /public/accounts/reset",
  "DELETE /public/accounts/me",
];
// «authenticated»: sólo exige sesión; la autorización por recurso se hace
// dentro del controlador.
const AUTHENTICATED_ONLY = [
  "POST /terminals/register",
  "POST /terminals/:id/approve-with-pin",
  "POST /terminals/:id/rename",
  "GET /terminals/current",
  "POST /auth/password",
  "POST /auth/logout",
  "GET /auth/me",
  "POST /auth/pin",
  "POST /payments/:id/proof",
  "GET /payments/:id/proof",
  "GET /assistant/status",
  "POST /assistant/ask",
];
const ROLES = [
  "admin",
  "manager",
  "seller",
  "warehouse",
  "gv",
  "gerente_gv",
] as const;

// ── Matriz global ───────────────────────────────────────────────────────────
describe("auditoría de permisos · matriz de rutas por reflexión", () => {
  it("todos los controladores con @Controller del código están registrados en la app", () => {
    expect(sourceControllers.length).toBe(31);
    expect(controllers.map((c) => c.name).sort()).toEqual(
      [...sourceControllers].sort(),
    );
  });

  it("el AuthGuard está registrado como guardia global (APP_GUARD)", () => {
    const providers: any[] = Reflect.getMetadata("providers", appModule);
    expect(
      providers.some(
        (p) => p?.provide === APP_GUARD && p.useClass === AuthGuard,
      ),
    ).toBe(true);
  });

  it("la matriz contiene más de 200 rutas", () => {
    expect(routes.length).toBeGreaterThan(200);
  });

  it("no hay dos rutas con el mismo método y la misma ruta", () => {
    const seen = new Map<string, number>();
    for (const r of routes) seen.set(r.key, (seen.get(r.key) ?? 0) + 1);
    expect([...seen].filter(([, n]) => n > 1).map(([k]) => k)).toEqual([]);
  });

  it("denegar por defecto: toda ruta es pública a propósito o declara un permiso", () => {
    expect(
      routes.filter((r) => !r.isPublic && !r.permission).map((r) => r.key),
    ).toEqual([]);
  });

  it("ninguna ruta es pública y a la vez declara un permiso (ambigüedad)", () => {
    expect(
      routes.filter((r) => r.isPublic && r.permission).map((r) => r.key),
    ).toEqual([]);
  });

  it.each(controllers.map((c) => [c.name, c] as const))(
    "controlador %s: cada ruta es pública o declara permiso",
    (_name, controller) => {
      const own = routes.filter((r) => r.controller === controller);
      expect(own.length).toBeGreaterThan(0);
      for (const r of own)
        expect(r.isPublic || typeof r.permission === "string", r.key).toBe(
          true,
        );
    },
  );

  it("las rutas públicas son exactamente las de la lista de la auditoría", () => {
    expect(
      routes
        .filter((r) => r.isPublic)
        .map((r) => r.key)
        .sort(),
    ).toEqual([...PUBLIC_ROUTES].sort());
  });

  it("ninguna escritura (POST/PUT/PATCH/DELETE) es pública salvo las conocidas", () => {
    expect(
      routes
        .filter((r) => r.isPublic && isWrite(r))
        .map((r) => r.key)
        .sort(),
    ).toEqual([...PUBLIC_WRITE_ROUTES].sort());
  });

  it("toda ruta pública bajo /public lleva un guardia propio (límite de peticiones)", () => {
    const sinGuardia = routes
      .filter((r) => r.isPublic && r.path.startsWith("/public/"))
      .filter((r) => r.guards.length === 0)
      .map((r) => r.key);
    expect(sinGuardia).toEqual([]);
    expect(route("GET /public/catalog").guards).toContain(
      "PublicRateLimitGuard",
    );
    expect(route("POST /public/stock-alerts").guards).toContain(
      "StockAlertsGuard",
    );
    expect(route("POST /public/accounts/login").guards).toContain(
      "StoreAccountsGuard",
    );
  });

  it("las rutas públicas fuera de /public son sólo salud, auth y la vuelta de Google", () => {
    const otras = routes
      .filter((r) => r.isPublic && !r.path.startsWith("/public/"))
      .map((r) => r.path.split("/")[1]);
    expect([...new Set(otras)].sort()).toEqual(["auth", "backups", "health"]);
  });

  it("la vuelta de Google (pública) valida el estado con la cookie del flujo", () => {
    const src = readFileSync(join(apiSrc, "drive-backup.ts"), "utf8");
    expect(src).toMatch(/callback\(query, req\.cookies\?\.\[COOKIE\]\)/);
  });

  it("las rutas «authenticated» (control dentro del controlador) son las de la lista", () => {
    expect(
      routes
        .filter((r) => r.permission === "authenticated")
        .map((r) => r.key)
        .sort(),
    ).toEqual([...AUTHENTICATED_ONLY].sort());
  });

  it("todo permiso usado por una ruta existe en algún rol o es especial (*, authenticated, inventory:import)", () => {
    const granted = new Set(Object.values(rolePermissions).flat());
    const special = new Set(["*", "authenticated", "inventory:import"]);
    const unknown = [
      ...new Set(routes.map((r) => r.permission).filter(Boolean) as string[]),
    ].filter((p) => !granted.has(p) && !special.has(p));
    expect(unknown).toEqual([]);
  });

  it("inventory:import no lo tiene ningún rol salvo admin (por *)", () => {
    for (const role of ROLES)
      expect(can(rolePermissions[role], "inventory:import"), role).toBe(
        role === "admin",
      );
  });

  it("los roles de packages/shared son exactamente los seis auditados y sólo admin tiene «*»", () => {
    expect(Object.keys(rolePermissions).sort()).toEqual([...ROLES].sort());
    expect(rolePermissions.admin).toEqual(["*"]);
    for (const role of ROLES.filter((r) => r !== "admin"))
      expect(rolePermissions[role], role).not.toContain("*");
  });

  it("escrituras con permiso de sólo lectura: únicamente el documento de recepción, con control interno", () => {
    const readOnlyWrites = routes
      .filter((r) => isWrite(r) && r.permission?.endsWith(":read"))
      .map((r) => r.key);
    expect(readOnlyWrites).toEqual(["PATCH /goods-receipts/:id/document"]);
    const src = readFileSync(join(apiSrc, "inventory.ts"), "utf8");
    const body = src.slice(src.indexOf("async receiptDocument("));
    expect(body.slice(0, 400)).toContain("receiptAccess(actor)");
  });

  it("toda ruta que exige equipo registrado es una escritura", () => {
    expect(
      routes.filter((r) => r.terminal && !isWrite(r)).map((r) => r.key),
    ).toEqual([]);
  });

  it("ninguna ruta pública exige equipo registrado", () => {
    expect(
      routes.filter((r) => r.isPublic && r.terminal).map((r) => r.key),
    ).toEqual([]);
  });
});

// ── Permisos de rutas sensibles ─────────────────────────────────────────────
describe("auditoría de permisos · rutas sensibles exigen el permiso correcto", () => {
  it.each([
    // Anulaciones y aprobaciones
    ["POST /void-requests/:id/approve", "*", true],
    ["POST /void-requests/:id/reject", "*", false],
    ["POST /sales/:id/void", "*", true],
    ["POST /sales/:id/void-requests", "sale:write", true],
    ["POST /void-requests/:id/cancel", "sale:write", false],
    ["POST /payments/:id/verify", "*", true],
    ["POST /payments/:id/reject", "*", true],
    ["POST /returns", "sale:manage", true],
    ["POST /terminals/:id/approve", "sale:manage", false],
    ["POST /terminals/:id/revoke", "sale:manage", false],
    ["POST /inventory/counts/:id/apply", "sale:manage", true],
    ["POST /gv/payments/:id/review", "gv:verify", false],
    // Caja
    ["POST /cash-sessions/open", "cash:write", true],
    ["POST /cash-sessions/:id/close", "cash:write", true],
    ["POST /cash-sessions/:id/movements", "cash:write", true],
    ["POST /cash-sessions/:id/transfer", "cash:write", true],
    ["POST /cash-sessions/:id/descuadre", "*", false],
    ["POST /cash-sessions/:id/correct-batch", "sale:manage", false],
    // Configuración y usuarios
    ["PUT /settings", "*", false],
    ["POST /settings/logo", "*", false],
    ["GET /users", "*", false],
    ["POST /users", "*", false],
    ["PATCH /users/:id", "*", false],
    ["POST /users/:id/reset-password", "*", false],
    ["GET /roles", "*", false],
    ["PUT /roles/:id", "*", false],
    ["GET /audit-log", "*", false],
    ["PUT /alert-rules", "*", false],
    ["POST /backups/run", "*", false],
    ["POST /notifications/telegram/test", "*", false],
    ["GET /ai/usage", "*", false],
    ["POST /incentives/close", "*", false],
    // Inventario
    ["POST /inventory-import/apply", "inventory:import", true],
    ["POST /inventory-import/casa/apply", "inventory:import", true],
    ["POST /inventory/adjustments", "inventory:write", true],
    ["POST /inventory/transfers", "*", true],
    // Ventas y datos
    ["POST /sales", "sale:write", true],
    ["POST /sales/sync", "sale:write", true],
    ["POST /customers/:id/anonymize", "customers:erase", false],
    ["GET /inventory/without-cost", "profit:read", false],
  ] as const)(
    "%s exige «%s» (equipo registrado: %s)",
    (key, permission, terminal) => {
      const r = route(key);
      expect(r.isPublic).toBe(false);
      expect(r.permission).toBe(permission);
      expect(r.terminal).toBe(terminal);
    },
  );
});

// ── AuthGuard real con metadatos reales, por rol ────────────────────────────
const USER_ID = "8f2b1c1e-5c1a-4a43-9d37-3a5b0c1d2e3f";
const SESSION_ID = "0b6c9a8e-1f2d-4e3c-8b7a-6d5e4f3a2b1c";
const TERMINAL_ID = "5d4c3b2a-1f0e-4d9c-8b7a-6f5e4d3c2b1a";

type Opts = {
  role?: string;
  permissions?: string[];
  terminal?:
    "none" | "approved" | "pending" | "noSecret" | "revoked" | "otherBranch";
  user?: Record<string, unknown>;
  sessionUserId?: string;
  payload?: Record<string, unknown>;
  token?: string | null;
};
function harness(target: { handler: any; controller: any }, opts: Opts = {}) {
  const calls = { db: 0 };
  const role = opts.role ?? "admin";
  const user = {
    id: USER_ID,
    active: true,
    mustChangePassword: false,
    authVersion: 1,
    branchId: "main",
    name: "Persona",
    email: "persona@example.test",
    passwordHash: "hash-de-prueba",
    pinHash: "pin-de-prueba",
    role: {
      name: role,
      permissions: opts.permissions ?? rolePermissions[role] ?? [],
    },
    ...(opts.user ?? {}),
  };
  const terminalMode = opts.terminal ?? "approved";
  const db: any = {
    user: {
      findUnique: async () => {
        calls.db++;
        return user;
      },
    },
    settings: { findUnique: async () => null },
    authSession: {
      updateMany: async () => ({ count: 1 }),
      findUnique: async () => ({
        id: SESSION_ID,
        userId: opts.sessionUserId ?? USER_ID,
        terminalId: terminalMode === "none" ? null : TERMINAL_ID,
        lastActivityAt: new Date(),
      }),
    },
    terminal: {
      findUnique: async () => ({
        id: TERMINAL_ID,
        branchId: terminalMode === "otherBranch" ? "otra" : "main",
        revokedAt: terminalMode === "revoked" ? new Date() : null,
        approvedAt: terminalMode === "pending" ? null : new Date(),
        secretHash: terminalMode === "noSecret" ? null : "hash",
        lastUserId: USER_ID,
        lastActivityAt: new Date(),
      }),
      update: async () => ({}),
    },
  };
  const req: any = {
    headers:
      opts.token === null
        ? {}
        : { authorization: "Bearer " + (opts.token ?? "token") },
  };
  const ctx: any = {
    getHandler: () => target.handler,
    getClass: () => target.controller,
    switchToHttp: () => ({ getRequest: () => req }),
  };
  const verify = () => ({
    sub: USER_ID,
    type: "access",
    version: 1,
    sid: SESSION_ID,
    ...(opts.payload ?? {}),
  });
  const guard = new AuthGuard(db, { verify } as any, reflector);
  return { run: () => guard.canActivate(ctx), req, calls };
}

// Permitido (true) o denegado (false) para cada rol, escrito a mano.
// Orden de columnas: admin, manager, seller, warehouse, gv, gerente_gv.
const ACCESS: [string, boolean[]][] = [
  [
    "POST /void-requests/:id/approve",
    [true, false, false, false, false, false],
  ],
  ["POST /void-requests/:id/reject", [true, false, false, false, false, false]],
  ["POST /sales/:id/void", [true, false, false, false, false, false]],
  ["POST /sales/:id/void-requests", [true, true, true, false, false, false]],
  ["POST /payments/:id/verify", [true, false, false, false, false, false]],
  ["GET /settings", [true, true, true, true, false, false]],
  ["PUT /settings", [true, false, false, false, false, false]],
  ["GET /roles", [true, false, false, false, false, false]],
  ["GET /users", [true, false, false, false, false, false]],
  ["POST /users", [true, false, false, false, false, false]],
  ["GET /audit-log", [true, false, false, false, false, false]],
  ["GET /alert-rules", [true, false, false, false, false, false]],
  ["POST /inventory-import/apply", [true, false, false, false, false, false]],
  ["POST /inventory/adjustments", [true, true, false, true, false, false]],
  ["POST /sales", [true, true, true, false, false, false]],
  ["POST /cash-sessions/open", [true, true, true, false, false, false]],
  ["POST /cash-sessions/:id/close", [true, true, true, false, false, false]],
  [
    "POST /cash-sessions/:id/correct-batch",
    [true, true, false, false, false, false],
  ],
  ["GET /reports/:name", [true, true, false, false, false, false]],
  ["POST /terminals/:id/approve", [true, true, false, false, false, false]],
  ["POST /gv/payments/:id/review", [true, true, false, false, false, true]],
  ["POST /gv/payments", [true, true, false, false, true, false]],
];
const ACCESS_CASES = ACCESS.flatMap(([key, allowed]) =>
  ROLES.map(
    (role, i) => [role, allowed[i] ? "puede" : "no puede", key] as const,
  ),
);

describe("auditoría de permisos · AuthGuard real por rol y ruta sensible", () => {
  it("la tabla cubre las 22 rutas sensibles para los 6 roles", () => {
    expect(ACCESS_CASES.length).toBe(22 * 6);
  });

  it.each(ACCESS_CASES)("%s %s acceder a %s", async (role, verdict, key) => {
    const { run, req } = harness(route(key), { role });
    if (verdict === "puede") {
      await expect(run()).resolves.toBe(true);
      expect(req.actor.role).toBe(role);
    } else {
      await expect(run()).rejects.toMatchObject({ status: 403 });
    }
  });
});

describe("auditoría de permisos · AuthGuard con contexto simulado", () => {
  it("ruta pública: deja pasar sin token y sin consultar la base", async () => {
    const h = harness(route("POST /auth/login"), { token: null });
    await expect(h.run()).resolves.toBe(true);
    expect(h.calls.db).toBe(0);
    expect(h.req.actor).toBeUndefined();
  });

  it("ruta protegida sin token: 401", async () => {
    await expect(
      harness(route("GET /auth/me"), { token: null }).run(),
    ).rejects.toMatchObject({ status: 401 });
  });

  it("denegar por defecto: un manejador sin @Permit ni @Public se niega incluso a admin", async () => {
    class SinDecorar {
      accion() {}
    }
    const h = harness(
      { handler: SinDecorar.prototype.accion, controller: SinDecorar },
      { role: "admin" },
    );
    await expect(h.run()).rejects.toMatchObject({ status: 403 });
  });

  it("«authenticated» deja pasar a cualquier rol con sesión válida (gv incluido)", async () => {
    for (const role of ROLES)
      await expect(
        harness(route("GET /auth/me"), { role }).run(),
      ).resolves.toBe(true);
  });

  it("rol personalizado con «*» pasa rutas de administración", async () => {
    await expect(
      harness(route("PUT /settings"), {
        role: "dueña",
        permissions: ["*"],
      }).run(),
    ).resolves.toBe(true);
  });

  it("rol personalizado sin permisos no pasa ni rutas de lectura", async () => {
    await expect(
      harness(route("GET /products"), { role: "vacío", permissions: [] }).run(),
    ).rejects.toMatchObject({ status: 403 });
  });

  it("ruta con equipo: sin equipo en la sesión → 403 TERMINAL_REQUIRED", async () => {
    await expect(
      harness(route("POST /sales"), { role: "seller", terminal: "none" }).run(),
    ).rejects.toMatchObject({
      status: 403,
      response: { code: "TERMINAL_REQUIRED" },
    });
  });

  it("ruta con equipo: equipo sin aprobar → 403 TERMINAL_PENDING", async () => {
    await expect(
      harness(route("POST /cash-sessions/:id/close"), {
        role: "seller",
        terminal: "pending",
      }).run(),
    ).rejects.toMatchObject({
      status: 403,
      response: { code: "TERMINAL_PENDING" },
    });
  });

  it("ruta con equipo: equipo sin secreto (anterior a la ronda 4) → 403 TERMINAL_PENDING", async () => {
    await expect(
      harness(route("POST /sales"), {
        role: "seller",
        terminal: "noSecret",
      }).run(),
    ).rejects.toMatchObject({
      status: 403,
      response: { code: "TERMINAL_PENDING" },
    });
  });

  it("el permiso se comprueba antes que el equipo: warehouse sin equipo en POST /sales → 403 sin código de equipo", async () => {
    const err: any = await harness(route("POST /sales"), {
      role: "warehouse",
      terminal: "none",
    })
      .run()
      .catch((e) => e);
    expect(err.status).toBe(403);
    expect(err.response?.code).toBeUndefined();
  });

  it("ruta sin equipo: una sesión sin equipo sí pasa (GET /reports/:name para manager)", async () => {
    await expect(
      harness(route("GET /reports/:name"), {
        role: "manager",
        terminal: "none",
      }).run(),
    ).resolves.toBe(true);
  });

  it("equipo revocado → 401 aunque la ruta no exija equipo", async () => {
    await expect(
      harness(route("GET /auth/me"), { terminal: "revoked" }).run(),
    ).rejects.toMatchObject({ status: 401 });
  });

  it("equipo de otra sucursal → 401", async () => {
    await expect(
      harness(route("GET /auth/me"), { terminal: "otherBranch" }).run(),
    ).rejects.toMatchObject({ status: 401 });
  });

  it("un token de renovación usado como acceso → 401", async () => {
    await expect(
      harness(route("GET /auth/me"), { payload: { type: "refresh" } }).run(),
    ).rejects.toMatchObject({ status: 401 });
  });

  it("versión de credenciales distinta (contraseña cambiada) → 401", async () => {
    await expect(
      harness(route("GET /auth/me"), { payload: { version: 2 } }).run(),
    ).rejects.toMatchObject({ status: 401 });
  });

  it("token sin sid → 401", async () => {
    await expect(
      harness(route("GET /auth/me"), { payload: { sid: undefined } }).run(),
    ).rejects.toMatchObject({ status: 401 });
  });

  it("usuario que debe cambiar la contraseña → 401", async () => {
    await expect(
      harness(route("GET /auth/me"), {
        user: { mustChangePassword: true },
      }).run(),
    ).rejects.toMatchObject({ status: 401 });
  });

  it("usuario inactivo → 401", async () => {
    await expect(
      harness(route("GET /auth/me"), { user: { active: false } }).run(),
    ).rejects.toMatchObject({ status: 401 });
  });

  it("sesión de otro usuario → 401", async () => {
    await expect(
      harness(route("GET /auth/me"), { sessionUserId: "otro-usuario" }).run(),
    ).rejects.toMatchObject({ status: 401 });
  });

  it("el actor de la petición no lleva hashes de contraseña ni de PIN", async () => {
    const h = harness(route("GET /auth/me"), { role: "manager" });
    await expect(h.run()).resolves.toBe(true);
    expect(h.req.actor).not.toHaveProperty("passwordHash");
    expect(h.req.actor).not.toHaveProperty("pinHash");
    expect(h.req.actor).toMatchObject({
      id: USER_ID,
      sessionId: SESSION_ID,
      terminalId: TERMINAL_ID,
      terminalApproved: true,
      permissions: rolePermissions.manager,
    });
  });
});
