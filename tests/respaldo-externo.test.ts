// Pruebas puras del respaldo externo: sin base de datos ni disco real.
import { describe, expect, it } from "vitest";
import {
  alertaRespaldoExterno,
  copiaVerificada,
  leerEstadoRespaldoExterno,
  RESPALDO_EXTERNO_MAX_HORAS,
} from "../apps/api/src/respaldo-externo";

const ahora = new Date("2026-11-24T12:00:00Z");
const horasAntes = (h: number) =>
  new Date(ahora.getTime() - h * 3_600_000).toISOString();

describe("alerta de respaldo externo", () => {
  it("avisa cuando nunca existió una copia externa", () => {
    expect(alertaRespaldoExterno(null, ahora)).toBe(true);
    expect(alertaRespaldoExterno(undefined, ahora)).toBe(true);
    expect(alertaRespaldoExterno("", ahora)).toBe(true);
  });

  it("avisa con una fecha ilegible", () => {
    expect(alertaRespaldoExterno("no es fecha", ahora)).toBe(true);
  });

  it("no avisa con una copia de hace menos de 48 h", () => {
    expect(alertaRespaldoExterno(horasAntes(1), ahora)).toBe(false);
    expect(
      alertaRespaldoExterno(
        horasAntes(RESPALDO_EXTERNO_MAX_HORAS - 0.01),
        ahora,
      ),
    ).toBe(false);
  });

  it("avisa cuando la última copia tiene más de 48 h", () => {
    expect(
      alertaRespaldoExterno(
        horasAntes(RESPALDO_EXTERNO_MAX_HORAS + 0.01),
        ahora,
      ),
    ).toBe(true);
    expect(alertaRespaldoExterno(horasAntes(200), ahora)).toBe(true);
  });

  it("una fecha futura por desfase de reloj no genera alerta", () => {
    expect(
      alertaRespaldoExterno(
        new Date(ahora.getTime() + 60_000).toISOString(),
        ahora,
      ),
    ).toBe(false);
  });
});

describe("verificación de la copia por tamaño", () => {
  it("acepta solo tamaños iguales y mayores que cero", () => {
    expect(copiaVerificada(1024, 1024)).toBe(true);
    expect(copiaVerificada(1024, 1023)).toBe(false);
    expect(copiaVerificada(0, 0)).toBe(false);
  });
});

describe("lectura del estado externo", () => {
  it("sin carpeta configurada devuelve null", () => {
    expect(leerEstadoRespaldoExterno(undefined)).toBeNull();
  });

  it("sin archivo en la carpeta devuelve null y no lanza", () => {
    expect(
      leerEstadoRespaldoExterno("/ruta/que/no/existe/respaldos-prueba"),
    ).toBeNull();
  });
});
