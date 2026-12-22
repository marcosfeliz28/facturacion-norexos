// N1-035: receptor del borde (lógica del Durable Object) con almacenamiento,
// sockets y reloj simulados. Correspondencia de Ropa FICTICIA.
import { describe, expect, it } from "vitest";
import {
  Receptor,
  SIN_FUENTE_MS,
  leerMapaRopa,
  type Almacen,
} from "../apps/stock-vivo-edge/src/receptor";
import { firmar } from "../apps/api/src/stock-vivo/nucleo";

const SECRETO = "s".repeat(40);
const V1 = "11111111-1111-4111-8111-111111111111";
const V2 = "22222222-2222-4222-8222-222222222222";
const ROPA_NX = "33333333-3333-4333-8333-333333333333";
const ROPA_WEB = "ropa-ficticia-07-m";

export function almacenMemoria() {
  const m = new Map<string, unknown>();
  const a: Almacen & { m: Map<string, unknown>; alarma: number | null } = {
    m,
    alarma: null,
    get: async <T>(k: string) => m.get(k) as T | undefined,
    put: async (e) => {
      for (const [k, v] of Object.entries(e)) m.set(k, v);
    },
    list: async <T>(p: string) =>
      new Map([...m].filter(([k]) => k.startsWith(p))) as Map<string, T>,
    setAlarm: async (t) => {
      a.alarma = t;
    },
  };
  return a;
}

function montar(opts: { encendido?: boolean } = {}) {
  let ahora = 1_800_000_000_000;
  const almacen = almacenMemoria();
  const enviados: string[][] = [];
  const sockets = [0, 1].map((i) => {
    enviados[i] = [];
    return {
      cerrado: 0,
      send: (t: string) => enviados[i]!.push(t),
      close(code: number) {
        this.cerrado = code;
      },
    };
  });
  const r = new Receptor(almacen, {
    secreto: SECRETO,
    encendidoVar: opts.encendido ?? true,
    ropa: leerMapaRopa(JSON.stringify({ [ROPA_NX]: ROPA_WEB })),
    origenes: ["https://macgen.store"],
    ahora: () => ahora,
    sockets: () => sockets,
  });
  const post = (obj: unknown, o: { ts?: number; secreto?: string } = {}) => {
    const cuerpo = JSON.stringify(obj);
    const ts = String(o.ts ?? ahora);
    return r.ingesta(cuerpo, ts, firmar(o.secreto ?? SECRETO, ts, cuerpo));
  };
  return {
    r,
    almacen,
    sockets,
    enviados,
    post,
    avanzar: (ms: number) => (ahora += ms),
  };
}
const cambios = (seq: number, c: [string, string][], cursor = "10") => ({
  v: 1,
  tipo: "cambios",
  seq,
  cursor,
  cambios: c.map(([id, estado]) => ({ id, estado })),
});

describe("receptor N1-035 · seguridad del ingreso", () => {
  it("acepta la firma HMAC del lector (node:crypto ↔ WebCrypto)", async () => {
    const x = montar();
    expect((await x.post(cambios(1, [[V1, "pocas"]]))).status).toBe(200);
  });
  it("rechaza una firma mala", async () => {
    const x = montar();
    const out = await x.post(cambios(1, [[V1, "pocas"]]), {
      secreto: "x".repeat(40),
    });
    expect(out.status).toBe(401);
    expect(x.almacen.m.has("e:" + V1)).toBe(false);
  });
  it("rechaza una marca de tiempo fuera de ventana (±60 s)", async () => {
    const x = montar();
    const viejo = await x.post(cambios(1, [[V1, "pocas"]]), {
      ts: 1_800_000_000_000 - 61_000,
    });
    const futuro = await x.post(cambios(1, [[V1, "pocas"]]), {
      ts: 1_800_000_000_000 + 61_000,
    });
    expect([viejo.status, futuro.status]).toEqual([401, 401]);
    expect(x.almacen.m.has("seq")).toBe(false);
  });
  it("ignora un seq viejo; el mismo seq con el mismo cuerpo es un reintento ya aplicado", async () => {
    const x = montar();
    expect((await x.post(cambios(5, [[V1, "pocas"]]))).status).toBe(200);
    const repetido = await x.post(cambios(5, [[V1, "pocas"]]));
    expect(repetido).toEqual({
      status: 200,
      body: { ok: true, seq: 5, repetido: true },
    });
    const viejo = await x.post(cambios(4, [[V1, "agotado"]]));
    const mismoSeqOtro = await x.post(cambios(5, [[V1, "agotado"]]));
    expect([viejo.status, mismoSeqOtro.status]).toEqual([409, 409]);
    expect(x.almacen.m.get("e:" + V1)).toBe("pocas");
  });
  it("rechaza cargas con cualquier clave además de {id, estado} (p. ej. una cantidad)", async () => {
    const x = montar();
    const out = await x.post({
      v: 1,
      tipo: "cambios",
      seq: 1,
      cursor: "1",
      cambios: [{ id: V1, estado: "pocas", qtyOnHand: 2 }],
    });
    expect(out.status).toBe(400);
    expect((await x.post(cambios(1, [[V1, "mucho"]]))).status).toBe(400);
  });
});

describe("receptor N1-035 · estado, pestañas y Ropa", () => {
  it("hola devuelve seq, cursor, estados guardados y los ids Nexora de Ropa a pedir", async () => {
    const x = montar();
    await x.post(cambios(3, [[V1, "agotado"]], "77"));
    const hola = await x.post({ v: 1, tipo: "hola" });
    expect(hola.body).toEqual({
      seq: 3,
      cursor: "77",
      estados: { [V1]: "agotado" },
      extra: [ROPA_NX],
    });
  });
  it("al conectar manda todo el estado; luego solo los cambios; Ropa sale con su id de ficha", async () => {
    const x = montar();
    await x.post(
      cambios(1, [
        [V1, "disponible"],
        [ROPA_NX, "pocas"],
      ]),
    );
    const c = await x.r.conectar("https://macgen.store");
    expect("aceptar" in c && JSON.parse(c.aceptar)).toEqual({
      t: "todo",
      seq: 1,
      fuente: "viva",
      estados: { [V1]: "disponible", [ROPA_WEB]: "pocas" },
    });
    expect(JSON.stringify(c)).not.toContain(ROPA_NX);
    await x.post(cambios(2, [[V2, "agotado"]]));
    expect(JSON.parse(x.enviados[0]!.at(-1)!)).toEqual({
      t: "cambios",
      seq: 2,
      estados: { [V2]: "agotado" },
    });
  });
  it("Ropa sin pareja no existe en el flujo y nunca pasa a «disponible» sin dato", async () => {
    const x = montar();
    await x.post(cambios(1, [[V1, "disponible"]]));
    const c = await x.r.conectar("https://macgen.store");
    const estados = "aceptar" in c ? JSON.parse(c.aceptar).estados : {};
    expect(estados[ROPA_WEB]).toBeUndefined();
    expect(Object.keys(estados)).toEqual([V1]);
    expect(leerMapaRopa("no es json").size).toBe(0);
  });
  it("origen no permitido: 403", async () => {
    const x = montar();
    expect(await x.r.conectar("https://otro.example")).toMatchObject({
      status: 403,
    });
    expect(await x.r.conectar(null)).toMatchObject({ status: 403 });
  });
  it("sin señal de vida en más de 2 min → «sin fuente»; al volver, todo el estado", async () => {
    const x = montar();
    await x.post({ v: 1, tipo: "latido", seq: 1, cursor: "1" });
    expect(x.almacen.alarma).toBe(1_800_000_000_000 + SIN_FUENTE_MS);
    x.enviados[0]!.length = 0; // el primer latido manda el «todo» inicial
    x.avanzar(SIN_FUENTE_MS - 1000);
    await x.r.alarma();
    expect(x.enviados[0]).toEqual([]);
    x.avanzar(1000);
    await x.r.alarma();
    expect(x.enviados[0]!.map((t) => JSON.parse(t))).toEqual([
      { t: "sin-fuente" },
    ]);
    expect(JSON.parse(await x.r.mensajeTodo()).fuente).toBe("sin-fuente");
    await x.post({ v: 1, tipo: "latido", seq: 2, cursor: "1" });
    expect(JSON.parse(x.enviados[0]!.at(-1)!)).toMatchObject({
      t: "todo",
      fuente: "viva",
    });
  });
  it("interruptor guardado: apagado cierra las pestañas y responde «estático»", async () => {
    const x = montar();
    await x.post({ v: 1, tipo: "interruptor", seq: 1, encendido: false });
    expect(x.sockets.map((s) => s.cerrado)).toEqual([4000, 4000]);
    expect(x.enviados[1]!.map((t) => JSON.parse(t))).toEqual([
      { t: "estatico" },
    ]);
    expect(await x.r.conectar("https://macgen.store")).toEqual({
      status: 503,
      body: { t: "estatico" },
    });
    await x.post({ v: 1, tipo: "interruptor", seq: 2, encendido: true });
    expect("aceptar" in (await x.r.conectar("https://macgen.store"))).toBe(
      true,
    );
  });
  it("interruptor por variable apagado: «estático», sin difusión y cierra las pestañas que queden", async () => {
    const x = montar({ encendido: false });
    expect(await x.r.conectar("https://macgen.store")).toMatchObject({
      status: 503,
    });
    await x.post(cambios(1, [[V1, "pocas"]]));
    expect(x.enviados[0]!.map((t) => JSON.parse(t))).toEqual([
      { t: "estatico" },
    ]);
    expect(x.sockets.map((s) => s.cerrado)).toEqual([4000, 4000]);
  });
});
