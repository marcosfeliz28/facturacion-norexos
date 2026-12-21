// N1-025 paso 3: pruebas SINTÉTICAS de la caché de borde (fetch simulado, sin red).
import { beforeEach, describe, expect, it } from "vitest";
import { ESPERA_MS, MAX_VENCIDO_MS, TTL_MS, _reiniciar, servirCatalogo, type Copia, type Deps } from "./catalogo-borde";

const feed = (p: number) => JSON.stringify({ updatedAt: "2026-12-21T12:00:00.000Z", items: [{ id: "a", variants: [{ id: "a1", price: p }] }] });
function montar() {
  let reloj = 1_000_000;
  let guardada: Copia | null = null;
  const llamadas: Record<string, string>[] = [];
  let modo: "ok" | "304" | "500" | "lento" | "basura" = "ok";
  let precio = 1000;
  const d: Deps = {
    ahora: () => reloj,
    valido: (raw) => !!raw && Array.isArray((raw as { items?: unknown }).items),
    almacen: { get: async () => guardada, put: async (c) => { guardada = c; } },
    origen: async ({ headers, signal }) => {
      llamadas.push(headers);
      if (modo === "lento") return new Promise((_, rej) => signal.addEventListener("abort", () => rej(new Error("abort"))));
      if (modo === "500") return new Response("x", { status: 500 });
      if (modo === "basura") return new Response("<html>", { status: 200 });
      if (modo === "304" && headers["if-none-match"]) return new Response(null, { status: 304 });
      return new Response(feed(precio), { status: 200, headers: { etag: `"v${precio}"` } });
    },
  };
  return {
    d, llamadas,
    avanzar: (ms: number) => { reloj += ms; },
    set modo(m: typeof modo) { modo = m; },
    set precio(p: number) { precio = p; },
    get guardada() { return guardada; },
  };
}
const pedir = (d: Deps, etag?: string) => servirCatalogo(new Request("https://macgen.store/catalogo-vivo", { headers: etag ? { "if-none-match": etag } : {} }), d);

beforeEach(() => _reiniciar());

describe("caché de borde del catálogo (sintético)", () => {
  it("100 visitas dentro del TTL = 1 sola consulta al origen", async () => {
    const m = montar();
    for (let i = 0; i < 100; i++) { await pedir(m.d); m.avanzar(5_000); }
    expect(m.llamadas.length).toBe(1);
  });

  it("50 visitas simultáneas comparten una sola petición en vuelo", async () => {
    const m = montar();
    const r = await Promise.all(Array.from({ length: 50 }, () => pedir(m.d)));
    expect(r.every((x) => x.status === 200)).toBe(true);
    expect(m.llamadas.length).toBe(1);
  });

  it("sin visitas no hay consultas; vencido el TTL, la siguiente visita revalida con ETag y el 304 no trae cuerpo", async () => {
    const m = montar();
    await pedir(m.d);
    m.avanzar(3 * TTL_MS);
    expect(m.llamadas.length).toBe(1);
    m.modo = "304";
    const r = await pedir(m.d);
    expect(m.llamadas.length).toBe(2);
    expect(m.llamadas[1]["if-none-match"]).toBe('"v1000"');
    expect(r.status).toBe(200);
    expect(r.headers.get("x-catalogo-estado")).toBe("fresco");
  });

  it("el navegador con ETag igual recibe 304; un cambio de precio en el origen llega en el siguiente ciclo", async () => {
    const m = montar();
    const r1 = await pedir(m.d);
    expect((await pedir(m.d, r1.headers.get("etag")!)).status).toBe(304);
    m.precio = 1100;
    m.avanzar(TTL_MS);
    const r2 = await pedir(m.d, r1.headers.get("etag")!);
    expect(r2.status).toBe(200);
    expect(JSON.parse(await r2.text()).items[0].variants[0].price).toBe(1100);
  });

  it("origen lento: corta a los ESPERA_MS y sirve la copia previa marcada «vencido» (nunca como fresca)", async () => {
    const m = montar();
    await pedir(m.d);
    m.avanzar(TTL_MS);
    m.modo = "lento";
    const t0 = Date.now();
    const r = await pedir(m.d);
    expect(Date.now() - t0).toBeLessThan(ESPERA_MS + 1_000);
    expect(r.status).toBe(200);
    expect(r.headers.get("x-catalogo-estado")).toBe("vencido");
    // La visita siguiente no vuelve a esperar al origen (pausa tras fallo) y tampoco recibe 304.
    const t1 = Date.now();
    const r2 = await pedir(m.d, r.headers.get("etag")!);
    expect(Date.now() - t1).toBeLessThan(500);
    expect(r2.status).toBe(200);
    expect(r2.headers.get("x-catalogo-estado")).toBe("vencido");
    expect(m.llamadas.length).toBe(2);
  }, ESPERA_MS + 3_000);

  it("origen caído más allá de MAX_VENCIDO: 503 para que la tienda use su copia estática con aviso", async () => {
    const m = montar();
    await pedir(m.d);
    m.modo = "500";
    m.avanzar(MAX_VENCIDO_MS);
    const r = await pedir(m.d);
    expect(r.status).toBe(503);
  });

  it("respuesta inválida del origen no reemplaza la copia buena", async () => {
    const m = montar();
    await pedir(m.d);
    const antes = m.guardada;
    m.avanzar(TTL_MS);
    m.modo = "basura";
    const r = await pedir(m.d);
    expect(r.headers.get("x-catalogo-estado")).toBe("vencido");
    expect(m.guardada).toBe(antes);
  });

  it("sin copia y sin origen: 503 (nunca un catálogo vacío)", async () => {
    const m = montar();
    m.modo = "500";
    expect((await pedir(m.d)).status).toBe(503);
  });
});

// N1-027: reserva de Dot. La memoria de cada instancia NO coordina entre instancias del mismo
// punto de presencia ni sobrevive a un arranque en frío: esto mide la duplicación real de B.
describe("B con varias instancias (reserva N1-027)", () => {
  it("5 instancias (módulos separados) que ven la copia vencida a la vez hacen 5 consultas: B NO garantiza P×144", async () => {
    const { vi } = await import("vitest");
    let reloj = 1_000_000;
    let guardada: Copia | null = null;
    let llamadas = 0;
    const deps = (): Deps => ({
      ahora: () => reloj,
      valido: () => true,
      almacen: { get: async () => guardada, put: async (c) => { guardada = c; } },
      origen: async () => { llamadas++; await new Promise((r) => setTimeout(r, 20)); return new Response('{"items":[]}', { status: 200, headers: { etag: '"x"' } }); },
    });
    const instancias = [];
    for (let i = 0; i < 5; i++) { vi.resetModules(); instancias.push(await import("./catalogo-borde")); }
    await instancias[0].servirCatalogo(new Request("https://x/"), deps());
    reloj += TTL_MS;
    llamadas = 0;
    await Promise.all(instancias.map((b) => b.servirCatalogo(new Request("https://x/"), deps())));
    expect(llamadas).toBe(5);
    // y con el origen caído, cada instancia (o cada arranque en frío) reintenta por su cuenta
    reloj += TTL_MS;
    llamadas = 0;
    const caido = (): Deps => ({ ...deps(), origen: async () => { llamadas++; return new Response("x", { status: 500 }); } });
    for (let minuto = 0; minuto < 10; minuto++) { await Promise.all(instancias.map((b) => b.servirCatalogo(new Request("https://x/"), caido()))); reloj += 60_000; }
    expect(llamadas).toBe(50); // 5 instancias × 10 reintentos (1/min): la pausa de 60 s es por instancia
  });
});
