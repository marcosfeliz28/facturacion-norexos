import { describe, expect, it } from "vitest";
import { createRequire } from "node:module";

process.env.NEXORA_BCRYPT_WORKERS = "on";
const requireApi = createRequire(
  new URL("../apps/api/package.json", import.meta.url),
);

describe("bcrypt fuera del hilo principal", () => {
  it("compara y genera hashes compatibles con bcryptjs", async () => {
    const { compare, hash } = await import("../apps/api/src/password-hash");
    const bj = requireApi("bcryptjs");
    const h = await bj.hash("483920", 4);
    expect(await compare("483920", h)).toBe(true);
    expect(await compare("000000", h)).toBe(false);
    expect(await bj.compare("abc123", await hash("abc123", 4))).toBe(true);
  });

  it("atiende muchas comparaciones a la vez y en orden correcto", async () => {
    const { compare } = await import("../apps/api/src/password-hash");
    const h = await requireApi("bcryptjs").hash("x", 4);
    const r = await Promise.all(
      Array.from({ length: 20 }, (_, i) => compare(i % 2 ? "x" : "y", h)),
    );
    expect(r).toEqual(Array.from({ length: 20 }, (_, i) => i % 2 === 1));
  });
});
