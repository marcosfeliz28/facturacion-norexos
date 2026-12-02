import { describe, expect, it } from "vitest";
import { AuthGuard } from "../apps/api/src/common";

// Prueba de carga con un año de historial: el pool de Prisma se agotaba
// (P2024) y el guard convertía ese fallo de la base en un 401 «Inicia sesión»:
// la web intentaba renovar la sesión y las cajeras veían errores de sesión
// falsos. Un fallo de la base debe ser 503 (la web lo trata como «sin
// conexión» y reintenta); 401 sólo para token o sesión inválidos.

const USER_ID = "8f2b1c1e-5c1a-4a43-9d37-3a5b0c1d2e3f";
const SESSION_ID = "0b6c9a8e-1f2d-4e3c-8b7a-6d5e4f3a2b1c";

function prismaError(code: string, name = "PrismaClientKnownRequestError") {
  return Object.assign(new Error("Prisma " + code), { code, name });
}

function context(token = "token") {
  const req: any = { headers: { authorization: "Bearer " + token } };
  return {
    req,
    ctx: {
      getHandler: () => undefined,
      getClass: () => undefined,
      switchToHttp: () => ({ getRequest: () => req }),
    } as any,
  };
}

function guard(db: any, verify: () => any = () => payload()) {
  return new AuthGuard(
    db,
    { verify } as any,
    {
      getAllAndOverride: (key: string) =>
        key === "permission" ? "authenticated" : undefined,
    } as any,
  );
}

const payload = () => ({
  sub: USER_ID,
  type: "access",
  version: 1,
  sid: SESSION_ID,
});

function database(overrides: Record<string, any> = {}) {
  const user = {
    id: USER_ID,
    active: true,
    mustChangePassword: false,
    authVersion: 1,
    branchId: "main",
    name: "Cajera",
    email: "cajera@example.test",
    role: { name: "seller", permissions: ["sale:write"] },
  };
  return {
    user: { findUnique: async () => user },
    settings: { findUnique: async () => null },
    authSession: {
      updateMany: async () => ({ count: 1 }),
      findUnique: async () => ({
        id: SESSION_ID,
        userId: USER_ID,
        terminalId: null,
        lastActivityAt: new Date(),
      }),
    },
    terminal: { findUnique: async () => null, update: async () => ({}) },
    ...overrides,
  };
}

const failing = (error: unknown) => async () => {
  throw error;
};

describe("AuthGuard · fallos de la base no cierran la sesión", () => {
  for (const [label, error] of [
    ["pool agotado (P2024)", prismaError("P2024")],
    ["transacción vencida (P2028)", prismaError("P2028")],
    ["servidor inalcanzable (P1001)", prismaError("P1001")],
    ["servidor sin respuesta (P1002)", prismaError("P1002")],
    ["conexión cerrada (P1017)", prismaError("P1017")],
    [
      "sin conexión al iniciar",
      Object.assign(new Error("Can't reach database server"), {
        name: "PrismaClientInitializationError",
        errorCode: "P1001",
      }),
    ],
    [
      "error desconocido de la base",
      Object.assign(new Error("canceling statement due to statement timeout"), {
        name: "PrismaClientUnknownRequestError",
      }),
    ],
  ] as const) {
    it(`${label} → 503, no 401`, async () => {
      for (const where of ["user", "settings", "authSession"] as const) {
        const db: any = database();
        if (where === "authSession") {
          db.authSession.findUnique = failing(error);
          db.authSession.updateMany = failing(error);
        } else db[where].findUnique = failing(error);
        const { ctx } = context();
        await expect(guard(db).canActivate(ctx)).rejects.toMatchObject({
          status: 503,
          response: { code: "DB_UNAVAILABLE" },
        });
      }
    });
  }

  it("token inválido, sesión inexistente o usuario inactivo siguen siendo 401", async () => {
    const cases: [any, () => any][] = [
      [
        database(),
        () => {
          throw Object.assign(new Error("jwt expired"), {
            name: "TokenExpiredError",
          });
        },
      ],
      [database(), () => ({ ...payload(), type: "refresh" })],
      [
        database({
          user: { findUnique: async () => null },
        }),
        payload,
      ],
      [
        database({
          authSession: {
            updateMany: async () => ({ count: 0 }),
            findUnique: async () => null,
          },
        }),
        payload,
      ],
      // Un error de datos (no de disponibilidad) no se disfraza de 503.
      [
        database({ user: { findUnique: failing(prismaError("P2025")) } }),
        payload,
      ],
    ];
    for (const [db, verify] of cases) {
      const { ctx } = context();
      await expect(guard(db, verify).canActivate(ctx)).rejects.toMatchObject({
        status: 401,
        response: "Inicia sesión para continuar.",
      });
    }
  });

  it("con la base sana deja pasar y fija el actor", async () => {
    const { ctx, req } = context();
    await expect(guard(database()).canActivate(ctx)).resolves.toBe(true);
    expect(req.actor).toMatchObject({ id: USER_ID, sessionId: SESSION_ID });
  });
});

// Cada petición escribía AuthSession y Terminal (UPDATE por petición, filas
// calientes bajo carga). Ahora como mucho una vez por minuto, con el mismo
// minuto de margen al comprobar la inactividad (apps/api/src/session-activity.ts).
describe("AuthGuard · actividad de sesión y equipo como mucho una vez por minuto", () => {
  const TERMINAL_ID = "5d4c3b2a-1f0e-4d9c-8b7a-6f5e4d3c2b1a";
  function tracked(opts: {
    idleMs: number;
    timeoutMinutes?: number;
    terminalIdleMs?: number;
    terminalUser?: string;
    // Decisión 6 (20-nov): el plazo depende del rol. Estas pruebas miden el
    // mecanismo con un rol que usa el ajuste general (almacén).
    permissions?: string[];
  }) {
    const writes = { session: 0, terminal: 0 };
    const db = database({
      user: {
        findUnique: async () => ({
          id: USER_ID,
          active: true,
          mustChangePassword: false,
          authVersion: 1,
          branchId: "main",
          name: "Persona",
          email: "persona@example.test",
          role: {
            name: "custom",
            permissions: opts.permissions ?? [
              "catalog:read",
              "inventory:write",
            ],
          },
        }),
      },
      settings: {
        findUnique: async () =>
          opts.timeoutMinutes
            ? { data: { sessionTimeoutMinutes: opts.timeoutMinutes } }
            : null,
      },
      authSession: {
        findUnique: async () => ({
          id: SESSION_ID,
          userId: USER_ID,
          terminalId: opts.terminalIdleMs === undefined ? null : TERMINAL_ID,
          lastActivityAt: new Date(Date.now() - opts.idleMs),
        }),
        updateMany: async ({ where }: any) => {
          writes.session++;
          // La escritura conserva la condición de vigencia de la sesión.
          expect(where).toMatchObject({ id: SESSION_ID, userId: USER_ID });
          expect(where.lastActivityAt.gte).toBeInstanceOf(Date);
          return { count: 1 };
        },
      },
      terminal: {
        findUnique: async () => ({
          id: TERMINAL_ID,
          branchId: "main",
          revokedAt: null,
          approvedAt: new Date(),
          secretHash: "x",
          lastUserId: opts.terminalUser ?? USER_ID,
          lastActivityAt: new Date(Date.now() - (opts.terminalIdleMs ?? 0)),
        }),
        update: async () => {
          writes.terminal++;
          return {};
        },
      },
    });
    return { db, writes };
  }
  const run = (db: any) => guard(db).canActivate(context().ctx);

  it("no escribe la sesión ni el equipo si la última escritura tiene menos de un minuto", async () => {
    for (const idleMs of [0, 1_000, 59_000]) {
      const { db, writes } = tracked({ idleMs, terminalIdleMs: idleMs });
      await expect(run(db)).resolves.toBe(true);
      expect(writes).toEqual({ session: 0, terminal: 0 });
    }
  });

  it("escribe la sesión y el equipo pasado un minuto", async () => {
    const { db, writes } = tracked({ idleMs: 61_000, terminalIdleMs: 61_000 });
    await expect(run(db)).resolves.toBe(true);
    expect(writes).toEqual({ session: 1, terminal: 1 });
  });

  it("si cambia la persona del equipo lo anota en seguida", async () => {
    const { db, writes } = tracked({
      idleMs: 1_000,
      terminalIdleMs: 1_000,
      terminalUser: "otra-persona",
    });
    await expect(run(db)).resolves.toBe(true);
    expect(writes.terminal).toBe(1);
  });

  it("concede el minuto de margen y caduca después (plazo de 30 min)", async () => {
    // Actividad guardada con hasta un minuto de retraso: la sesión no muere
    // antes de lo que vería la web.
    const inGrace = tracked({ idleMs: 30 * 60_000 + 30_000 });
    await expect(run(inGrace.db)).resolves.toBe(true);
    expect(inGrace.writes.session).toBe(1);
    const expired = tracked({ idleMs: 31 * 60_000 + 1_000 });
    await expect(run(expired.db)).rejects.toMatchObject({ status: 401 });
    expect(expired.writes.session).toBe(0);
  });

  it("decisión 6: la cajera vence a las 2 horas (120 min) aunque el ajuste diga otra cosa", async () => {
    const seller = ["sale:write", "cash:write"];
    const ok = tracked({
      idleMs: 119 * 60_000,
      timeoutMinutes: 1,
      permissions: seller,
    });
    await expect(run(ok.db)).resolves.toBe(true);
    const expired = tracked({
      idleMs: 121 * 60_000 + 1_000,
      timeoutMinutes: 480,
      permissions: seller,
    });
    await expect(run(expired.db)).rejects.toMatchObject({ status: 401 });
  });

  it("decisión 6: gerencia y dueña no vencen por inactividad (hasta la vida del token de 7 días)", async () => {
    for (const permissions of [["*"], ["sale:write", "sale:manage"]]) {
      const idle = tracked({
        idleMs: 3 * 24 * 3600_000,
        timeoutMinutes: 1,
        permissions,
      });
      await expect(run(idle.db)).resolves.toBe(true);
    }
  });

  it("con plazos cortos (1 min) escribe en cada petición y caduca exacto", async () => {
    const fresh = tracked({ idleMs: 1_000, timeoutMinutes: 1 });
    await expect(run(fresh.db)).resolves.toBe(true);
    expect(fresh.writes.session).toBe(1);
    const expired = tracked({ idleMs: 61_000, timeoutMinutes: 1 });
    await expect(run(expired.db)).rejects.toMatchObject({ status: 401 });
  });
});
