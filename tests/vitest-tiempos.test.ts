import { describe, expect, it } from "vitest";
import { tiempos } from "../vitest.timeouts";

describe("tiempos de espera de las pruebas", () => {
  it("en el runner propio da más tiempo", () => {
    expect(tiempos({ RUNNER_ENVIRONMENT: "self-hosted" })).toEqual({
      testTimeout: 120_000,
      hookTimeout: 180_000,
    });
  });

  it("en GitHub y en local se queda como siempre", () => {
    const normal = { testTimeout: 30_000, hookTimeout: 60_000 };
    expect(tiempos({ RUNNER_ENVIRONMENT: "github-hosted" })).toEqual(normal);
    expect(tiempos({})).toEqual(normal);
  });
});
