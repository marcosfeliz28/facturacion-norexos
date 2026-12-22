// N1-035: partes puras del lector y el interruptor de arranque.
import { readdirSync, readFileSync } from "node:fs";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  configInvalida,
  configStockVivo,
  diferencias,
  estadoDe,
  proximaConciliacionRD,
  urlValida,
  type Estado,
} from "../apps/api/src/stock-vivo/nucleo";
import {
  arrancarStockVivo,
  urlDedicada,
} from "../apps/api/src/stock-vivo/worker";
import { LectorStockVivo, motivo } from "../apps/api/src/stock-vivo/lector";

afterEach(() => vi.restoreAllMocks());

describe("stock vivo · interruptor (apagado por defecto)", () => {
  it("sin STOCK_VIVO_ENABLED=on no crea lector, conexión ni temporizador", async () => {
    const crear = vi.fn();
    const timeout = vi.spyOn(globalThis, "setTimeout");
    const interval = vi.spyOn(globalThis, "setInterval");
    for (const v of [undefined, "", "off", "true", "ON ", "1"])
      expect(
        await arrancarStockVivo(
          {
            STOCK_VIVO_ENABLED: v,
            STOCK_VIVO_URL: "https://x.example",
            STOCK_VIVO_SECRET: "s".repeat(40),
          },
          crear,
        ),
      ).toBeUndefined();
    expect(crear).not.toHaveBeenCalled();
    expect(timeout).not.toHaveBeenCalled();
    expect(interval).not.toHaveBeenCalled();
  });
  it("encendido con URL o secreto inválidos tampoco arranca", async () => {
    const crear = vi.fn();
    vi.spyOn(console, "warn").mockImplementation(() => {});
    await arrancarStockVivo(
      {
        STOCK_VIVO_ENABLED: "on",
        STOCK_VIVO_URL: "http://x.example",
        STOCK_VIVO_SECRET: "s".repeat(40),
      },
      crear,
    );
    await arrancarStockVivo(
      {
        STOCK_VIVO_ENABLED: "on",
        STOCK_VIVO_URL: "https://x.example",
        STOCK_VIVO_SECRET: "corto",
      },
      crear,
    );
    expect(crear).not.toHaveBeenCalled();
    const ok = vi.fn(async () => async () => {});
    expect(
      await arrancarStockVivo(
        {
          STOCK_VIVO_ENABLED: "on",
          STOCK_VIVO_URL: "https://x.example",
          STOCK_VIVO_SECRET: "s".repeat(40),
        },
        ok,
      ),
    ).toBeTypeOf("function");
    expect(ok).toHaveBeenCalledOnce();
  });
  it("no registra rutas: ningún controlador en stock-vivo ni en el borde", () => {
    for (const dir of ["apps/api/src/stock-vivo"])
      for (const f of readdirSync(dir))
        expect(readFileSync(`${dir}/${f}`, "utf8")).not.toMatch(
          /@Controller|@Get|@Post/,
        );
  });
});

describe("stock vivo · núcleo", () => {
  it("config: rama web por defecto «main», intervalo 1–2 s, Ropa apagada", () => {
    const c = configStockVivo({});
    expect(c).toMatchObject({
      enabled: false,
      rama: "main",
      intervaloMs: 1500,
      ropa: false,
    });
    expect(
      configStockVivo({ STOCK_VIVO_INTERVALO_MS: "5000" }).intervaloMs,
    ).toBe(1500);
    expect(configStockVivo({ PUBLIC_CATALOG_BRANCH: "web2" }).rama).toBe(
      "web2",
    );
    expect(
      configInvalida({
        ...c,
        url: "https://a.example",
        secret: "s".repeat(32),
      }),
    ).toBeNull();
  });
  it("solo https (o localhost en pruebas), sin usuario en la URL", () => {
    expect(urlValida("https://a.example")).toBe(true);
    expect(urlValida("http://127.0.0.1:9")).toBe(true);
    expect(urlValida("http://a.example")).toBe(false);
    expect(urlValida("https://u:p@a.example")).toBe(false);
  });
  it("estado: el corte de la ruta pública; precio 0, no publicada o dato dudoso → consultar", () => {
    expect(estadoDe({ publicada: true, price: 100, sellable: 0 })).toBe(
      "agotado",
    );
    expect(estadoDe({ publicada: true, price: 100, sellable: 3 })).toBe(
      "pocas",
    );
    expect(estadoDe({ publicada: true, price: 100, sellable: 4 })).toBe(
      "disponible",
    );
    expect(estadoDe({ publicada: true, price: 0, sellable: 9 })).toBe(
      "consultar",
    );
    expect(estadoDe({ publicada: false, price: 100, sellable: 9 })).toBe(
      "consultar",
    );
    expect(estadoDe({ publicada: true, price: 100, sellable: NaN })).toBe(
      "consultar",
    );
    expect(estadoDe({ publicada: true, price: NaN, sellable: 9 })).toBe(
      "consultar",
    );
  });
  it("deduplicación: solo lo que cambia; en la completa, lo ausente pasa a consultar", () => {
    const enviado = new Map<string, Estado>([
      ["a", "pocas"],
      ["b", "agotado"],
      ["c", "consultar"],
    ]);
    const nuevos = new Map<string, Estado>([
      ["a", "pocas"],
      ["d", "disponible"],
    ]);
    expect(diferencias(enviado, nuevos, false)).toEqual([
      { id: "d", estado: "disponible" },
    ]);
    expect(diferencias(enviado, nuevos, true)).toEqual([
      { id: "d", estado: "disponible" },
      { id: "b", estado: "consultar" },
    ]);
  });
  it("conciliación diaria a las 00:05 de Santo Domingo (04:05 UTC)", () => {
    const t = Date.UTC(2026, 11, 22, 3, 0);
    expect(new Date(proximaConciliacionRD(t)).toISOString()).toBe(
      "2026-12-22T04:05:00.000Z",
    );
    expect(
      new Date(
        proximaConciliacionRD(Date.UTC(2026, 11, 22, 4, 5)),
      ).toISOString(),
    ).toBe("2026-12-23T04:05:00.000Z");
  });
  it("conexión dedicada: una sola conexión, sin perder los demás parámetros", () => {
    const u = urlDedicada(
      "postgresql://a:b@h/db?connection_limit=10&options=-c%20TimeZone%3DUTC",
    );
    expect(u).toContain("connection_limit=1");
    expect(u).not.toContain("connection_limit=10");
    expect(u).toContain("options=-c%20TimeZone%3DUTC");
    expect(urlDedicada("postgresql://a:b@h/db")).toMatch(
      /\?connection_limit=1&pool_timeout=\d+$/,
    );
  });
});

describe("stock vivo · vive en el proceso de las cajas", () => {
  it("detener corta el envío en curso y no reintenta (el apagado de la API no espera)", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const enviar = vi.fn(
      (_c: string, parar?: AbortSignal) =>
        new Promise<never>((_, ko) =>
          parar?.addEventListener("abort", () => ko(new Error("abortado"))),
        ),
    );
    const db = { $queryRaw: async () => [{ ok: true }] } as any;
    const l = new LectorStockVivo(
      db,
      configStockVivo({ STOCK_VIVO_URL: "https://x.example" }),
      {
        enviar,
        esperar: () => new Promise((r) => setTimeout(r, 5_000)),
      },
    );
    const vuelta = l.vuelta();
    await new Promise((r) => setTimeout(r, 20));
    const t = Date.now();
    await l.detener();
    await vuelta;
    expect(Date.now() - t).toBeLessThan(1_000);
    expect(enviar).toHaveBeenCalledOnce();
  });
  it("el registro no copia el mensaje de errores ajenos (Prisma copia datos)", () => {
    const e = Object.assign(new Error("valor secreto 42"), {
      name: "PrismaClientKnownRequestError",
      code: "P2002",
    });
    expect(motivo(e)).toBe("name=PrismaClientKnownRequestError code=P2002");
    expect(motivo(e)).not.toContain("42");
  });
});
