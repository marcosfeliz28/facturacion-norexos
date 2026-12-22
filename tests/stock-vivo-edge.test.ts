// N1-035/036: receptor del borde (lógica del Durable Object) con almacenamiento,
// sockets y reloj simulados, y una pestaña de referencia. Protocolo v2.
// Correspondencia y manifiesto de Ropa FICTICIOS.
import { describe, expect, it } from "vitest";
import {
  Receptor,
  VIGENCIA_MS,
  huellaManifiesto,
  leerMapaRopa,
} from "../apps/stock-vivo-edge/src/receptor";
import { firmar } from "../apps/api/src/stock-vivo/nucleo";
import { PestanaSimulada, almacenMemoria } from "./stock-vivo-sim";

const SECRETO = "s".repeat(40);
const V1 = "11111111-1111-4111-8111-111111111111";
const V2 = "22222222-2222-4222-8222-222222222222";
const ROPA_NX = "33333333-3333-4333-8333-333333333333";
const ROPA_NX2 = "44444444-4444-4444-8444-444444444444";
const ROPA_NX3 = "55555555-5555-4555-8555-555555555555";
const ROPA_WEB = "ropa-ficticia-07-m";
const FICHAS = ["ropa-ficticia-01-s", ROPA_WEB, "ropa-ficticia-09-l"];
const T0 = 1_800_000_000_000;

const mapa = async (
  pares: { nexora: string; ficha: string; retirado?: true }[],
  fichas = FICHAS,
) => JSON.stringify({ manifiesto: await huellaManifiesto(fichas), pares });

async function montar(
  opts: { encendido?: boolean; ropaMapa?: string; fichas?: string[] } = {},
) {
  let ahora = T0;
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
    ropaMapa:
      opts.ropaMapa ?? (await mapa([{ nexora: ROPA_NX, ficha: ROPA_WEB }])),
    ropaFichas: JSON.stringify(opts.fichas ?? FICHAS),
    origenes: ["https://macgen.store"],
    ahora: () => ahora,
    sockets: () => sockets,
  });
  const post = (obj: unknown, o: { ts?: number; secreto?: string } = {}) => {
    const cuerpo = JSON.stringify(obj);
    const ts = String(o.ts ?? ahora);
    return r.ingesta(cuerpo, ts, firmar(o.secreto ?? SECRETO, ts, cuerpo));
  };
  const ultimo = (i = 0) => JSON.parse(enviados[i]!.at(-1)!);
  return {
    r,
    almacen,
    sockets,
    enviados,
    post,
    ultimo,
    ahora: () => ahora,
    avanzar: (ms: number) => (ahora += ms),
  };
}
const cambios = (
  seq: number,
  c: [string, string][],
  o: { cursor?: string; fin?: boolean; ropa?: [string, string][] } = {},
) => ({
  v: 2,
  tipo: "cambios",
  seq,
  cursor: o.cursor ?? "10",
  fin: o.fin ?? true,
  cambios: c.map(([id, estado]) => ({ id, estado })),
  ropa: (o.ropa ?? []).map(([id, estado]) => ({ id, estado })),
});
const latido = (seq: number, revision: number, cursor = "10") => ({
  v: 2,
  tipo: "latido",
  seq,
  cursor,
  revision,
});
const todo = async (x: Awaited<ReturnType<typeof montar>>) => {
  const c = await x.r.conectar("https://macgen.store");
  if (!("aceptar" in c)) throw new Error("rechazada");
  return JSON.parse(c.aceptar);
};

describe("receptor N1-035 · seguridad del ingreso", () => {
  it("acepta la firma HMAC del lector (node:crypto ↔ WebCrypto)", async () => {
    const x = await montar();
    expect((await x.post(cambios(1, [[V1, "pocas"]]))).status).toBe(200);
  });
  it("rechaza una firma mala", async () => {
    const x = await montar();
    const out = await x.post(cambios(1, [[V1, "pocas"]]), {
      secreto: "x".repeat(40),
    });
    expect(out.status).toBe(401);
    expect(x.almacen.m.has("e:" + V1)).toBe(false);
  });
  it("rechaza una marca de tiempo fuera de ventana (±60 s)", async () => {
    const x = await montar();
    const viejo = await x.post(cambios(1, [[V1, "pocas"]]), {
      ts: T0 - 61_000,
    });
    const futuro = await x.post(cambios(1, [[V1, "pocas"]]), {
      ts: T0 + 61_000,
    });
    expect([viejo.status, futuro.status]).toEqual([401, 401]);
    expect(x.almacen.m.has("seq")).toBe(false);
  });
  it("ignora un seq viejo; el mismo seq con el mismo cuerpo repite el mismo acuse", async () => {
    const x = await montar();
    const primero = await x.post(cambios(1, [[V1, "pocas"]]));
    const repetido = await x.post(cambios(1, [[V1, "pocas"]]));
    expect(repetido).toEqual({
      status: 200,
      body: { ...(primero.body as object), repetido: true },
    });
    expect((await x.post(cambios(2, [[V1, "agotado"]]))).status).toBe(200);
    const viejo = await x.post(cambios(1, [[V1, "disponible"]]));
    const mismoSeqOtro = await x.post(cambios(2, [[V1, "disponible"]]));
    expect([viejo.status, mismoSeqOtro.status]).toEqual([409, 409]);
    expect(x.almacen.m.get("e:" + V1)).toBe("agotado");
  });
  it("rechaza cargas con cualquier clave además de {id, estado} (p. ej. una cantidad) y la v1", async () => {
    const x = await montar();
    const c = cambios(1, []);
    const out = await x.post({
      ...c,
      cambios: [{ id: V1, estado: "pocas", qtyOnHand: 2 }],
    });
    expect(out.status).toBe(400);
    expect((await x.post(cambios(1, [[V1, "mucho"]]))).status).toBe(400);
    expect(
      (await x.post({ ...cambios(1, [[V1, "pocas"]]), v: 1 })).status,
    ).toBe(400);
  });
});

describe("receptor N1-036 · acuse del lote esperado", () => {
  it("el acuse trae seq, huella del cuerpo y cuántos aplicó", async () => {
    const x = await montar();
    const obj = cambios(1, [
      [V1, "pocas"],
      [V2, "agotado"],
    ]);
    const out = await x.post(obj);
    expect(out.body).toEqual({
      ok: true,
      seq: 1,
      lote: expect.stringMatching(/^[0-9a-f]{64}$/),
      aplicados: 2,
    });
  });
  it("un seq con hueco (no es ultimo+1) no avanza nada: 409 con seq y revisión", async () => {
    const x = await montar();
    await x.post(cambios(1, [[V1, "pocas"]]));
    const hueco = await x.post(cambios(3, [[V1, "agotado"]]));
    expect(hueco).toEqual({ status: 409, body: { seq: 1, revision: 1 } });
    expect(x.almacen.m.get("seq")).toBe(1);
    expect(x.almacen.m.get("e:" + V1)).toBe("pocas");
  });
  it("latido con revisión distinta de la guardada: 409 y la fuente no se renueva", async () => {
    const x = await montar();
    await x.post(cambios(1, [[V1, "pocas"]]));
    x.avanzar(VIGENCIA_MS);
    const out = await x.post(latido(2, 0));
    expect(out.status).toBe(409);
    expect(x.almacen.m.get("verificado")).toBe(T0);
    expect((await todo(x)).fuente).toBe("sin-fuente");
  });
});

describe("receptor N1-036 · lote parcial y atomicidad", () => {
  it("un lote parcial (fin:false) aplica estados pero NO declara viva la fuente ni renueva caducaEn", async () => {
    const x = await montar();
    const p1 = await x.post(cambios(1, [[V1, "pocas"]], { fin: false }));
    expect(p1.status).toBe(200);
    expect(x.almacen.m.get("e:" + V1)).toBe("pocas");
    expect(x.almacen.m.has("verificado")).toBe(false);
    expect(x.almacen.alarma).toBeNull();
    const t = await todo(x);
    expect(t).toMatchObject({
      fuente: "sin-fuente",
      verificadoEn: null,
      caducaEn: null,
    });
    // Con la última parte (fin:true) sí queda viva, y las pestañas reciben «todo».
    await x.post(cambios(2, [[V2, "agotado"]], { fin: true }));
    expect(x.ultimo()).toMatchObject({
      t: "todo",
      fuente: "viva",
      revision: 2,
      verificadoEn: T0,
      caducaEn: T0 + VIGENCIA_MS,
    });
    // Con la fuente viva, otra parte no final no renueva la vigencia.
    x.avanzar(30_000);
    await x.post(cambios(3, [[V1, "agotado"]], { fin: false }));
    expect(x.almacen.m.get("verificado")).toBe(T0);
    expect(x.ultimo()).toMatchObject({
      t: "cambios",
      previa: 2,
      revision: 3,
      caducaEn: T0 + VIGENCIA_MS,
    });
  });
  it("un fallo a mitad del lote no deja estado a medias; el reintento del mismo cuerpo se aplica entero", async () => {
    const x = await montar();
    await x.post(cambios(1, [[V1, "disponible"]]));
    x.enviados[0]!.length = 0;
    // 200 cambios + metadatos = 2 puts (tope de 128 claves): falla el segundo.
    const ids = Array.from(
      { length: 200 },
      (_, i) => `00000000-0000-4000-8000-${String(i).padStart(12, "0")}`,
    );
    const lote = cambios(
      2,
      ids.map((id) => [id, "agotado"] as [string, string]),
      { cursor: "99" },
    );
    x.almacen.fallarEn = 2;
    const fallo = await x.post(lote);
    expect(fallo.status).toBe(503);
    expect(x.almacen.m.get("seq")).toBe(1);
    expect(x.almacen.m.get("cursor")).toBe("10");
    expect([...x.almacen.m.keys()].filter((k) => k.startsWith("e:"))).toEqual([
      "e:" + V1,
    ]);
    expect(x.enviados[0]).toEqual([]);
    x.almacen.fallarEn = 0;
    const otra = await x.post(lote);
    expect(otra.body).toMatchObject({ ok: true, seq: 2, aplicados: 200 });
    expect(otra.body).not.toHaveProperty("repetido");
    expect(x.almacen.m.get("cursor")).toBe("99");
    expect(
      [...x.almacen.m.keys()].filter((k) => k.startsWith("e:")),
    ).toHaveLength(201);
  });
});

describe("receptor N1-036 · snapshot, vigencia y pestaña sin red", () => {
  it("al abrir: «todo» con revisión, verificadoEn, caducaEn y la hora del servidor", async () => {
    const x = await montar();
    expect(await todo(x)).toEqual({
      v: 2,
      t: "todo",
      revision: 0,
      verificadoEn: null,
      caducaEn: null,
      ahora: T0,
      fuente: "sin-fuente",
      estados: {},
      ropa: {},
    });
    await x.post(cambios(1, [[V1, "disponible"]]));
    x.avanzar(5_000);
    expect(await todo(x)).toEqual({
      v: 2,
      t: "todo",
      revision: 1,
      verificadoEn: T0,
      caducaEn: T0 + VIGENCIA_MS,
      ahora: T0 + 5_000,
      fuente: "viva",
      estados: { [V1]: "disponible" },
      ropa: {},
    });
  });
  it("al reconectar tras perder cambios: snapshot completo con la revisión nueva; caducaEn sale de lo guardado, no de la hora de conexión", async () => {
    const x = await montar();
    let reloj = 0;
    const p = new PestanaSimulada(() => reloj);
    await x.post(cambios(1, [[V1, "disponible"]]));
    p.recibir(JSON.stringify(await todo(x)));
    // La pestaña se desconecta; mientras, llegan dos lotes.
    await x.post(cambios(2, [[V1, "agotado"]]));
    await x.post(cambios(3, [[V2, "pocas"]]));
    x.avanzar(VIGENCIA_MS + 1);
    reloj += VIGENCIA_MS + 1;
    const t = await todo(x);
    expect(t).toMatchObject({
      revision: 3,
      verificadoEn: T0,
      caducaEn: T0 + VIGENCIA_MS,
      fuente: "sin-fuente",
      estados: { [V1]: "agotado", [V2]: "pocas" },
    });
    p.recibir(JSON.stringify(t));
    expect(p.revision).toBe(3);
    expect(p.confiable()).toBe(false); // reconectar no «refresca» una fuente muerta
    expect(p.ver(V1)).toBe("consultar");
  });
  it("la pestaña detecta la caducidad sola, sin red, aunque su reloj de pared esté mal", async () => {
    const x = await montar();
    await x.post(cambios(1, [[V1, "disponible"]]));
    let reloj = 9_999; // reloj monótono propio, sin relación con el del servidor
    const p = new PestanaSimulada(() => reloj);
    x.avanzar(20_000);
    p.recibir(JSON.stringify(await todo(x)));
    expect(p.ver(V1)).toBe("disponible");
    // Sin red: no llega nada más. Quedaban 100 s de vigencia.
    reloj += 99_999;
    expect(p.confiable()).toBe(true);
    reloj += 1;
    expect(p.confiable()).toBe(false);
    expect(p.ver(V1)).toBe("consultar");
    expect(p.ver("ficha-sin-dato")).toBeNull();
  });
  it("aviso de vigencia sin cambios: cada latido renueva caducaEn en las pestañas abiertas", async () => {
    const x = await montar();
    let reloj = 0;
    const p = new PestanaSimulada(() => reloj);
    await x.post(cambios(1, [[V1, "pocas"]]));
    p.recibir(JSON.stringify(await todo(x)));
    for (let seq = 2; seq <= 4; seq++) {
      x.avanzar(60_000);
      reloj += 60_000;
      x.enviados[0]!.length = 0;
      await x.post(latido(seq, 1));
      expect(x.enviados[0]!.map((t) => JSON.parse(t))).toEqual([
        {
          v: 2,
          t: "vigencia",
          revision: 1,
          verificadoEn: x.ahora(),
          caducaEn: x.ahora() + VIGENCIA_MS,
          ahora: x.ahora(),
          fuente: "viva",
        },
      ]);
      p.recibir(x.enviados[0]![0]!);
    }
    // 180 s después del «todo», sigue confiable gracias a los avisos.
    expect(p.confiable()).toBe(true);
    expect(p.ver(V1)).toBe("pocas");
    expect(x.almacen.alarma).toBe(x.ahora() + VIGENCIA_MS);
  });
  it("vigencia o cambios con revisión que no sigue a la de la pestaña: pide reconectar y deja de confiar", async () => {
    const x = await montar();
    const p = new PestanaSimulada(() => 0);
    await x.post(cambios(1, [[V1, "pocas"]]));
    p.recibir(JSON.stringify(await todo(x)));
    await x.post(cambios(2, [[V1, "agotado"]])); // la pestaña no lo recibe
    await x.post(cambios(3, [[V2, "pocas"]]));
    p.recibir(x.enviados[0]!.at(-1)!);
    expect(p.reconectar).toBe(true);
    expect(p.ver(V1)).toBe("consultar");
    p.recibir(JSON.stringify(await todo(x)));
    expect([p.reconectar, p.ver(V1), p.ver(V2)]).toEqual([
      false,
      "agotado",
      "pocas",
    ]);
  });
  it("hola devuelve seq, revisión, cursor, estados y la Ropa aparte", async () => {
    const x = await montar();
    await x.post(
      cambios(1, [[V1, "agotado"]], {
        cursor: "77",
        ropa: [[ROPA_NX, "pocas"]],
      }),
    );
    await x.post(latido(2, 1, "78"));
    expect((await x.post({ v: 2, tipo: "hola" })).body).toEqual({
      seq: 2,
      revision: 1,
      cursor: "78",
      estados: { [V1]: "agotado" },
      ropaEstados: { [ROPA_NX]: "pocas" },
      ropa: [ROPA_NX],
    });
  });
  it("sin verificación en caducaEn → «sin fuente»; al volver, «todo»", async () => {
    const x = await montar();
    await x.post(latido(1, 0));
    expect(x.almacen.alarma).toBe(T0 + VIGENCIA_MS);
    x.enviados[0]!.length = 0;
    x.avanzar(VIGENCIA_MS - 1000);
    await x.r.alarma();
    expect(x.enviados[0]).toEqual([]);
    x.avanzar(1000);
    await x.r.alarma();
    expect(x.enviados[0]!.map((t) => JSON.parse(t))).toEqual([
      {
        v: 2,
        t: "sin-fuente",
        revision: 0,
        verificadoEn: T0,
        caducaEn: T0 + VIGENCIA_MS,
        ahora: T0 + VIGENCIA_MS,
        fuente: "sin-fuente",
      },
    ]);
    await x.post(latido(2, 0));
    expect(x.ultimo()).toMatchObject({ t: "todo", fuente: "viva" });
  });
  it("origen no permitido: 403", async () => {
    const x = await montar();
    expect(await x.r.conectar("https://otro.example")).toMatchObject({
      status: 403,
    });
    expect(await x.r.conectar(null)).toMatchObject({ status: 403 });
  });
  it("interruptor guardado: apagado cierra las pestañas y responde «estático»", async () => {
    const x = await montar();
    await x.post({ v: 2, tipo: "interruptor", seq: 1, encendido: false });
    expect(x.sockets.map((s) => s.cerrado)).toEqual([4000, 4000]);
    expect(x.enviados[1]!.map((t) => JSON.parse(t))).toEqual([
      { v: 2, t: "estatico" },
    ]);
    expect(await x.r.conectar("https://macgen.store")).toEqual({
      status: 503,
      body: { t: "estatico" },
    });
    await x.post({ v: 2, tipo: "interruptor", seq: 2, encendido: true });
    expect("aceptar" in (await x.r.conectar("https://macgen.store"))).toBe(
      true,
    );
  });
  it("interruptor por variable apagado: «estático», sin difusión y cierra las pestañas que queden", async () => {
    const x = await montar({ encendido: false });
    expect(await x.r.conectar("https://macgen.store")).toMatchObject({
      status: 503,
    });
    await x.post(cambios(1, [[V1, "pocas"]]));
    expect(x.enviados[0]!.map((t) => JSON.parse(t))).toEqual([
      { v: 2, t: "estatico" },
    ]);
    expect(x.sockets.map((s) => s.cerrado)).toEqual([4000, 4000]);
  });
});

describe("receptor N1-036 · Ropa con procedencia y manifiesto (FICTICIOS)", () => {
  it("Ropa sale aparte con el id de la ficha; el id Nexora nunca llega a la pestaña", async () => {
    const x = await montar();
    await x.post(
      cambios(1, [[V1, "disponible"]], { ropa: [[ROPA_NX, "pocas"]] }),
    );
    const t = await todo(x);
    expect(t.estados).toEqual({ [V1]: "disponible" });
    expect(t.ropa).toEqual({ [ROPA_WEB]: "pocas" });
    expect(JSON.stringify(t)).not.toContain(ROPA_NX);
    expect(x.almacen.m.get("r:" + ROPA_NX)).toBe("pocas");
    expect(x.almacen.m.has("e:" + ROPA_NX)).toBe(false);
    await x.post(cambios(2, [], { ropa: [[ROPA_NX, "agotado"]] }));
    expect(x.ultimo()).toMatchObject({
      t: "cambios",
      estados: {},
      ropa: { [ROPA_WEB]: "agotado" },
    });
    expect(x.enviados[0]!.join()).not.toContain(ROPA_NX);
  });
  it("procedencia: un id del mapa como catálogo, o un id fuera del mapa como Ropa, rechaza el lote", async () => {
    const x = await montar();
    expect((await x.post(cambios(1, [[ROPA_NX, "pocas"]]))).status).toBe(400);
    expect(
      (await x.post(cambios(1, [], { ropa: [[ROPA_NX2, "disponible"]] })))
        .status,
    ).toBe(400);
    expect(x.almacen.m.has("seq")).toBe(false);
  });
  it("par retirado o ficha que ya no está en el manifiesto: sin estado vivo, nunca «disponible»", async () => {
    const pares = [
      { nexora: ROPA_NX, ficha: ROPA_WEB },
      {
        nexora: ROPA_NX2,
        ficha: "ropa-ficticia-01-s",
        retirado: true as const,
      },
      { nexora: ROPA_NX3, ficha: "ropa-ficticia-retirada-de-la-web" },
    ];
    const r = await leerMapaRopa(await mapa(pares), JSON.stringify(FICHAS));
    expect([...r.pares]).toEqual([[ROPA_NX, ROPA_WEB]]);
    const x = await montar({ ropaMapa: await mapa(pares) });
    for (const id of [ROPA_NX2, ROPA_NX3])
      expect(
        (await x.post(cambios(1, [], { ropa: [[id, "disponible"]] }))).status,
      ).toBe(400);
    expect((await todo(x)).ropa).toEqual({});
  });
  it("un par retirado después deja de servirse aunque su estado siga guardado", async () => {
    const x = await montar();
    await x.post(cambios(1, [], { ropa: [[ROPA_NX, "disponible"]] }));
    // Nuevo mapa (redespliegue) con el par retirado, sobre el mismo almacenamiento.
    const y = new Receptor(x.almacen, {
      secreto: SECRETO,
      encendidoVar: true,
      ropaMapa: await mapa([
        { nexora: ROPA_NX, ficha: ROPA_WEB, retirado: true },
      ]),
      ropaFichas: JSON.stringify(FICHAS),
      origenes: ["https://macgen.store"],
      ahora: x.ahora,
      sockets: () => [],
    });
    const c = await y.conectar("https://macgen.store");
    const t = "aceptar" in c ? JSON.parse(c.aceptar) : null;
    expect(t.ropa).toEqual({});
    expect(JSON.stringify(t)).not.toContain(ROPA_NX);
    const hola = (await (async () => {
      const cuerpo = JSON.stringify({ v: 2, tipo: "hola" });
      const ts = String(x.ahora());
      return y.ingesta(cuerpo, ts, firmar(SECRETO, ts, cuerpo));
    })()) as { body: any };
    expect(hola.body.ropa).toEqual([]);
    expect(hola.body.ropaEstados).toEqual({});
  });
  it("destino duplicado, variante repetida o manifiesto distinto: el mapa se rechaza ENTERO", async () => {
    const fichas = JSON.stringify(FICHAS);
    const dup = await leerMapaRopa(
      await mapa([
        { nexora: ROPA_NX, ficha: ROPA_WEB },
        { nexora: ROPA_NX2, ficha: ROPA_WEB },
      ]),
      fichas,
    );
    expect([dup.pares.size, dup.motivo]).toEqual([0, "destino duplicado"]);
    const rep = await leerMapaRopa(
      await mapa([
        { nexora: ROPA_NX, ficha: ROPA_WEB },
        { nexora: ROPA_NX, ficha: "ropa-ficticia-01-s" },
      ]),
      fichas,
    );
    expect([rep.pares.size, rep.motivo]).toEqual([0, "variante repetida"]);
    const otro = await leerMapaRopa(
      await mapa(
        [{ nexora: ROPA_NX, ficha: ROPA_WEB }],
        [...FICHAS, "ropa-ficticia-nueva"],
      ),
      fichas,
    );
    expect([otro.pares.size, otro.motivo]).toEqual([
      0,
      "manifiesto distinto del publicado",
    ]);
    expect((await leerMapaRopa("no es json", fichas)).pares.size).toBe(0);
    expect((await leerMapaRopa(await mapa([]), "no es json")).pares.size).toBe(
      0,
    );
    // En el receptor: sin mapa vigente no hay Ropa que pedir ni que aceptar.
    const x = await montar({
      ropaMapa: await mapa([
        { nexora: ROPA_NX, ficha: ROPA_WEB },
        { nexora: ROPA_NX2, ficha: ROPA_WEB },
      ]),
    });
    expect(((await x.post({ v: 2, tipo: "hola" })).body as any).ropa).toEqual(
      [],
    );
    expect(
      (await x.post(cambios(1, [], { ropa: [[ROPA_NX, "disponible"]] })))
        .status,
    ).toBe(400);
  });
  it("la huella del manifiesto no depende del orden de la lista", async () => {
    expect(await huellaManifiesto([...FICHAS].reverse())).toBe(
      await huellaManifiesto(FICHAS),
    );
  });
});
