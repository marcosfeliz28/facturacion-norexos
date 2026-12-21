// N1-027: pruebas SINTÉTICAS (KV y origen simulados, sin red) de la cota real de consultas.
import { describe, expect, it } from "vitest";
import { CLAVE, CRON_MS, FRESCO_MS, MAX_VENCIDO_MS, refrescarSnapshot, servirSnapshot, type Kv } from "./catalogo-snapshot";
import { fusionar, AVISO_VENCIDO, type CatalogoV, type FichaV } from "./catalogo-vivo-politica";

const feed = (p: number) => JSON.stringify({ updatedAt: "2026-12-21T12:00:00.000Z", items: [{ id: "a", variants: [{ id: "a1", price: p }] }] });
function mundo() {
  let reloj = 1_000_000;
  const datos = new Map<string, { value: string; metadata: { etag: string; obtenida: number } }>();
  let kvCae = false;
  let kvEscrituraCae = false;
  const cuenta = { origen: 0, lecturas: 0, escrituras: 0 };
  let modo: "ok" | "304" | "500" | "lento" = "ok";
  let precio = 1000;
  const kv: Kv = {
    get: async (k) => { cuenta.lecturas++; if (kvCae) throw new Error("kv"); return datos.get(k) ?? null; },
    put: async (k, v, metadata) => { if (kvCae || kvEscrituraCae) throw new Error("kv"); cuenta.escrituras++; datos.set(k, { value: v, metadata }); },
  };
  const origen = async ({ headers, signal }: { headers: Record<string, string>; signal: AbortSignal }) => {
    cuenta.origen++;
    if (modo === "lento") return new Promise<Response>((_, rej) => signal.addEventListener("abort", () => rej(new Error("abort"))));
    if (modo === "500") return new Response("x", { status: 500 });
    if (modo === "304" && headers["if-none-match"]) return new Response(null, { status: 304 });
    return new Response(feed(precio), { status: 200, headers: { etag: `"v${precio}"` } });
  };
  const valido = (raw: unknown) => !!raw && Array.isArray((raw as { items?: unknown }).items);
  return {
    cuenta, datos,
    ahora: () => reloj,
    avanzar: (ms: number) => { reloj += ms; },
    cron: () => refrescarSnapshot({ kv, ahora: () => reloj, origen, valido }),
    visita: (etag?: string) => servirSnapshot(new Request("https://macgen.store/catalogo-vivo", { headers: etag ? { "if-none-match": etag } : {} }), { kv, ahora: () => reloj }),
    set modo(m: typeof modo) { modo = m; },
    set precio(p: number) { precio = p; },
    set kvCae(v: boolean) { kvCae = v; },
    set kvEscrituraCae(v: boolean) { kvEscrituraCae = v; },
  };
}

describe("instantánea única (cron + KV), sintético", () => {
  it("un día: 10 instancias × 1.000 visitas y 144 ejecuciones del cron = exactamente 144 consultas al origen", async () => {
    const m = mundo();
    m.modo = "304";
    for (let ciclo = 0; ciclo < 144; ciclo++) {
      await m.cron();
      // 10 «instancias» (incluye arranques en frío: no tienen memoria propia) atienden visitas en el ciclo
      await Promise.all(Array.from({ length: 10 }, async () => { for (let i = 0; i < 7; i++) await m.visita(); }));
      m.avanzar(CRON_MS);
    }
    expect(m.cuenta.origen).toBe(144);
    expect(m.cuenta.escrituras).toBeLessThanOrEqual(144); // < 1.000/día del plan gratis
    expect(m.cuenta.lecturas).toBeLessThan(100_000);
  });

  it("caída del origen 24 h: siguen siendo como máximo 144 consultas (sin reintentos por visita)", async () => {
    const m = mundo();
    await m.cron();
    m.modo = "500";
    for (let c = 0; c < 144; c++) { await m.cron(); for (let i = 0; i < 50; i++) await m.visita(); m.avanzar(CRON_MS); }
    expect(m.cuenta.origen).toBe(145);
  });

  it("durante la caída: fresco → vencido (nunca fresco) → 503 pasado MAX_VENCIDO", async () => {
    const m = mundo();
    await m.cron();
    m.modo = "500";
    expect((await m.visita()).headers.get("x-catalogo-estado")).toBe("fresco");
    m.avanzar(FRESCO_MS);
    await m.cron();
    const r = await m.visita();
    expect(r.status).toBe(200);
    expect(r.headers.get("x-catalogo-estado")).toBe("vencido");
    expect((await m.visita(r.headers.get("etag")!)).status).toBe(200); // vencido nunca responde 304
    m.avanzar(MAX_VENCIDO_MS);
    expect((await m.visita()).status).toBe(503);
  });

  it("origen lento: el cron corta y conserva la copia; las visitas no esperan al origen", async () => {
    const m = mundo();
    await m.cron();
    m.modo = "lento";
    expect(await m.cron()).toBe("fallo");
    const t0 = Date.now();
    await m.visita();
    expect(Date.now() - t0).toBeLessThan(200);
  }, 8_000);

  it("KV rechaza lecturas: la visita da 503 sin tocar el origen", async () => {
    const m = mundo();
    await m.cron();
    const antes = m.cuenta.origen;
    m.kvCae = true;
    expect((await m.visita()).status).toBe(503);
    expect(m.cuenta.origen).toBe(antes);
  });

  it("KV rechaza escrituras: el cron informa fallo, no reintenta y la copia previa envejece hasta 503", async () => {
    const m = mundo();
    await m.cron();
    m.kvEscrituraCae = true;
    m.precio = 1100;
    m.avanzar(CRON_MS);
    expect(await m.cron()).toBe("fallo");
    expect(m.cuenta.origen).toBe(2);
    m.avanzar(MAX_VENCIDO_MS);
    expect((await m.visita()).status).toBe(503);
  });

  it("un cambio de precio llega en el siguiente ciclo; con ETag igual la visita recibe 304", async () => {
    const m = mundo();
    await m.cron();
    const r1 = await m.visita();
    expect((await m.visita(r1.headers.get("etag")!)).status).toBe(304);
    m.precio = 1200;
    m.avanzar(CRON_MS);
    await m.cron();
    const r2 = await m.visita(r1.headers.get("etag")!);
    expect(JSON.parse(await r2.text()).items[0].variants[0].price).toBe(1200);
  });

  it("respuesta inválida no reemplaza la copia buena", async () => {
    const m = mundo();
    await m.cron();
    const antes = m.datos.get(CLAVE);
    m.modo = "500";
    await m.cron();
    expect(m.datos.get(CLAVE)).toBe(antes);
  });
});

describe("política con feed «vencido»", () => {
  type F = FichaV;
  const est: CatalogoV<F> = { updatedAt: "2026-12-21T10:00:00.000Z", items: [
    { id: "a", slug: "ficha-a", area: "suplementos", imageUrl: "/a.webp", variants: [{ id: "a1", price: 1000, availability: "disponible" }, { id: "a2", price: 900, availability: "disponible" }] },
    { id: "r", slug: "ficha-r", area: "ropa", imageUrl: "/r.webp", variants: [{ id: "r1", price: 1500, availability: "disponible" }] },
  ] } as unknown as CatalogoV<F>;
  const fv = { updatedAt: "2026-12-21T11:00:00.000Z", items: [
    { id: "a", slug: "ficha-a", area: "suplementos", name: "A", brand: "M", description: "", category: "C", imageUrl: null,
      variants: [{ id: "a1", label: "a1", attributes: {}, price: 1100, availability: "agotado" }, { id: "a2", label: "a2", attributes: {}, price: 900, availability: "disponible" }] },
    { id: "n", slug: "ficha-n", area: "suplementos", name: "N", brand: "M", description: "", category: "C", imageUrl: null,
      variants: [{ id: "n1", label: "n1", attributes: {}, price: 500, availability: "disponible" }] },
  ] };

  it("con todo en vivo encendido, un feed vencido NO cotiza la diferencia: pasa a «consultar», sin altas y con aviso", () => {
    const r = fusionar(est, fv, { aprobados: new Set(["n"]), precioEnVivo: true, disponibilidadEnVivo: true, vencido: true });
    const a1 = r.catalogo.items[0].variants[0];
    expect(a1.price).toBe(1000);
    expect(r.consultar.has("a1")).toBe(true);
    expect(r.consultar.has("a2")).toBe(false);
    expect(r.catalogo.items.some((p) => p.id === "n")).toBe(false);
    expect(r.catalogo.items[1]).toBe(est.items[1]);
    expect(r.aviso).toBe(AVISO_VENCIDO);
  });
});
