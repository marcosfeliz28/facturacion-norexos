// N1-027 (SINTÉTICO, sin conectar ni desplegar): instantánea única global.
// Un Worker con Cron Trigger (cada 10 min) es el ÚNICO que consulta al origen; guarda la
// copia en Workers KV. Las visitas solo leen KV y nunca llaman al origen.
// Cota estricta: consultas al origen ≤ ejecuciones del cron (144/día), sin importar
// visitas, instancias, puntos de presencia, arranques en frío ni caídas.
// Cupo gratis verificado en la doc de Cloudflare (21-dic-2026): Workers 100.000 peticiones/día,
// 5 Cron Triggers por cuenta; KV 100.000 lecturas/día, 1.000 escrituras/día, 1 escritura/s por clave.
export const CRON_MS = 10 * 60_000;
export const FRESCO_MS = CRON_MS + 5 * 60_000; // un ciclo + margen de consistencia de KV
export const MAX_VENCIDO_MS = 30 * 60_000;
export const ESPERA_MS = 4_000;
export const CLAVE = "catalogo-vivo";

export interface Meta { etag: string; obtenida: number }
/** Forma de KV getWithMetadata/put(…, { metadata }): el cuerpo se guarda como texto tal cual y
 *  los datos de control van en metadata (≤ 1 KB), así la visita no hace JSON.parse del catálogo. */
export interface Kv {
  get(k: string): Promise<{ value: string; metadata: Meta } | null>;
  put(k: string, v: string, metadata: Meta): Promise<void>;
}

/** Lo ejecuta SOLO el cron. Hace exactamente 1 petición al origen. */
export async function refrescarSnapshot(d: {
  kv: Kv; ahora: () => number; valido: (raw: unknown) => boolean;
  origen: (init: { headers: Record<string, string>; signal: AbortSignal }) => Promise<Response>;
}): Promise<"nuevo" | "igual" | "fallo"> {
  let previa: { value: string; metadata: Meta } | null = null;
  try { previa = await d.kv.get(CLAVE); } catch { previa = null; }
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), ESPERA_MS);
  try {
    const r = await d.origen({ headers: previa ? { "if-none-match": previa.metadata.etag } : {}, signal: ctl.signal });
    if (r.status === 304 && previa) {
      await d.kv.put(CLAVE, previa.value, { ...previa.metadata, obtenida: d.ahora() });
      return "igual";
    }
    if (r.status !== 200) return "fallo";
    const body = await r.text();
    let raw: unknown;
    try { raw = JSON.parse(body); } catch { return "fallo"; }
    if (!d.valido(raw)) return "fallo";
    await d.kv.put(CLAVE, body, { etag: r.headers.get("etag") ?? `"${body.length}-${d.ahora()}"`, obtenida: d.ahora() });
    return "nuevo";
  } catch {
    return "fallo"; // origen caído, tiempo agotado o KV rechazó la escritura: la copia previa queda
  } finally {
    clearTimeout(t);
  }
}

/** Lo ejecuta cada visita (Pages Function). Nunca llama al origen. */
export async function servirSnapshot(req: Request, d: { kv: Kv; ahora: () => number }): Promise<Response> {
  let s: { value: string; metadata: Meta } | null = null;
  try { s = await d.kv.get(CLAVE); } catch { s = null; }
  const edad = s ? d.ahora() - s.metadata.obtenida : Infinity;
  if (!s || edad >= MAX_VENCIDO_MS)
    return new Response(JSON.stringify({ error: "sin-catalogo" }), { status: 503, headers: { "cache-control": "no-store" } });
  const estado = edad < FRESCO_MS ? "fresco" : "vencido";
  const h = { "cache-control": "no-store", "x-catalogo-estado": estado, etag: s.metadata.etag, "content-type": "application/json" };
  if (estado === "fresco" && req.headers.get("if-none-match") === s.metadata.etag) return new Response(null, { status: 304, headers: h });
  return new Response(s.value, { status: 200, headers: h });
}
