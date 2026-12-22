// N1-035/036: lógica del receptor (Durable Object) aislada del entorno de
// Cloudflare: almacenamiento, sockets y reloj se inyectan. Todo el estado vive
// en el almacenamiento (sobrevive a la hibernación); nada en memoria salvo el
// mapa de Ropa, que se deriva de variables fijas.
// SOLO CÓDIGO: no está desplegado. Protocolo v2 (acta N1-035, §2).

export type Estado = "disponible" | "pocas" | "agotado" | "consultar";
const ESTADOS = new Set<string>([
  "disponible",
  "pocas",
  "agotado",
  "consultar",
]);

export const V = 2;
export const VENTANA_MS = 60_000;
/** Cuánto vale una verificación de la fuente (lote completo o latido). */
export const VIGENCIA_MS = 120_000;
export const MAX_CAMBIOS = 500;
export const MAX_ROPA = 500;
/** Tope de claves por put() en un Durable Object. */
export const MAX_CLAVES_PUT = 128;
const ID = /^[A-Za-z0-9-]{1,64}$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const CAT = "e:"; // estados del catálogo (id de variante pública)
const ROPA = "r:"; // estados de Ropa (id Nexora; nunca sale a la pestaña)

export interface Tx {
  get<T>(clave: string): Promise<T | undefined>;
  put(entradas: Record<string, unknown>): Promise<void>;
  list<T>(prefijo: string): Promise<Map<string, T>>;
}
export interface Almacen extends Tx {
  setAlarm(cuando: number): Promise<void>;
  /** Todo o nada: si `f` lanza, no queda nada escrito. */
  transaccion<T>(f: (tx: Tx) => Promise<T>): Promise<T>;
}
export interface Socket {
  send(texto: string): void;
  close(codigo: number, motivo: string): void;
}
export interface Entorno {
  secreto: string;
  /** Interruptor por variable: solo "on" enciende. */
  encendidoVar: boolean;
  /** Secreto ROPA_MAPA (correspondencia privada; nunca en el repo). */
  ropaMapa?: string;
  /** Variable ROPA_FICHAS: manifiesto público, lista JSON de fichas de Ropa publicadas. */
  ropaFichas?: string;
  origenes: readonly string[];
  ahora(): number;
  sockets(): Socket[];
}
export type Salida = { status: number; body: unknown };

const enc = new TextEncoder();
const hexABytes = (h: string) =>
  /^[0-9a-f]{64}$/.test(h)
    ? new Uint8Array(h.match(/../g)!.map((b) => parseInt(b, 16)))
    : null;
export const sha256 = async (t: string) =>
  [...new Uint8Array(await crypto.subtle.digest("SHA-256", enc.encode(t)))]
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");

/** Huella del manifiesto: SHA-256 hex de las fichas ordenadas (sort de JS) unidas con "\n". */
export const huellaManifiesto = (fichas: readonly string[]) =>
  sha256([...fichas].sort().join("\n"));

export type MapaRopa = { pares: Map<string, string>; motivo: string | null };
const sinRopa = (motivo: string): MapaRopa => ({ pares: new Map(), motivo });

/**
 * ROPA_MAPA: {"manifiesto":"<huella>","pares":[{"nexora":"<uuid>","ficha":"<id>"[,"retirado":true]}]}.
 * Cualquier entrada inválida, una variante repetida, dos variantes activas a
 * la misma ficha, más de 500 pares o un manifiesto distinto del publicado
 * rechazan el mapa ENTERO (Ropa queda estática). Los pares retirados o cuya
 * ficha ya no está publicada se filtran.
 */
export async function leerMapaRopa(
  mapa: string | undefined,
  fichas: string | undefined,
): Promise<MapaRopa> {
  if (!mapa) return sinRopa("sin mapa");
  let m: any, f: unknown;
  try {
    m = JSON.parse(mapa);
    f = JSON.parse(fichas ?? "null");
  } catch {
    return sinRopa("json");
  }
  if (
    !Array.isArray(f) ||
    !f.every((x) => typeof x === "string" && ID.test(x)) ||
    new Set(f).size !== f.length
  )
    return sinRopa("manifiesto publicado inválido");
  if (!m || !Array.isArray(m.pares) || m.pares.length > MAX_ROPA)
    return sinRopa("mapa inválido");
  if (m.manifiesto !== (await huellaManifiesto(f as string[])))
    return sinRopa("manifiesto distinto del publicado");
  const publicadas = new Set(f as string[]);
  const vistas = new Set<string>();
  const destinos = new Set<string>();
  const pares = new Map<string, string>();
  for (const p of m.pares) {
    if (
      !p ||
      typeof p.nexora !== "string" ||
      !UUID.test(p.nexora) ||
      typeof p.ficha !== "string" ||
      !ID.test(p.ficha) ||
      (p.retirado !== undefined && p.retirado !== true)
    )
      return sinRopa("par inválido");
    if (vistas.has(p.nexora)) return sinRopa("variante repetida");
    vistas.add(p.nexora);
    if (p.retirado) continue;
    if (destinos.has(p.ficha)) return sinRopa("destino duplicado");
    destinos.add(p.ficha);
    if (publicadas.has(p.ficha)) pares.set(p.nexora, p.ficha);
  }
  return { pares, motivo: null };
}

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

const valido = (c: any) =>
  c &&
  typeof c === "object" &&
  Object.keys(c).sort().join() === "estado,id" &&
  typeof c.id === "string" &&
  ESTADOS.has(c.estado);

export class Receptor {
  private mapa?: Promise<MapaRopa>;
  constructor(
    private readonly a: Almacen,
    private readonly e: Entorno,
  ) {}

  ropa() {
    return (this.mapa ??= leerMapaRopa(this.e.ropaMapa, this.e.ropaFichas));
  }

  async activo() {
    return (
      this.e.encendidoVar && (await this.a.get<boolean>("apagado")) !== true
    );
  }

  private async lista(prefijo: string) {
    const out: Record<string, Estado> = {};
    for (const [k, v] of await this.a.list<Estado>(prefijo))
      out[k.slice(prefijo.length)] = v;
    return out;
  }
  /** Ropa para la pestaña: solo pares vigentes, con el id de la ficha. */
  private async ropaPublica(r: Record<string, Estado>) {
    const { pares } = await this.ropa();
    const out: Record<string, Estado> = {};
    for (const [nx, e] of Object.entries(r)) {
      const ficha = pares.get(nx);
      if (ficha) out[ficha] = e;
    }
    return out;
  }

  /** Vigencia derivada de lo GUARDADO, nunca de la hora de conexión. */
  async vigencia() {
    const verificadoEn = (await this.a.get<number>("verificado")) ?? null;
    const caducaEn = verificadoEn == null ? null : verificadoEn + VIGENCIA_MS;
    const ahora = this.e.ahora();
    return {
      revision: (await this.a.get<number>("revision")) ?? 0,
      verificadoEn,
      caducaEn,
      ahora,
      fuente:
        caducaEn != null && ahora < caducaEn
          ? ("viva" as const)
          : ("sin-fuente" as const),
    };
  }

  async mensajeTodo() {
    return JSON.stringify({
      v: V,
      t: "todo",
      ...(await this.vigencia()),
      estados: await this.lista(CAT),
      ropa: await this.ropaPublica(await this.lista(ROPA)),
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
    if (!m || m.v !== V) return { status: 400, body: { error: "versión" } };
    const { pares } = await this.ropa();
    if (m.tipo === "hola") {
      const r = await this.lista(ROPA);
      return {
        status: 200,
        body: {
          seq: (await this.a.get<number>("seq")) ?? 0,
          revision: (await this.a.get<number>("revision")) ?? 0,
          cursor: (await this.a.get<string>("cursor")) ?? null,
          estados: await this.lista(CAT),
          ropaEstados: Object.fromEntries(
            Object.entries(r).filter(([nx]) => pares.has(nx)),
          ),
          ropa: [...pares.keys()],
        },
      };
    }
    if (!["cambios", "latido", "interruptor"].includes(m.tipo))
      return { status: 400, body: { error: "tipo" } };
    if (!Number.isSafeInteger(m.seq) || m.seq < 1)
      return { status: 400, body: { error: "seq" } };
    const ultimo = (await this.a.get<number>("seq")) ?? 0;
    const revision = (await this.a.get<number>("revision")) ?? 0;
    const hash = await sha256(cuerpo);
    const desfase = { status: 409, body: { seq: ultimo, revision } };
    if (m.seq <= ultimo) {
      // Reintento del mismo envío (el acuse se perdió): ya aplicado, mismo acuse.
      if (m.seq === ultimo && hash === (await this.a.get<string>("hash")))
        return {
          status: 200,
          body: {
            ok: true,
            seq: ultimo,
            lote: hash,
            aplicados: (await this.a.get<number>("n")) ?? 0,
            repetido: true,
          },
        };
      return desfase;
    }
    // Solo el lote esperado: un hueco significa que el lector cree aplicado algo que no lo está.
    if (m.seq !== ultimo + 1) return desfase;
    const acuse = (n: number) => ({
      status: 200,
      body: { ok: true, seq: m.seq, lote: hash, aplicados: n },
    });
    if (m.tipo === "interruptor") {
      if (typeof m.encendido !== "boolean")
        return { status: 400, body: { error: "interruptor" } };
      await this.a.transaccion((tx) =>
        tx.put({ seq: m.seq, hash, n: 0, apagado: !m.encendido }),
      );
      if (!m.encendido) this.cerrarTodo();
      return acuse(0);
    }
    if (typeof m.cursor !== "string" || !/^\d{1,19}$/.test(m.cursor))
      return { status: 400, body: { error: "cursor" } };
    const cat: Record<string, Estado> = {};
    const ropa: Record<string, Estado> = {};
    if (m.tipo === "latido") {
      // Latido coherente: el lector conoce la misma revisión de estado.
      if (m.revision !== revision) return desfase;
    } else {
      if (
        typeof m.fin !== "boolean" ||
        !Array.isArray(m.cambios) ||
        !Array.isArray(m.ropa) ||
        m.cambios.length + m.ropa.length > MAX_CAMBIOS
      )
        return { status: 400, body: { error: "cambios" } };
      // Solo {id, estado}: cualquier otra clave (cantidad, costo…) invalida el envío.
      // Procedencia: un id del mapa de Ropa nunca entra como catálogo, y viceversa.
      for (const c of m.cambios) {
        if (!valido(c) || !ID.test(c.id) || pares.has(c.id))
          return { status: 400, body: { error: "cambio inválido" } };
        cat[c.id] = c.estado;
      }
      for (const c of m.ropa) {
        if (!valido(c) || !pares.has(c.id))
          return { status: 400, body: { error: "ropa inválida" } };
        ropa[c.id] = c.estado;
      }
    }
    const n = Object.keys(cat).length + Object.keys(ropa).length;
    const antes = await this.vigencia();
    const ahora = this.e.ahora();
    // Solo un lote COMPLETO o un latido coherente verifican la fuente.
    const verifica = m.tipo === "latido" || m.fin === true;
    const entradas: [string, unknown][] = [
      ...Object.entries(cat).map(
        ([id, e]) => [CAT + id, e] as [string, Estado],
      ),
      ...Object.entries(ropa).map(
        ([id, e]) => [ROPA + id, e] as [string, Estado],
      ),
      ["seq", m.seq],
      ["hash", hash],
      ["n", n],
      ["cursor", m.cursor],
    ];
    if (m.tipo === "cambios") entradas.push(["revision", m.seq]);
    if (verifica) entradas.push(["verificado", ahora], ["fuente", "viva"]);
    try {
      // Lote y estado avanzan juntos: todo el lote o nada.
      await this.a.transaccion(async (tx) => {
        for (let i = 0; i < entradas.length; i += MAX_CLAVES_PUT)
          await tx.put(
            Object.fromEntries(entradas.slice(i, i + MAX_CLAVES_PUT)),
          );
      });
    } catch {
      return { status: 503, body: { error: "almacen" } };
    }
    if (verifica) await this.a.setAlarm(ahora + VIGENCIA_MS);
    if (!(await this.activo())) {
      this.cerrarTodo(); // apagado por variable: cierra las que queden
      return acuse(n);
    }
    if (verifica && antes.fuente !== "viva")
      this.difundir(await this.mensajeTodo());
    else if (n)
      this.difundir(
        JSON.stringify({
          v: V,
          t: "cambios",
          previa: antes.revision,
          ...(await this.vigencia()),
          estados: cat,
          ropa: await this.ropaPublica(ropa),
        }),
      );
    else if (m.tipo === "latido")
      this.difundir(
        JSON.stringify({ v: V, t: "vigencia", ...(await this.vigencia()) }),
      );
    return acuse(n);
  }

  /** GET /ws: decide si se acepta la pestaña y qué se le manda al conectar. */
  async conectar(origen: string | null): Promise<Salida | { aceptar: string }> {
    if (!(await this.activo())) return { status: 503, body: { t: "estatico" } };
    if (!origen || !this.e.origenes.includes(origen))
      return { status: 403, body: { error: "origen" } };
    return { aceptar: await this.mensajeTodo() };
  }

  /** Alarma: pasado `caducaEn` sin otra verificación → «sin fuente». */
  async alarma() {
    if (!(await this.activo())) this.cerrarTodo();
    const v = await this.vigencia();
    if (v.caducaEn == null) return;
    if (v.ahora < v.caducaEn) {
      await this.a.setAlarm(v.caducaEn);
      return;
    }
    if ((await this.a.get<string>("fuente")) === "sin-fuente") return;
    await this.a.put({ fuente: "sin-fuente" });
    this.difundir(JSON.stringify({ v: V, t: "sin-fuente", ...v }));
  }

  /** Interruptor de apagado: avisa «estático» y cierra todas las pestañas. */
  cerrarTodo() {
    for (const s of this.e.sockets()) {
      try {
        s.send(JSON.stringify({ v: V, t: "estatico" }));
        s.close(4000, "estatico");
      } catch {
        // ya cerrada
      }
    }
  }
}
