import { describe, expect, it } from "vitest";
import {
  isRealDate,
  isValidPlatformToken,
  platformErrorMessage,
} from "../apps/web/src/platformValidation";

describe("validación del panel de plataforma", () => {
  it("el token pide 64 a 512 caracteres sin espacios", () => {
    expect(isValidPlatformToken("a".repeat(63))).toBe(false);
    expect(isValidPlatformToken("a".repeat(64))).toBe(true);
    expect(isValidPlatformToken("a".repeat(512))).toBe(true);
    expect(isValidPlatformToken("a".repeat(513))).toBe(false);
    expect(isValidPlatformToken("a".repeat(30) + " " + "a".repeat(40))).toBe(false);
    expect(isValidPlatformToken("a".repeat(63) + "é")).toBe(false);
    expect(isValidPlatformToken("a".repeat(30) + "\u00a0" + "a".repeat(40))).toBe(false);
  });
  it("la fecha del acuerdo debe existir", () => {
    expect(isRealDate("2026-11-20")).toBe(true);
    expect(isRealDate("2028-02-29")).toBe(true);
    expect(isRealDate("2026-02-29")).toBe(false);
    expect(isRealDate("2026-02-31")).toBe(false);
    expect(isRealDate("26-11-20")).toBe(false);
  });
  it("401, 404 y 429 tienen mensaje en español", () => {
    expect(platformErrorMessage(401)).toBe("Credencial no válida. Revisa el token.");
    expect(platformErrorMessage(404)).toBe("El panel no está activado en este servidor.");
    expect(platformErrorMessage(429)).toBe("Demasiados intentos. Espera un minuto.");
    expect(platformErrorMessage(500)).toBe("No se pudo completar la operación.");
  });
});
