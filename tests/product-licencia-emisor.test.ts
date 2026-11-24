import { describe, expect, it } from "vitest";
import { createHash, generateKeyPairSync } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { LocalLicense, trustedKeys } from "../apps/api/src/local-license";
// @ts-expect-error módulo .mjs de herramientas sin tipos
import * as emisor from "../instalador/tools/licencia-emitir.mjs";

// Fechas fijas: nunca se usa el reloj real.
const DIA_MS = 86400000;
const EMISION = Date.parse("2026-11-23T12:00:00Z");
const VENCE = "2027-11-23T00:00:00.000Z";
const TENANT = "00000000-0000-0000-0000-000000000009";
const DEVICE = "b".repeat(64);
const INST = "inst-1";
const CLIENTE = "Colmado Ejemplo";

const clave = () => generateKeyPairSync("ed25519");
const privada = (k: ReturnType<typeof clave>) =>
  k.privateKey.export({ type: "pkcs8", format: "pem" }).toString();
const publica = (k: ReturnType<typeof clave>) =>
  k.publicKey.export({ type: "spki", format: "pem" }).toString();

const huellaClave = (k: ReturnType<typeof clave>) =>
  createHash("sha256")
    .update(k.publicKey.export({ type: "spki", format: "der" }))
    .digest("hex");
const emisorPrincipal = clave();
const emisorNuevo = clave();
const PLANES = emisor.PLANES as Record<string, Record<string, number>>;

function registroTmp() {
  const dir = mkdtempSync(join(tmpdir(), "registro-licencias-"));
  return {
    ruta: join(dir, "licencias-emitidas.jsonl"),
    cleanup: () => rmSync(dir, { recursive: true, force: true }),
  };
}

function activador(publicKey: string | string[], now: number) {
  const dir = mkdtempSync(join(tmpdir(), "activa-licencia-"));
  const license = new LocalLicense({
    directory: dir,
    publicKey,
    installationId: INST,
    tenantId: TENANT,
    deviceHash: DEVICE,
    now: () => now,
  });
  return {
    license,
    cleanup: () => rmSync(dir, { recursive: true, force: true }),
  };
}

function emitir(
  registro: string,
  over: Record<string, unknown> = {},
  key = privada(emisorPrincipal),
) {
  return emisor.emitirRegistrada({
    registro,
    privateKeyPem: key,
    cliente: CLIENTE,
    plan: "basico",
    limits: PLANES.basico,
    installationId: INST,
    tenantId: TENANT,
    deviceHash: DEVICE,
    supportUntil: VENCE,
    operacion: "emision",
    now: EMISION,
    ...over,
  }) as { texto: string; entrada: Record<string, any> };
}

describe("Registro de licencias emitidas", () => {
  it("anota cada emisión sin guardar la clave ni el texto de la licencia", () => {
    const r = registroTmp();
    try {
      const { texto, entrada } = emitir(r.ruta);
      const crudo = readFileSync(r.ruta, "utf8");
      expect(crudo).not.toContain(texto);
      expect(crudo).not.toMatch(/PRIVATE KEY/);
      expect(entrada).toEqual({
        fecha: "2026-11-23T12:00:00.000Z",
        operacion: "emision",
        cliente: CLIENTE,
        plan: "basico",
        limites: PLANES.basico,
        supportUntil: VENCE,
        installationId: INST,
        tenantId: TENANT,
        deviceHash: DEVICE,
        licenciaId: entrada.huella.slice(0, 16),
        huella: createHash("sha256").update(texto).digest("hex"),
        estado: "activa",
        claveEmisora: huellaClave(emisorPrincipal),
      });
      expect(emisor.leerRegistro(r.ruta)).toEqual([entrada]);
    } finally {
      r.cleanup();
    }
  });

  it("la licencia anotada se activa de verdad y la huella coincide con el texto entregado", () => {
    const r = registroTmp();
    const a = activador(publica(emisorPrincipal), EMISION);
    try {
      const { texto, entrada } = emitir(r.ruta);
      expect(a.license.activate(texto)).toMatchObject({
        mode: "write",
        perpetual: true,
      });
      expect(createHash("sha256").update(texto).digest("hex")).toBe(
        entrada.huella,
      );
    } finally {
      a.cleanup();
      r.cleanup();
    }
  });

  it("el registro por defecto es ./licencias-emitidas.jsonl", () => {
    expect(emisor.REGISTRO_POR_DEFECTO).toBe("licencias-emitidas.jsonl");
  });

  it("no emite si no puede anotar la licencia en el registro", () => {
    const dir = mkdtempSync(join(tmpdir(), "registro-roto-"));
    try {
      expect(() => emitir(join(dir, "no-existe", "licencias.jsonl"))).toThrow();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe("Renovar el soporte", () => {
  it("renueva a tiempo desde la fecha de vencimiento, con los mismos límites", () => {
    const r = registroTmp();
    try {
      emitir(r.ruta);
      const ahora = Date.parse("2027-11-10T09:00:00Z");
      const { entrada, texto } = emisor.renovarLicencia({
        registro: r.ruta,
        privateKeyPem: privada(emisorPrincipal),
        installationId: INST,
        now: ahora,
      }) as { entrada: Record<string, any>; texto: string };
      expect(entrada).toMatchObject({
        operacion: "renovacion",
        cliente: CLIENTE,
        plan: "basico",
        limites: PLANES.basico,
        supportUntil: "2028-11-23T00:00:00.000Z",
        fecha: "2027-11-10T09:00:00.000Z",
      });
      const a = activador(publica(emisorPrincipal), ahora);
      try {
        expect(a.license.activate(texto).support).toBe("active");
      } finally {
        a.cleanup();
      }
    } finally {
      r.cleanup();
    }
  });

  it("renueva tarde desde hoy", () => {
    const r = registroTmp();
    try {
      emitir(r.ruta);
      const ahora = Date.parse("2027-12-05T12:00:00Z");
      const { entrada } = emisor.renovarLicencia({
        registro: r.ruta,
        privateKeyPem: privada(emisorPrincipal),
        installationId: INST,
        now: ahora,
      }) as { entrada: Record<string, any> };
      expect(entrada.supportUntil).toBe("2028-12-05T12:00:00.000Z");
      expect(entrada.limites).toEqual(PLANES.basico);
    } finally {
      r.cleanup();
    }
  });

  it("la renovación nueva reemplaza a la anterior en el listado", () => {
    const r = registroTmp();
    try {
      emitir(r.ruta);
      emisor.renovarLicencia({
        registro: r.ruta,
        privateKeyPem: privada(emisorPrincipal),
        installationId: INST,
        now: Date.parse("2027-11-10T09:00:00Z"),
      });
      const actuales = emisor.listarLicencias(emisor.leerRegistro(r.ruta), {
        now: Date.parse("2027-11-10T09:00:00Z"),
      }) as Record<string, any>[];
      expect(actuales).toHaveLength(1);
      expect(actuales[0].supportUntil).toBe("2028-11-23T00:00:00.000Z");
      expect(actuales[0].operacion).toBe("renovacion");
    } finally {
      r.cleanup();
    }
  });

  it("no renueva un equipo sin licencias o con la última revocada", () => {
    const r = registroTmp();
    try {
      const args = {
        registro: r.ruta,
        privateKeyPem: privada(emisorPrincipal),
        installationId: INST,
        now: EMISION,
      };
      expect(() => emisor.renovarLicencia(args)).toThrow(/No hay licencias/);
      emitir(r.ruta, { operacion: "emision", revoked: true });
      expect(() => emisor.renovarLicencia(args)).toThrow(/revocada/);
    } finally {
      r.cleanup();
    }
  });
});

describe("Reemitir para rotar la clave", () => {
  it("reemite con la clave nueva conservando plan, límites y soporte", () => {
    const r = registroTmp();
    try {
      emitir(r.ruta);
      const ahora = Date.parse("2027-01-10T08:00:00Z");
      const { texto, entrada } = emisor.reemitirLicencia({
        registro: r.ruta,
        privateKeyPem: privada(emisorNuevo),
        installationId: INST,
        now: ahora,
      }) as { texto: string; entrada: Record<string, any> };
      expect(entrada).toMatchObject({
        operacion: "reemision",
        plan: "basico",
        limites: PLANES.basico,
        supportUntil: VENCE,
        claveEmisora: huellaClave(emisorNuevo),
      });
      const a = activador(publica(emisorNuevo), ahora);
      try {
        expect(a.license.activate(texto)).toMatchObject({
          mode: "write",
          limits: PLANES.basico,
          support: "active",
        });
      } finally {
        a.cleanup();
      }
    } finally {
      r.cleanup();
    }
  });

  it("no reemite con el soporte vencido: primero hay que renovar", () => {
    const r = registroTmp();
    try {
      emitir(r.ruta);
      expect(() =>
        emisor.reemitirLicencia({
          registro: r.ruta,
          privateKeyPem: privada(emisorNuevo),
          installationId: INST,
          now: Date.parse("2027-12-05T12:00:00Z"),
        }),
      ).toThrow(/ya venció/);
    } finally {
      r.cleanup();
    }
  });

  it("rotación completa: el equipo confía en las dos claves, se reemite y luego solo queda la nueva", () => {
    const r = registroTmp();
    try {
      // Fase 1: el equipo confía en las dos claves y tiene una licencia de la clave vieja.
      const vieja = emitir(r.ruta).texto;
      const enEquipo = activador(
        [publica(emisorPrincipal), publica(emisorNuevo)],
        EMISION,
      );
      try {
        expect(enEquipo.license.activate(vieja).mode).toBe("write");
      } finally {
        enEquipo.cleanup();
      }
      // Fase 2: se reemite con la clave nueva.
      const ahora = Date.parse("2027-01-10T08:00:00Z");
      const { texto } = emisor.reemitirLicencia({
        registro: r.ruta,
        privateKeyPem: privada(emisorNuevo),
        installationId: INST,
        now: ahora,
      }) as { texto: string };
      // Fase 3: el equipo ya solo confía en la clave nueva y acepta la reemisión.
      const soloNueva = activador(publica(emisorNuevo), ahora);
      try {
        expect(soloNueva.license.activate(texto).mode).toBe("write");
      } finally {
        soloNueva.cleanup();
      }
    } finally {
      r.cleanup();
    }
  });

  it("no reemite un equipo sin licencias registradas", () => {
    const r = registroTmp();
    try {
      expect(() =>
        emisor.reemitirLicencia({
          registro: r.ruta,
          privateKeyPem: privada(emisorNuevo),
          installationId: INST,
          now: EMISION,
        }),
      ).toThrow(/No hay licencias/);
    } finally {
      r.cleanup();
    }
  });
});

describe("Mejorar de plan", () => {
  it("cambia los límites y conserva supportUntil", () => {
    const r = registroTmp();
    try {
      emitir(r.ruta);
      const ahora = Date.parse("2027-01-15T10:00:00Z");
      const { texto, entrada } = emisor.mejorarLicencia({
        registro: r.ruta,
        privateKeyPem: privada(emisorPrincipal),
        installationId: INST,
        plan: "pro",
        now: ahora,
      }) as { texto: string; entrada: Record<string, any> };
      expect(entrada).toMatchObject({
        operacion: "mejora",
        plan: "pro",
        limites: PLANES.pro,
        supportUntil: VENCE,
        fecha: "2027-01-15T10:00:00.000Z",
      });
      const a = activador(publica(emisorPrincipal), ahora);
      try {
        expect(a.license.activate(texto)).toMatchObject({
          mode: "write",
          limits: PLANES.pro,
          support: "active",
        });
      } finally {
        a.cleanup();
      }
    } finally {
      r.cleanup();
    }
  });

  it("rechaza un plan desconocido y un soporte ya vencido", () => {
    const r = registroTmp();
    try {
      emitir(r.ruta);
      const base = {
        registro: r.ruta,
        privateKeyPem: privada(emisorPrincipal),
        installationId: INST,
      };
      expect(() =>
        emisor.mejorarLicencia({ ...base, plan: "oro", now: EMISION }),
      ).toThrow(/Plan desconocido/);
      expect(() =>
        emisor.mejorarLicencia({
          ...base,
          plan: "pro",
          now: Date.parse("2027-11-24T00:00:00Z"),
        }),
      ).toThrow(/ya venció/);
    } finally {
      r.cleanup();
    }
  });
});

describe("Listar licencias", () => {
  function registroTres(ruta: string) {
    emitir(ruta, { installationId: "inst-1", supportUntil: VENCE });
    emitir(ruta, {
      installationId: "inst-2",
      cliente: "Farmacia Norte",
      supportUntil: "2027-06-01T00:00:00.000Z",
    });
    emitir(ruta, {
      installationId: "inst-3",
      cliente: "Colmado Sur",
      supportUntil: "2028-01-01T00:00:00.000Z",
    });
  }

  it("filtra por cliente sin distinguir mayúsculas", () => {
    const r = registroTmp();
    try {
      registroTres(r.ruta);
      const filas = emisor.listarLicencias(emisor.leerRegistro(r.ruta), {
        cliente: "COLMADO",
        now: EMISION,
      }) as Record<string, any>[];
      expect(filas.map((f) => f.installationId)).toEqual(["inst-1", "inst-3"]);
    } finally {
      r.cleanup();
    }
  });

  it("por vencer en 30 días incluye los ya vencidos y deja fuera lo lejano", () => {
    const r = registroTmp();
    try {
      registroTres(r.ruta);
      const porVencer = (now: number) =>
        (
          emisor.listarLicencias(emisor.leerRegistro(r.ruta), {
            porVencer: true,
            now,
          }) as Record<string, any>[]
        ).map((f) => f.installationId);
      expect(porVencer(Date.parse("2027-05-20T00:00:00Z"))).toEqual(["inst-2"]);
      expect(porVencer(Date.parse("2027-12-01T00:00:00Z"))).toEqual([
        "inst-1",
        "inst-2",
      ]);
    } finally {
      r.cleanup();
    }
  });

  it("cuenta solo la última licencia de cada equipo", () => {
    const r = registroTmp();
    try {
      registroTres(r.ruta);
      emisor.renovarLicencia({
        registro: r.ruta,
        privateKeyPem: privada(emisorPrincipal),
        installationId: "inst-2",
        now: Date.parse("2027-05-20T00:00:00Z"),
      });
      const porVencer = (
        emisor.listarLicencias(emisor.leerRegistro(r.ruta), {
          porVencer: true,
          now: Date.parse("2027-05-20T00:00:00Z"),
        }) as Record<string, any>[]
      ).map((f) => f.installationId);
      expect(porVencer).toEqual([]);
    } finally {
      r.cleanup();
    }
  });
});

describe("Rotación de la clave de emisión", () => {
  it("una instalación que confía en las dos claves acepta licencias de ambas", () => {
    const a = activador(
      [publica(emisorPrincipal), publica(emisorNuevo)],
      EMISION,
    );
    try {
      const r = registroTmp();
      try {
        const viejo = emitir(r.ruta).texto;
        expect(a.license.activate(viejo).mode).toBe("write");
        const nuevo = emitir(
          r.ruta,
          { now: EMISION + DIA_MS },
          privada(emisorNuevo),
        );
        expect(
          activador(
            [publica(emisorPrincipal), publica(emisorNuevo)],
            EMISION + DIA_MS,
          ).license.activate(nuevo.texto).mode,
        ).toBe("write");
      } finally {
        r.cleanup();
      }
    } finally {
      a.cleanup();
    }
  });

  it("después de retirar la clave vieja, sus licencias ya no se aceptan", () => {
    const r = registroTmp();
    try {
      const viejo = emitir(r.ruta).texto;
      const soloNueva = activador(publica(emisorNuevo), EMISION);
      try {
        expect(() => soloNueva.license.activate(viejo)).toThrow(/inválid/);
      } finally {
        soloNueva.cleanup();
      }
    } finally {
      r.cleanup();
    }
  });

  it("la configuración admite varias claves PEM en una sola variable", () => {
    const junto = publica(emisorPrincipal) + publica(emisorNuevo);
    expect(trustedKeys(junto)).toHaveLength(2);
    // En la variable de entorno los saltos de línea llegan como \n literales.
    const literal = junto.replace(/\n/g, "\\n").replace(/\\n/g, "\n");
    expect(trustedKeys([literal])).toHaveLength(2);
    expect(trustedKeys("no-es-pem")).toEqual(["no-es-pem"]);
    const r = registroTmp();
    try {
      expect(
        () =>
          new LocalLicense({
            directory: r.ruta,
            publicKey: "no-es-pem",
            installationId: INST,
          }),
      ).toThrow();
    } finally {
      r.cleanup();
    }
  });
});
