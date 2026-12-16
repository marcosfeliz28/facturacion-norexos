// Renovación de sesión (14-dic): un rechazo del servidor lleva a la pantalla de
// entrada (no a «No pudimos cargar la información»), se reintenta una vez por
// si otra pestaña rotó la cookie, y un 429/5xx no cierra la sesión.
import {
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";

type Api = typeof import("../apps/web/src/api");
let api: Api;
let calls: string[];
let lockCalls: string[];
const answer = (status: number) => ({
  ok: status >= 200 && status < 300,
  status,
  json: async () => ({ message: "x" }),
});

beforeAll(async () => {
  vi.stubGlobal("localStorage", { getItem: () => null, setItem: () => {} });
  vi.stubGlobal("navigator", {
    onLine: true,
    locks: {
      request: async (name: string, run: () => Promise<unknown>) => {
        lockCalls.push(name);
        return run();
      },
    },
  });
  api = await import("../apps/web/src/api");
});
beforeEach(() => {
  calls = [];
  lockCalls = [];
  api.useStore.getState().setSession({ id: "u1" } as any, "token");
});
afterEach(() => {
  api.setSessionLostHandler(null);
  vi.useRealTimers();
});
const serverSays = (...statuses: number[]) =>
  vi.stubGlobal("fetch", async (url: string) => {
    calls.push(url);
    return answer(statuses[Math.min(calls.length - 1, statuses.length - 1)]!);
  });

describe("refreshSession", () => {
  it("rechazo 400: reintenta una vez, falla con status 401 y avisa una sola vez", async () => {
    serverSays(400);
    const lost = vi.fn();
    api.setSessionLostHandler(lost);
    await expect(api.refreshSession()).rejects.toMatchObject({ status: 401 });
    expect(calls).toHaveLength(2);
    expect(lost).toHaveBeenCalledTimes(1);
  });
  it("si el reintento entra (otra pestaña rotó la cookie), no se pierde la sesión", async () => {
    // El primer rechazo es de una cookie gastada; el segundo ya falla en saveSession
    // por falta de IndexedDB: lo que importa es que se llegó a reintentar.
    serverSays(400, 201);
    const lost = vi.fn();
    api.setSessionLostHandler(lost);
    await api.refreshSession().catch(() => undefined);
    expect(calls).toHaveLength(2);
    expect(lost).not.toHaveBeenCalled();
  });
  it("429 y 500 no cierran la sesión y no se reintentan", async () => {
    for (const status of [429, 500]) {
      calls = [];
      serverSays(status);
      const lost = vi.fn();
      api.setSessionLostHandler(lost);
      await expect(api.refreshSession()).rejects.toMatchObject({ status });
      expect(calls).toHaveLength(1);
      expect(lost).not.toHaveBeenCalled();
    }
  });
  it("503 (servidor reiniciando) se trata como sin conexión: no cierra la sesión", async () => {
    serverSays(503);
    const lost = vi.fn();
    api.setSessionLostHandler(lost);
    await expect(api.refreshSession()).rejects.toMatchObject({
      name: "NetworkError",
    });
    expect(lost).not.toHaveBeenCalled();
  });
  it("sin persona dentro (pantalla de entrada) no dispara el aviso", async () => {
    api.useStore.getState().clearSession();
    serverSays(400);
    const lost = vi.fn();
    api.setSessionLostHandler(lost);
    await expect(api.refreshSession()).rejects.toMatchObject({ status: 401 });
    expect(lost).not.toHaveBeenCalled();
  });
  it("las pestañas se serializan con un candado y las llamadas simultáneas comparten una renovación", async () => {
    serverSays(400);
    const lost = vi.fn();
    api.setSessionLostHandler(lost);
    await Promise.allSettled([
      api.refreshSession(),
      api.refreshSession(),
      api.refreshSession(),
    ]);
    expect(lockCalls).toEqual(["fitstore-refresh"]);
    expect(lost).toHaveBeenCalledTimes(1);
  });
});
