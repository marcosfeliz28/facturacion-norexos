import { renderToString } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { mockCatalog } from "./mock";

// La ruta /norexos (página de venta del software) ya no existe en la tienda: debe tratarse
// como cualquier ruta desconocida y mostrar «Página no encontrada».
// Sin DOM: se simula la ubicación, el catálogo llega al instante y los efectos corren al renderizar.
vi.stubGlobal("window", {
  location: { pathname: "/norexos", hash: "", search: "" },
  addEventListener: () => {},
  removeEventListener: () => {},
});
vi.mock("./api", () => ({
  API_URL: "",
  fetchCatalog: () => ({ then: (ok: (c: unknown) => void) => { ok(mockCatalog); } }),
}));
vi.mock("react", async (importOriginal) => {
  const real = await importOriginal<typeof import("react")>();
  return { ...real, useEffect: (fn: () => unknown) => { try { fn(); } catch { /* efectos de DOM: no aplican sin navegador */ } } };
});

describe("ruta /norexos en la tienda", () => {
  it("cae en la página «no encontrada» con un solo h1 y sin rastro de la página de venta", async () => {
    const { App } = await import("./App");
    const html = renderToString(<App />);
    expect(html).toContain("Página no encontrada");
    expect(html.split("<h1").length - 1).toBe(1);
    expect(html).not.toContain("Solicitar piloto");
    expect(html).not.toContain("Descargar instalador");
  });
});
