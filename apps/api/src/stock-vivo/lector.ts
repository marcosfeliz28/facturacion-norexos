// N1-035: lector único de `stock.changed`. No depende del POS (ni de
// RealtimeHub ni de pantallas abiertas): bucle propio sobre una conexión
// dedicada (PrismaClient con connection_limit=1) que guarda un candado de
// sesión. El evento es solo un AVISO de qué variante mirar: el estado se
// calcula con los datos vigentes de la base, igual que la ruta pública.
import { randomUUID } from "node:crypto";
import type { PrismaClient } from "@prisma/client";
import { expiredQty } from "../inventory";
import {
  PUBLIC_PRODUCT_SELECT,
  sellableQty,
  toPublicItem,
  type PublicProductRow,
  type PublicVariantRow,
} from "../public-catalog-core";
import { MAX_PRODUCTS_DEFAULT } from "../public-catalog-config";
import {
  CANDADO_LECTOR,
  ESTADOS,
  LATIDO_MS,
  LOTE_EVENTOS,
  MAX_CAMBIOS_POR_ENVIO,
  RUTA_INGESTA,
  V,
  diferencias,
  estadoDe,
  firmar,
  huella,
  proximaConciliacionRD,
  type ConfigStockVivo,
  type Estado,
} from "./nucleo";

type Db = Pick<PrismaClient, "$queryRaw" | "product" | "variant">;
export type Respuesta = { status: number; json: any };
export type Enviar = (
  cuerpo: string,
  parar?: AbortSignal,
) => Promise<Respuesta>;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MAX_EXTRA = 500;
const unsellable = (
  lots: Parameters<typeof expiredQty>[0],
  category: { requiresExpiry: boolean },
) => Number(expiredQty(lots, category));
const maxProductos = () => {
  const n = Number(process.env.PUBLIC_CATALOG_MAX_PRODUCTS);
  return Number.isSafeInteger(n) && n > 0 ? n : MAX_PRODUCTS_DEFAULT;
};
// Misma selección que la ruta pública, más la sucursal de la variante para
// verificarla (no sale del proceso).
const SELECT = {
  ...PUBLIC_PRODUCT_SELECT,
  branchId: true,
  variants: {
    ...PUBLIC_PRODUCT_SELECT.variants,
    select: { ...PUBLIC_PRODUCT_SELECT.variants.select, branchId: true },
  },
} as const;

export function enviarHttp(
  cfg: Pick<ConfigStockVivo, "url" | "secret">,
  instancia: string,
  ahora: () => number = Date.now,
): Enviar {
  return async (cuerpo, parar) => {
    const ts = String(ahora());
    const r = await fetch(cfg.url + RUTA_INGESTA, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-sv-ts": ts,
        "x-sv-firma": firmar(cfg.secret, ts, cuerpo),
        "x-sv-instancia": instancia,
      },
      body: cuerpo,
      redirect: "error",
      signal: parar
        ? AbortSignal.any([AbortSignal.timeout(10_000), parar])
        : AbortSignal.timeout(10_000),
    });
    let json: any = null;
    try {
      json = await r.json();
    } catch {
      // cuerpo vacío o no JSON
    }
    return { status: r.status, json };
  };
}

class Rechazo extends Error {}
/** Solo nombre y código (el mensaje de Prisma copia datos); los rechazos propios sí. */
export const motivo = (e: unknown) => {
  const x = e as { name?: unknown; code?: unknown; message?: unknown } | null;
  return e instanceof Rechazo
    ? String(x?.message)
    : `name=${String(x?.name ?? "?").slice(0, 60)} code=${String(x?.code ?? "-").slice(0, 30)}`;
};

export class LectorStockVivo {
  readonly instancia = randomUUID();
  activo = false;
  /** Para pruebas y registro: desde qué id leyó la última vez. */
  ultimoDesde: bigint | null = null;
  conciliaciones = 0;
  private seq = 0;
  /** seq del último lote de cambios aplicado (revisión del estado en el receptor). */
  private revision = 0;
  private cursor = 0n;
  private enviado = new Map<string, Estado>();
  /** Ropa aparte: ids Nexora del mapa del receptor y lo confirmado de ellos. */
  private enviadoRopa = new Map<string, Estado>();
  private extra: string[] = [];
  private saludado = false;
  private pendienteConciliar = true;
  private ultimaConciliacion = 0;
  private proximaRD = 0;
  private ultimoEnvio = 0;
  private fallos = 0;
  private detenido = false;
  private timer?: ReturnType<typeof setTimeout>;
  private readonly parada = new AbortController();
  private enCurso?: Promise<void>;
  private readonly enviar: Enviar;
  private readonly ahora: () => number;
  private readonly esperar: (ms: number) => Promise<void>;

  constructor(
    private readonly db: Db,
    private readonly cfg: ConfigStockVivo,
    deps: {
      enviar?: Enviar;
      ahora?: () => number;
      esperar?: (ms: number) => Promise<void>;
    } = {},
  ) {
    this.ahora = deps.ahora ?? Date.now;
    this.enviar = deps.enviar ?? enviarHttp(cfg, this.instancia, this.ahora);
    this.esperar =
      deps.esperar ?? ((ms) => new Promise((r) => setTimeout(r, ms).unref()));
  }

  iniciar() {
    this.programar(0);
  }
  async detener() {
    this.detenido = true;
    this.parada.abort(); // no retrasa el apagado de la API con reintentos
    if (this.timer) clearTimeout(this.timer);
    await this.enCurso;
  }
  private programar(ms: number) {
    if (this.detenido) return;
    this.timer = setTimeout(() => {
      this.enCurso = this.vuelta();
    }, ms);
    this.timer.unref?.();
  }
  /** Una vuelta sin solapes; nunca lanza (vive en el proceso de las cajas). */
  async vuelta() {
    let espera = this.cfg.intervaloMs;
    try {
      espera = await this.paso();
      this.fallos = 0;
    } catch (e) {
      this.fallos++;
      espera = Math.min(60_000, 1000 * 2 ** Math.min(this.fallos, 6));
      // Solo nombre y mensaje corto: nunca cantidades ni cuerpos.
      console.warn(
        `[stock-vivo] vuelta fallida (${this.fallos}): ${motivo(e)}`,
      );
    } finally {
      this.programar(espera);
    }
  }

  /** Un paso del bucle; devuelve cuánto esperar. Público para las pruebas. */
  async paso(): Promise<number> {
    if (!(await this.tengoCandado())) {
      if (this.activo)
        console.warn("[stock-vivo] candado perdido: este lector se detiene");
      this.activo = false;
      this.saludado = false;
      return 30_000;
    }
    this.activo = true;
    if (!this.saludado) await this.saludar();
    const ahora = this.ahora();
    if (
      ahora >= this.proximaRD ||
      ahora - this.ultimaConciliacion >= this.cfg.conciliarCadaMs
    )
      this.pendienteConciliar = true;
    const leidos = await this.leerEventos();
    if (leidos < LOTE_EVENTOS && this.pendienteConciliar)
      await this.conciliar();
    // Con eventos pendientes no está al día: ningún latido la declara viva.
    if (leidos < LOTE_EVENTOS && this.ahora() - this.ultimoEnvio >= LATIDO_MS)
      await this.latido();
    return leidos >= LOTE_EVENTOS ? 0 : this.cfg.intervaloMs;
  }

  /** Candado de sesión; si Prisma reconectó, se vuelve a intentar (puede ganarlo otro). */
  private async tengoCandado() {
    const k = CANDADO_LECTOR;
    const r = await this.db.$queryRaw<{ ok: boolean }[]>`
      SELECT CASE WHEN EXISTS (
        SELECT 1 FROM pg_locks WHERE locktype = 'advisory'
           AND pid = pg_backend_pid() AND classid = 0
           AND objid = ${k}::int8::oid AND objsubid = 1 AND granted)
      THEN true ELSE pg_try_advisory_lock(${k}::int8) END AS ok`;
    return r[0]?.ok === true;
  }

  private async saludar() {
    const r = await this.post({ v: V, tipo: "hola" }, false);
    const entero = (x: unknown) =>
      Number.isSafeInteger(x) && (x as number) >= 0 ? (x as number) : 0;
    this.seq = entero(r.seq);
    this.revision = entero(r.revision);
    const sembrar = (o: unknown) => {
      const m = new Map<string, Estado>();
      if (o && typeof o === "object")
        for (const [id, e] of Object.entries(o))
          if (UUID.test(id) && ESTADOS.includes(e as Estado))
            m.set(id, e as Estado);
      return m;
    };
    this.enviado = sembrar(r.estados);
    this.extra = this.cfg.ropa
      ? (Array.isArray(r.ropa) ? r.ropa : [])
          .filter((x: unknown) => typeof x === "string" && UUID.test(x))
          .slice(0, MAX_EXTRA)
      : [];
    this.enviadoRopa = this.cfg.ropa ? sembrar(r.ropaEstados) : new Map();
    const [mm] = await this.db.$queryRaw<
      { min: bigint | null; max: bigint | null }[]
    >`SELECT min(id) AS min, max(id) AS max FROM "RealtimeEvent"`;
    const c =
      typeof r.cursor === "string" && /^\d{1,19}$/.test(r.cursor)
        ? BigInt(r.cursor)
        : 0n;
    // Cursor caducado: los eventos posteriores pudieron borrarse (retención de
    // 48 h) o la base es otra. Se salta al último y se concilia completa.
    const valido =
      c > 0n &&
      mm?.min != null &&
      mm?.max != null &&
      c >= mm.min - 1n &&
      c <= mm.max;
    if (!valido && c > 0n)
      console.warn("[stock-vivo] cursor caducado: conciliación completa");
    this.cursor = valido ? c : (mm?.max ?? 0n);
    this.pendienteConciliar = true;
    this.saludado = true;
  }

  private async leerEventos() {
    this.ultimoDesde = this.cursor;
    const rows = await this.db.$queryRaw<{ id: bigint; v: string | null }[]>`
      SELECT id, data->>'variantId' AS v FROM "RealtimeEvent"
       WHERE "branchId" = ${this.cfg.rama} AND type = 'stock.changed'
         AND id > ${this.cursor}
       ORDER BY id LIMIT ${LOTE_EVENTOS}`;
    if (!rows.length) return 0;
    const ids = [
      ...new Set(
        rows.map((r) => r.v).filter((v): v is string => !!v && UUID.test(v)),
      ),
    ];
    const nuevos = ids.length
      ? await this.proyectar(ids)
      : {
          catalogo: new Map<string, Estado>(),
          ropa: new Map<string, Estado>(),
        };
    // Ya no se publica (inactiva, de otra sucursal, borrada…) pero se había enviado.
    for (const id of ids) {
      if (!nuevos.catalogo.has(id) && this.enviado.has(id))
        nuevos.catalogo.set(id, "consultar");
      if (!nuevos.ropa.has(id) && this.enviadoRopa.has(id))
        nuevos.ropa.set(id, "consultar");
    }
    await this.publicar(
      diferencias(this.enviado, nuevos.catalogo, false),
      diferencias(this.enviadoRopa, nuevos.ropa, false),
      rows[rows.length - 1]!.id,
      rows.length < LOTE_EVENTOS, // con más eventos pendientes, el lote no está al día
    );
    return rows.length;
  }

  private async conciliar() {
    const [mm] = await this.db.$queryRaw<{ max: bigint | null }[]>`
      SELECT max(id) AS max FROM "RealtimeEvent"`;
    const hasta =
      mm?.max != null && mm.max > this.cursor ? mm.max : this.cursor;
    const nuevos = await this.proyectar(null);
    await this.publicar(
      diferencias(this.enviado, nuevos.catalogo, true),
      diferencias(this.enviadoRopa, nuevos.ropa, true),
      hasta,
      true,
    );
    const ahora = this.ahora();
    this.pendienteConciliar = false;
    this.ultimaConciliacion = ahora;
    this.proximaRD = proximaConciliacionRD(ahora);
    this.conciliaciones++;
  }

  /** Estado vigente de lo publicado (todas, o solo `ids`), sin cantidades. */
  async proyectar(ids: string[] | null) {
    const rama = this.cfg.rama;
    const out = new Map<string, Estado>();
    const ropa = new Map<string, Estado>();
    let descartadas = 0;
    const rows = await this.db.product.findMany({
      ...(ids ? {} : { take: maxProductos() }),
      where: {
        active: true,
        isKit: false,
        unit: { not: "servicio" },
        // Con ids no se filtra la sucursal en SQL: se verifica abajo y se registra.
        ...(ids
          ? { variants: { some: { id: { in: ids } } } }
          : { branchId: rama }),
      },
      select: SELECT,
      orderBy: { name: "asc" },
    });
    for (const p of rows) {
      let item;
      try {
        item = toPublicItem(p as unknown as PublicProductRow, unsellable);
      } catch {
        item = null;
      }
      if (!item) continue;
      for (const v of p.variants) {
        if (v.branchId !== rama || p.branchId !== rama) {
          if (!ids || ids.includes(v.id)) descartadas++;
          continue;
        }
        // Procedencia: una variante del mapa de Ropa nunca sale como catálogo.
        if (this.extra.includes(v.id)) continue;
        out.set(v.id, this.estadoSeguro(true, v, p.category));
      }
    }
    const extra = ids ? ids.filter((i) => this.extra.includes(i)) : this.extra;
    if (extra.length) {
      const vs = await this.db.variant.findMany({
        where: { id: { in: extra } },
        select: {
          id: true,
          branchId: true,
          active: true,
          price: true,
          stock: true,
          lots: {
            where: { qty: { gt: 0 } },
            select: { qty: true, expiryDate: true },
          },
          product: {
            select: {
              active: true,
              isKit: true,
              unit: true,
              branchId: true,
              category: { select: { requiresExpiry: true } },
            },
          },
        },
      });
      for (const v of vs) {
        if (v.branchId !== rama || v.product.branchId !== rama) {
          descartadas++;
          continue;
        }
        const publicada =
          v.active &&
          v.product.active &&
          !v.product.isKit &&
          v.product.unit !== "servicio";
        ropa.set(v.id, this.estadoSeguro(publicada, v, v.product.category));
      }
    }
    if (descartadas)
      console.warn(
        `[stock-vivo] ${descartadas} variante(s) descartadas: sucursal distinta de la web`,
      );
    return { catalogo: out, ropa };
  }

  private estadoSeguro(
    publicada: boolean,
    v: Pick<PublicVariantRow, "price" | "stock" | "lots">,
    category: { requiresExpiry: boolean },
  ): Estado {
    try {
      return estadoDe({
        publicada,
        price: Number(String(v.price)),
        sellable: sellableQty(v as PublicVariantRow, category, unsellable),
      });
    } catch {
      return "consultar";
    }
  }

  /**
   * Envía por lotes. Solo la última parte lleva `fin` (y solo si `alDia`): las
   * partes previas no verifican la fuente. El cursor, la revisión y la
   * deduplicación solo avanzan con el acuse del lote esperado.
   */
  private async publicar(
    cambios: { id: string; estado: Estado }[],
    ropa: { id: string; estado: Estado }[],
    hasta: bigint,
    alDia: boolean,
  ) {
    const todos = [
      ...cambios.map((c) => ({ ...c, ropa: false })),
      ...ropa.map((c) => ({ ...c, ropa: true })),
    ];
    for (let i = 0; i < todos.length; i += MAX_CAMBIOS_POR_ENVIO) {
      const parte = todos.slice(i, i + MAX_CAMBIOS_POR_ENVIO);
      const ultimo = i + MAX_CAMBIOS_POR_ENVIO >= todos.length;
      const solo = (r: boolean) =>
        parte
          .filter((c) => c.ropa === r)
          .map(({ id, estado }) => ({ id, estado }));
      const seq = this.seq + 1;
      await this.post({
        v: V,
        tipo: "cambios",
        seq,
        cursor: String(ultimo ? hasta : this.cursor),
        fin: ultimo && alDia,
        cambios: solo(false),
        ropa: solo(true),
      });
      this.revision = seq;
      if (ultimo && alDia) this.ultimoEnvio = this.ahora();
      for (const c of parte)
        (c.ropa ? this.enviadoRopa : this.enviado).set(c.id, c.estado);
    }
    this.cursor = hasta;
  }

  private async latido() {
    await this.post({
      v: V,
      tipo: "latido",
      seq: this.seq + 1,
      cursor: String(this.cursor),
      revision: this.revision,
    });
    this.ultimoEnvio = this.ahora();
  }

  /** POST firmado con reintentos y retroceso; el seq no cambia entre reintentos. */
  private async post(obj: Record<string, unknown>, conSeq = true) {
    const cuerpo = JSON.stringify(obj);
    let ultimoError: unknown;
    for (let intento = 0; intento < 4; intento++) {
      if (this.detenido) throw new Rechazo("lector detenido");
      if (intento) await this.esperar(Math.min(4000, 500 * 2 ** (intento - 1)));
      try {
        const r = await this.enviar(cuerpo, this.parada.signal);
        if (r.status === 200) {
          if (!conSeq) return r.json ?? {};
          // Acuse del lote ESPERADO: mismo seq, misma huella y todo aplicado.
          const a = r.json;
          const n =
            ((obj.cambios as unknown[] | undefined)?.length ?? 0) +
            ((obj.ropa as unknown[] | undefined)?.length ?? 0);
          if (
            a?.ok !== true ||
            a.seq !== obj.seq ||
            a.lote !== huella(cuerpo) ||
            a.aplicados !== n
          ) {
            this.saludado = false; // nada avanza: se vuelve a saludar y conciliar
            throw new Rechazo("acuse inesperado");
          }
          this.seq = obj.seq as number;
          return a;
        }
        if (r.status === 409) {
          // Otro lector o un envío perdido: se vuelve a saludar y a sembrar.
          this.saludado = false;
          throw new Rechazo("seq desfasado (409)");
        }
        if (r.status >= 400 && r.status < 500) {
          // P. ej., el mapa de Ropa cambió en el borde: se vuelve a saludar.
          this.saludado = false;
          throw new Rechazo(`receptor rechazó el envío (${r.status})`);
        }
        ultimoError = new Error(`receptor respondió ${r.status}`);
      } catch (e) {
        if (e instanceof Rechazo) throw e;
        ultimoError = e;
      }
    }
    throw ultimoError;
  }
}
