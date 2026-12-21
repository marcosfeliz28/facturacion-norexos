// N1-025 paso 3 (SINTÉTICO, sin conectar ni desplegar): caché compartida en el borde
// (Pages Function o Worker) delante de la ruta de vitrina de la API.
// - Una sola copia por punto de presencia: como máximo 1 consulta al origen cada TTL_MS,
//   sin importar cuántas visitas haya, y solo cuando llega una visita (nada en reposo).
// - Pide al origen con If-None-Match: si no cambió, el origen responde 304 y casi no hay egreso.
// - Tiempo de espera; si el origen falla, sirve la última copia buena hasta MAX_VENCIDO_MS
//   marcada «vencido"; pasado eso responde 503 y la tienda usa su copia estática con aviso.
// - Una sola petición en vuelo por instancia: las visitas simultáneas comparten la misma promesa.
export const TTL_MS = 10 * 60_000;
export const MAX_VENCIDO_MS = 30 * 60_000;
export const ESPERA_MS = 4_000;
// Tras un fallo del origen no se reintenta antes de esto: las visitas siguientes no esperan otra vez.
export const PAUSA_FALLO_MS = 60_000;

export interface Copia { body: string; etag: string; obtenida: number }
export interface Almacen { get(): Promise<Copia | null>; put(c: Copia): Promise<void> }
export interface Deps {
  almacen: Almacen;
  origen: (init: { headers: Record<string, string>; signal: AbortSignal }) => Promise<Response>;
  ahora: () => number;
  valido: (raw: unknown) => boolean;
}

let enVuelo: Promise<Copia | null> | null = null;
let ultimoFallo = -Infinity;
export function _reiniciar() { enVuelo = null; ultimoFallo = -Infinity; }

async function refrescar(d: Deps, previa: Copia | null): Promise<Copia | null> {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), ESPERA_MS);
  try {
    const headers: Record<string, string> = previa ? { "if-none-match": previa.etag } : {};
    const r = await d.origen({ headers, signal: ctl.signal });
    if (r.status === 304 && previa) {
      const c = { ...previa, obtenida: d.ahora() };
      await d.almacen.put(c);
      return c;
    }
    if (r.status !== 200) return null;
    const body = await r.text();
    let raw: unknown;
    try { raw = JSON.parse(body); } catch { return null; }
    if (!d.valido(raw)) return null;
    const c = { body, etag: r.headers.get("etag") ?? `"${body.length}-${d.ahora()}"`, obtenida: d.ahora() };
    await d.almacen.put(c);
    return c;
  } catch {
    return null;
  } finally {
    clearTimeout(t);
  }
}

export async function servirCatalogo(req: Request, d: Deps): Promise<Response> {
  const previa = await d.almacen.get();
  let copia = previa;
  let estado: "fresco" | "vencido" = "fresco";
  if (!previa || d.ahora() - previa.obtenida >= TTL_MS) {
    let nueva: Copia | null = null;
    if (d.ahora() - ultimoFallo >= PAUSA_FALLO_MS) {
      enVuelo ??= refrescar(d, previa).finally(() => { enVuelo = null; });
      nueva = await enVuelo;
      if (!nueva) ultimoFallo = d.ahora();
    }
    if (nueva) copia = nueva;
    else if (previa && d.ahora() - previa.obtenida < MAX_VENCIDO_MS) estado = "vencido";
    else copia = null;
  }
  const comunes = { "cache-control": "no-store", "x-catalogo-estado": estado };
  if (!copia) return new Response(JSON.stringify({ error: "sin-catalogo" }), { status: 503, headers: comunes });
  if (req.headers.get("if-none-match") === copia.etag && estado === "fresco")
    return new Response(null, { status: 304, headers: { ...comunes, etag: copia.etag } });
  return new Response(copia.body, { status: 200, headers: { ...comunes, etag: copia.etag, "content-type": "application/json" } });
}
