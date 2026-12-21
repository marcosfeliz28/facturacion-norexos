import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

// Carpeta temporal propia: esta prueba demora el borrado a propósito y no
// debe confundir a las que vigilan los temporales de otras exportaciones.
process.env.TMPDIR = mkdtempSync(join(tmpdir(), "nexora-export-qa-"));

// Carrera del 409 (CI 50740684531, 21-dic): al terminar una exportación el
// turno se liberaba después de borrar el archivo temporal, pero el cliente ya
// había recibido todo. Pedir el Excel justo después del JSON chocaba con un
// 409 «Ya hay una exportación…». Aquí el borrado se demora a propósito para
// reproducirlo siempre.
vi.mock("node:fs/promises", async (original) => {
  const real = await original<typeof import("node:fs/promises")>();
  return {
    ...real,
    rm: async (
      path: Parameters<typeof real.rm>[0],
      options?: Parameters<typeof real.rm>[1],
    ) => {
      if (String(path).includes("nexora-tenant-export-"))
        await new Promise((done) => setTimeout(done, 400));
      return real.rm(path, options);
    },
  };
});

const { startProductApp } = await import("./setup/product-pg-app");
let t: Awaited<ReturnType<typeof startProductApp>>;

beforeAll(async () => {
  t = await startProductApp("nexora_export_409");
}, 180_000);
afterAll(async () => {
  await t?.stop();
  rmSync(process.env.TMPDIR!, { recursive: true, force: true });
});

describe("exportación de la empresa, una detrás de otra", () => {
  it("el Excel pedido justo después del JSON no choca con un 409", async () => {
    const json = await t.get("/tenant/export?format=json");
    expect(json.status, JSON.stringify(json.body).slice(0, 200)).toBe(200);
    const xlsx = await t.get("/tenant/export?format=xlsx");
    expect(xlsx.status, JSON.stringify(xlsx.body).slice(0, 200)).toBe(200);
  });
});

describe("turno de exportación", () => {
  it("liberar dos veces no le quita el turno a la exportación siguiente", async () => {
    const { takeExportSlot } = await import("../apps/api/src/tenant-export");
    const tenant = "00000000-0000-4000-8000-00000000a409";
    const first = takeExportSlot(tenant);
    first();
    const second = takeExportSlot(tenant);
    first(); // el finally de la primera llega tarde
    expect(() => takeExportSlot(tenant)).toThrow(/en curso/);
    second();
    expect(() => takeExportSlot(tenant)()).not.toThrow();
  });
});
