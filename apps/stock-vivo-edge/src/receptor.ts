// N1-035: lógica del receptor (Durable Object) aislada del entorno de
// Cloudflare: almacenamiento, sockets y reloj se inyectan. Todo el estado vive
// en el almacenamiento (sobrevive a la hibernación); nada en memoria.
// SOLO CÓDIGO: no está desplegado.

export type Estado = "disponible" | "pocas" | "agotado" | "consultar";
const ESTADOS = new Set<string>([
  "disponible",
  "pocas",
  "agotado",
  "consultar",
]);

export const VENTANA_MS = 60_000;
export const SIN_FUENTE_MS = 120_000;
export const MAX_CAMBIOS = 500;
const ID = /^[A-Za-z0-9-]{1,64}$/;
const PREFIJO = "e:";

export interface Almacen {
  get<T>(clave: string): Promise<T | undefined>;
  put(entradas: Record<string, unknown>): Promise<void>;
  list<T>(prefijo: string): Promise<Map<string, T>>;
  setAlarm(cuando: number): Promise<void>;
}
export interface Socket {
  send(texto: string): void;
  close(codigo: number, motivo: string): void;
}
export interface Entorno {
  secreto: string;
  /** Interruptor por variable: solo "on" enciende. */
  encendidoVar: boolean;
  /** Correspondencia privada Nexora → ficha de Ropa (de un secreto, nunca del repo). */
  ropa: ReadonlyMap<string, string>;
  origenes: readonly string[];
  ahora(): number;
  sockets(): Socket[];
}
export type Salida = { status: number; body: unknown };

/** ROPA_MAPA: JSON {"<variante Nexora>": "<id de la ficha/variante de Ropa>"}. */
export function leerMapaRopa(texto: string | undefined): Map<string, string> {
  const m = new Map<string, string>();
  try {
    const o = JSON.parse(texto ?? "{}");
    if (o && typeof o === "object" && !Array.isArray(o))
      for (const [k, v] of Object.entries(o))
        if (ID.test(k) && typeof v === "string" && ID.test(v) && m.size < 500)
          m.set(k, v);
  } catch {
    // mapa inválido = sin Ropa en vivo (queda estática)
  }
  return m;
}

const enc = new TextEncoder();
const hexABytes = (h: string) =>
  /^[0-9a-f]{64}$/.test(h)
    ? new Uint8Array(h.match(/../g)!.map((b) => parseInt(b, 16)))
    : null;
const sha256 = async (t: string) =>
  [...new Uint8Array(await crypto.subtle.digest("SHA-256", enc.encode(t)))]
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");

/** HMAC-SHA256 de `ts\nPOST /ingest\ncuerpo`, comparado en tiempo constante. */
export async function firmaValida(
  secreto: string,
  ts: string,
  cuerpo: string,
  firma: string,
) {
  const bytes = hexABytes(firma);
  if (!bytes || !secreto) return false;
  const clave = await crypto.subtle.importKey(
    "raw",
    enc.encode(secreto),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["verify"],
  );
  return crypto.subtle.verify(
    "HMAC",
    clave,
    bytes,
    enc.encode(`${ts}\nPOST /ingest\n${cuerpo}`),
  );
}

export class Receptor {
  constructor(
    private readonly a: Almacen,
    private readonly e: Entorno,
  ) {}

  async activo() {
    return (
      this.e.encendidoVar && (await this.a.get<boolean>("apagado")) !== true
    );
  }

  private async estados() {
    const out: Record<string, Estado> = {};
    for (const [k, v] of await this.a.list<Estado>(PREFIJO))
      out[k.slice(PREFIJO.length)] = v;
    return out;
  }
  /** Lo que ven las pestañas: Ropa con su id de ficha; el id Nexora de Ropa nunca sale. */
  private publico(estados: Record<string, Estado>) {
    const out: Record<string, Estado> = {};
    for (const [id, e] of Object.entries(estados))
      out[this.e.ropa.get(id) ?? id] = e;
    return out;
  }
  async mensajeTodo() {
    return JSON.stringify({
      t: "todo",
      seq: (await this.a.get<number>("seq")) ?? 0,
      fuente: (await this.a.get<string>("fuente")) ?? "sin-fuente",
      estados: this.publico(await this.estados()),
    });
  }
  private difundir(texto: string) {
    for (const s of this.e.sockets()) {
      try {
        s.send(texto);
      } catch {
        // pestaña ya cerrada
      }
    }
  }

  /** POST /ingest desde el lector de Nexora. */
  async ingesta(cuerpo: string, ts: string, firma: string): Promise<Salida> {
    const t = Number(ts);
    if (!/^\d{1,16}$/.test(ts) || Math.abs(this.e.ahora() - t) > VENTANA_MS)
      return { status: 401, body: { error: "fuera de ventana" } };
    if (!(await firmaValida(this.e.secreto, ts, cuerpo, firma)))
      return { status: 401, body: { error: "firma" } };
    let m: any;
    try {
      m = JSON.parse(cuerpo);
    } catch {
      return { status: 400, body: { error: "json" } };
    }
    if (!m || m.v !== 1) return { status: 400, body: { error: "versión" } };
    if (m.tipo === "hola")
      return {
        status: 200,
        body: {
          seq: (await this.a.get<number>("seq")) ?? 0,
          cursor: (await this.a.get<string>("cursor")) ?? null,
          estados: await this.estados(),
          extra: [...this.e.ropa.keys()],
        },
      };
    if (!["cambios", "latido", "interruptor"].includes(m.tipo))
      return { status: 400, body: { error: "tipo" } };
    if (!Number.isSafeInteger(m.seq) || m.seq < 1)
      return { status: 400, body: { error: "seq" } };
    const ultimo = (await this.a.get<number>("seq")) ?? 0;
    const hash = await sha256(cuerpo);
    if (m.seq <= ultimo) {
      // Reintento del mismo envío (la respuesta se perdió): ya aplicado.
      if (m.seq === ultimo && hash === (await this.a.get<string>("hash")))
        return { status: 200, body: { ok: true, seq: ultimo, repetido: true } };
      return { status: 409, body: { seq: ultimo } };
    }
    const ahora = this.e.ahora();
    const base: Record<string, unknown> = { seq: m.seq, hash };
    if (m.tipo === "interruptor") {
      if (typeof m.encendido !== "boolean")
        return { status: 400, body: { error: "interruptor" } };
      await this.a.put({ ...base, apagado: !m.encendido });
      if (!m.encendido) this.cerrarTodo();
      return { status: 200, body: { ok: true, seq: m.seq } };
    }
    if (typeof m.cursor !== "string" || !/^\d{1,19}$/.test(m.cursor))
      return { status: 400, body: { error: "cursor" } };
    const cambios: Record<string, Estado> = {};
    if (m.tipo === "cambios") {
      if (!Array.isArray(m.cambios) || m.cambios.length > MAX_CAMBIOS)
        return { status: 400, body: { error: "cambios" } };
      for (const c of m.cambios) {
        // Solo {id, estado}: cualquier otra clave (cantidad, costo…) invalida el envío.
        if (
          !c ||
          typeof c !== "object" ||
          Object.keys(c).sort().join() !== "estado,id" ||
          !ID.test(c.id) ||
          !ESTADOS.has(c.estado)
        )
          return { status: 400, body: { error: "cambio inválido" } };
        cambios[c.id] = c.estado;
      }
    }
    const volvio = (await this.a.get<string>("fuente")) !== "viva";
    const entradas: Record<string, unknown> = {
      ...base,
      cursor: m.cursor,
      vida: ahora,
      fuente: "viva",
    };
    for (const [id, e] of Object.entries(cambios)) entradas[PREFIJO + id] = e;
    await this.a.put(entradas);
    await this.a.setAlarm(ahora + SIN_FUENTE_MS);
    if (await this.activo()) {
      if (volvio) this.difundir(await this.mensajeTodo());
      else if (Object.keys(cambios).length)
        this.difundir(
          JSON.stringify({
            t: "cambios",
            seq: m.seq,
            estados: this.publico(cambios),
          }),
        );
    } else this.cerrarTodo(); // apagado por variable: cierra las que queden
    return { status: 200, body: { ok: true, seq: m.seq } };
  }

  /** GET /ws: decide si se acepta la pestaña y qué se le manda al conectar. */
  async conectar(origen: string | null): Promise<Salida | { aceptar: string }> {
    if (!(await this.activo())) return { status: 503, body: { t: "estatico" } };
    if (!origen || !this.e.origenes.includes(origen))
      return { status: 403, body: { error: "origen" } };
    return { aceptar: await this.mensajeTodo() };
  }

  /** Alarma: sin señal de vida en más de 2 min → «sin fuente». */
  async alarma() {
    if (!(await this.activo())) this.cerrarTodo();
    const vida = (await this.a.get<number>("vida")) ?? 0;
    const ahora = this.e.ahora();
    if (ahora - vida < SIN_FUENTE_MS) {
      await this.a.setAlarm(vida + SIN_FUENTE_MS);
      return;
    }
    if ((await this.a.get<string>("fuente")) === "sin-fuente") return;
    await this.a.put({ fuente: "sin-fuente" });
    this.difundir(JSON.stringify({ t: "sin-fuente" }));
  }

  /** Interruptor de apagado: avisa «estático» y cierra todas las pestañas. */
  cerrarTodo() {
    for (const s of this.e.sockets()) {
      try {
        s.send(JSON.stringify({ t: "estatico" }));
        s.close(4000, "estatico");
      } catch {
        // ya cerrada
      }
    }
  }
}
