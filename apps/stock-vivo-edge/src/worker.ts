// N1-035/036: cascarón Worker + Durable Object (SQLite, WebSocket Hibernation).
// SOLO CÓDIGO, NO DESPLEGADO y NO PROBADO en workerd: la lógica probada vive
// en receptor.ts. Tipos mínimos propios para no añadir @cloudflare/workers-types.
import { Receptor, type Almacen, type Socket, type Tx } from "./receptor";

type WS = Socket & { accept?(): void };
interface DOTx {
  get<T>(k: string): Promise<T | undefined>;
  put(e: Record<string, unknown>): Promise<void>;
  list<T>(o: { prefix: string }): Promise<Map<string, T>>;
}
interface DOState {
  storage: DOTx & {
    setAlarm(t: number): Promise<void>;
    transaction<T>(f: (txn: DOTx) => Promise<T>): Promise<T>;
  };
  acceptWebSocket(ws: WS): void;
  getWebSockets(): WS[];
}
interface Env {
  STOCK_VIVO: {
    idFromName(n: string): unknown;
    get(id: unknown): { fetch(r: Request): Promise<Response> };
  };
  STOCK_VIVO_SECRET: string;
  ROPA_MAPA?: string;
  ROPA_FICHAS?: string;
  STOCK_VIVO_EDGE?: string;
  ORIGENES?: string;
}
declare const WebSocketPair: { new (): { 0: WS; 1: WS } };

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), {
    status,
    headers: {
      "content-type": "application/json",
      "cache-control": "no-store",
    },
  });

export default {
  async fetch(req: Request, env: Env) {
    const { pathname } = new URL(req.url);
    if (pathname !== "/ingest" && pathname !== "/ws") return json(404, {});
    // Un solo objeto: un solo estado y un solo seq.
    return env.STOCK_VIVO.get(env.STOCK_VIVO.idFromName("macgen")).fetch(req);
  },
};

export class StockVivoDO {
  private readonly r: Receptor;
  constructor(
    private readonly ctx: DOState,
    env: Env,
  ) {
    const s = ctx.storage;
    const vista = (x: DOTx): Tx => ({
      get: (k) => x.get(k),
      put: (e) => x.put(e),
      list: (p) => x.list({ prefix: p }),
    });
    const almacen: Almacen = {
      ...vista(s),
      setAlarm: (t) => s.setAlarm(t),
      transaccion: (f) => s.transaction((txn) => f(vista(txn))),
    };
    this.r = new Receptor(almacen, {
      secreto: env.STOCK_VIVO_SECRET ?? "",
      encendidoVar: env.STOCK_VIVO_EDGE?.trim() === "on",
      ropaMapa: env.ROPA_MAPA,
      ropaFichas: env.ROPA_FICHAS,
      origenes: (env.ORIGENES ?? "")
        .split(",")
        .map((o) => o.trim())
        .filter(Boolean),
      ahora: () => Date.now(),
      sockets: () => ctx.getWebSockets(),
    });
  }
  async fetch(req: Request) {
    const { pathname } = new URL(req.url);
    if (pathname === "/ingest" && req.method === "POST") {
      const cuerpo = await req.text();
      if (cuerpo.length > 256_000) return json(413, {});
      const out = await this.r.ingesta(
        cuerpo,
        req.headers.get("x-sv-ts") ?? "",
        req.headers.get("x-sv-firma") ?? "",
      );
      return json(out.status, out.body);
    }
    if (pathname === "/ws" && req.headers.get("upgrade") === "websocket") {
      const out = await this.r.conectar(req.headers.get("origin"));
      if (!("aceptar" in out)) return json(out.status, out.body);
      const par = new WebSocketPair();
      this.ctx.acceptWebSocket(par[1]);
      par[1].send(out.aceptar);
      return new Response(null, {
        status: 101,
        webSocket: par[0],
      } as ResponseInit);
    }
    return json(405, {});
  }
  // Las pestañas no mandan nada: lo que llegue se ignora.
  webSocketMessage() {}
  webSocketClose(ws: WS) {
    try {
      ws.close(1000, "");
    } catch {
      // ya cerrada
    }
  }
  alarm() {
    return this.r.alarma();
  }
}
