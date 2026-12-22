// N1-035/036: simulaciones compartidas por las pruebas de stock vivo (no es
// una prueba: importarla no registra casos). Datos FICTICIOS.
import {
  MAX_CLAVES_PUT,
  type Almacen,
  type Tx,
} from "../apps/stock-vivo-edge/src/receptor";

/**
 * Almacenamiento del DO en memoria: transacción todo-o-nada, tope de 128
 * claves por put() y un fallo inyectable en el put número `fallarEn`.
 */
export function almacenMemoria() {
  const m = new Map<string, unknown>();
  const a = {
    m,
    alarma: null as number | null,
    /** >0: el put número N (contando desde que se arma) lanza. */
    fallarEn: 0,
    puts: 0,
  };
  const escribir = (
    destino: Map<string, unknown>,
    e: Record<string, unknown>,
  ) => {
    if (Object.keys(e).length > MAX_CLAVES_PUT)
      throw new Error("put con más de 128 claves");
    if (a.fallarEn && ++a.puts === a.fallarEn)
      throw new Error("fallo simulado");
    for (const [k, v] of Object.entries(e)) destino.set(k, v);
  };
  const vista = (fuente: Map<string, unknown>): Tx => ({
    get: async <T>(k: string) => fuente.get(k) as T | undefined,
    put: async (e) => escribir(fuente, e),
    list: async <T>(p: string) =>
      new Map([...fuente].filter(([k]) => k.startsWith(p))) as Map<string, T>,
  });
  const almacen: Almacen & typeof a = Object.assign(a, {
    ...vista(m),
    setAlarm: async (t: number) => {
      a.alarma = t;
    },
    async transaccion<T>(f: (tx: Tx) => Promise<T>) {
      const borrador = new Map(m);
      const out = await f(vista(borrador));
      m.clear();
      for (const [k, v] of borrador) m.set(k, v);
      return out;
    },
  });
  return almacen;
}

/**
 * Pestaña de referencia (reglas v2 del acta §2.2) con su propio reloj
 * monótono. Decide la vigencia sola, sin red: plazo local = reloj al recibir
 * + (caducaEn − ahora del servidor).
 */
export class PestanaSimulada {
  revision = -1;
  estados: Record<string, string> = {};
  ropa: Record<string, string> = {};
  plazoLocal: number | null = null;
  estatico = false;
  /** Hueco de revisión detectado: hay que reconectar para recibir «todo». */
  reconectar = false;
  constructor(private readonly reloj: () => number) {}

  recibir(texto: string) {
    const m = JSON.parse(texto);
    if (m.v !== 2 || m.t === "estatico") {
      this.estatico = true;
      return;
    }
    if (m.t === "todo") {
      this.estados = { ...m.estados };
      this.ropa = { ...m.ropa };
      this.revision = m.revision;
      this.reconectar = false;
    } else if (m.t === "cambios" || m.t === "vigencia") {
      const esperada = m.t === "cambios" ? m.previa : m.revision;
      if (esperada !== this.revision) {
        this.reconectar = true;
        this.plazoLocal = null;
        return;
      }
      if (m.t === "cambios") {
        Object.assign(this.estados, m.estados);
        Object.assign(this.ropa, m.ropa);
        this.revision = m.revision;
      }
    } else if (m.t !== "sin-fuente") return;
    this.plazoLocal =
      m.fuente === "viva" && m.caducaEn != null
        ? this.reloj() + (m.caducaEn - m.ahora)
        : null;
  }
  confiable() {
    return (
      !this.estatico &&
      !this.reconectar &&
      this.plazoLocal != null &&
      this.reloj() < this.plazoLocal
    );
  }
  /** Lo que muestra la ficha: sin vigencia, «consultar»; sin dato, estática (null). */
  ver(id: string) {
    const e = this.estados[id] ?? this.ropa[id] ?? null;
    return e && !this.confiable() ? "consultar" : e;
  }
}
