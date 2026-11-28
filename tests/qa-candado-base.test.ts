import { describe, expect, it } from "vitest";
import { enmascararUrl, validarUrlBase } from "../scripts/lib/candado-base.mjs";

describe("candado de base de la carga QA", () => {
  it("acepta localhost, 127.0.0.1 y ::1 con base fitstore", () => {
    for (const h of ["localhost", "127.0.0.1", "[::1]"])
      expect(validarUrlBase(`postgresql://u:p@${h}:5432/fitstore`).ok).toBe(true);
    expect(validarUrlBase("postgresql://u:p@localhost/fitstore?schema=public").ok).toBe(true);
  });
  it("rechaza un host remoto aunque la base se llame fitstore", () => {
    expect(validarUrlBase("postgresql://u:p@db.ejemplo.com:5432/fitstore").ok).toBe(false);
    expect(validarUrlBase("postgresql://u:p@localhost.evil.com/fitstore").ok).toBe(false);
    expect(validarUrlBase("postgresql://u:p@10.0.0.5/fitstore").ok).toBe(false);
  });
  it("rechaza otra base en localhost", () => {
    expect(validarUrlBase("postgresql://u:p@localhost:5432/produccion").ok).toBe(false);
    expect(validarUrlBase("postgresql://u:p@localhost/fitstore_prod").ok).toBe(false);
    expect(validarUrlBase("postgresql://u:p@localhost/").ok).toBe(false);
  });
  it("rechaza vacía o inválida", () => {
    expect(validarUrlBase("").ok).toBe(false);
    expect(validarUrlBase("no es url").ok).toBe(false);
  });
  it("enmascara la contraseña", () => {
    expect(enmascararUrl("postgresql://u:secreto@h/fitstore")).not.toContain("secreto");
  });
});
