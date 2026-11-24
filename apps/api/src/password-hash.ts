// bcrypt fuera del hilo principal. bcryptjs es JavaScript puro: cada comparación
// (~90 ms con coste 10, ~350 ms con coste 12) ocupa el único hilo del servidor y
// frena a todas las cajas. Con 40 cajeros pidiendo PIN de gerente a la vez, una
// venta tardaba segundos (prueba 24-nov). Aquí el cálculo corre en workers; si
// no pueden arrancar, se usa bcryptjs directo (más lento, pero igual de correcto).
import { Worker } from "node:worker_threads";
import os from "node:os";
import path from "node:path";
import { createRequire } from "node:module";
import * as bcryptjs from "bcryptjs";

// En el servidor compilado (CommonJS) existe `require`; en las pruebas (ESM) se
// busca desde apps/api.
function bcryptPath() {
  const req =
    typeof require === "function"
      ? require
      : createRequire(path.join(process.cwd(), "apps/api/package.json"));
  return req.resolve("bcryptjs");
}

const workerCode = () => `
  const { parentPort } = require("node:worker_threads");
  const b = require(${JSON.stringify(bcryptPath())});
  parentPort.on("message", async ({ id, op, a, b: c }) => {
    try {
      const value = op === "hash" ? await b.hash(a, c) : await b.compare(a, c);
      parentPort.postMessage({ id, value });
    } catch (e) { parentPort.postMessage({ id, error: String((e && e.message) || e) }); }
  });`;

type Pending = { resolve: (v: any) => void; reject: (e: Error) => void };
type Slot = { worker: Worker; pending: Map<number, Pending> };

const SIZE = Math.max(
  1,
  Math.min(
    4,
    Number(process.env.NEXORA_BCRYPT_WORKERS) ||
      os.availableParallelism?.() ||
      2,
  ),
);
let slots: Slot[] | null = null;
let broken = process.env.NEXORA_BCRYPT_WORKERS === "0" || !!process.env.VITEST;
let nextId = 1;
let rr = 0;

function start(): Slot[] | null {
  if (broken) return null;
  if (slots) return slots;
  try {
    slots = Array.from({ length: SIZE }, () => {
      const worker = new Worker(workerCode(), {
        eval: true,
        // Los workers no deben mantener vivo el proceso al apagarlo.
      });
      worker.unref();
      const slot: Slot = { worker, pending: new Map() };
      worker.on("message", (m: { id: number; value?: any; error?: string }) => {
        const p = slot.pending.get(m.id);
        if (!p) return;
        slot.pending.delete(m.id);
        if (m.error) p.reject(new Error(m.error));
        else p.resolve(m.value);
      });
      const fail = (e: Error) => {
        if (process.env.NEXORA_BCRYPT_DEBUG)
          console.error("bcrypt fail:", e.message);
        broken = true;
        for (const p of slot.pending.values()) p.reject(e);
        slot.pending.clear();
      };
      worker.on("error", fail);
      worker.on("exit", () => fail(new Error("bcrypt worker terminó")));
      return slot;
    });
    return slots;
  } catch {
    broken = true;
    return null;
  }
}

function run<T>(
  op: "hash" | "compare",
  a: string,
  b: string | number,
  fallback: () => Promise<T>,
): Promise<T> {
  const pool = start();
  if (!pool || broken) return fallback();
  const slot = pool[rr++ % pool.length];
  const id = nextId++;
  return new Promise<T>((resolve, reject) => {
    slot.pending.set(id, { resolve, reject });
    slot.worker.postMessage({ id, op, a, b });
  }).catch((e) => {
    if (process.env.NEXORA_BCRYPT_DEBUG)
      console.error("bcrypt worker:", e?.message);
    return fallback();
  });
}

export const compare = (plain: string, hashed: string): Promise<boolean> =>
  run("compare", plain, hashed, () => bcryptjs.compare(plain, hashed));
export const hash = (plain: string, rounds: number): Promise<string> =>
  run("hash", plain, rounds, () => bcryptjs.hash(plain, rounds));
