import { describe, expect, it } from "vitest";
import {
  activationMessage,
  formatLicenseDate,
  identityCopyText,
  licenseView,
  limitText,
  usageNotices,
} from "../apps/web/src/licenseScreen";

const active = {
  mode: "write",
  reason: "active",
  perpetual: true,
  support: "active",
  supportUntil: "2027-11-23T00:00:00.000Z",
  limits: { branches: 1, boxes: 3, users: 10 },
};

describe("pantalla Licencia · presentación", () => {
  it("sin licencia: solo lectura con instrucciones claras", () => {
    const view = licenseView({ mode: "read-only", reason: "missing" });
    expect(view.canSell).toBe(false);
    expect(view.tone).toBe("danger");
    expect(view.title).toBe("Sin licencia activada");
    expect(view.message).toContain("Norexos");
    expect(view.supportLine).toBeNull();
  });

  it("activa con soporte vigente: puede vender y muestra la fecha", () => {
    const view = licenseView(active);
    expect(view.canSell).toBe(true);
    expect(view.tone).toBe("ok");
    expect(view.title).toBe("Licencia activa");
    expect(view.supportLine).toBe(
      "Soporte y actualizaciones hasta 23 de noviembre de 2027",
    );
    expect(view.supportNotice).toBeNull();
  });

  it("soporte por vencer: sigue vendiendo y avisa", () => {
    const view = licenseView({
      ...active,
      support: "expiring",
      supportUntil: "2026-12-10T00:00:00.000Z",
    });
    expect(view.canSell).toBe(true);
    expect(view.tone).toBe("warning");
    expect(view.title).toBe("Soporte por vencer");
    expect(view.supportLine).toBe("Soporte vence el 10 de diciembre de 2026");
    expect(view.supportNotice).toContain("sigue igual");
  });

  it("soporte vencido: NO bloquea la venta", () => {
    const view = licenseView({
      ...active,
      support: "expired",
      supportUntil: "2025-11-23T00:00:00.000Z",
    });
    expect(view.canSell).toBe(true);
    expect(view.tone).toBe("warning");
    expect(view.title).toBe("Soporte vencido");
    expect(view.message).toContain("Puedes seguir vendiendo");
    expect(view.supportLine).toBe("Soporte vencido el 23 de noviembre de 2025");
  });

  it("revocada: solo lectura", () => {
    const view = licenseView({
      mode: "read-only",
      reason: "revoked",
      support: "expired",
      supportUntil: "2027-11-23T00:00:00.000Z",
    });
    expect(view.canSell).toBe(false);
    expect(view.tone).toBe("danger");
    expect(view.title).toBe("Licencia anulada");
    expect(view.message).toContain("Solo puedes consultar");
  });

  it("reloj atrasado y licencias anteriores se explican sin términos técnicos", () => {
    const clock = licenseView({ mode: "read-only", reason: "clock-backwards" });
    expect(clock.canSell).toBe(false);
    expect(clock.message).toContain("Corrígela");
    expect(licenseView({ mode: "read-only", reason: "unpaid" }).title).toBe(
      "Licencia suspendida",
    );
    expect(licenseView({ mode: "read-only", reason: "expired" }).title).toBe(
      "Licencia vencida",
    );
  });

  it("respuesta nula, vacía o rara no rompe la pantalla", () => {
    for (const raw of [
      undefined,
      null,
      "x",
      42,
      [],
      {},
      { mode: 7, reason: 9 },
    ]) {
      const view = licenseView(raw);
      expect(view.canSell).toBe(false);
      expect(view.title.length).toBeGreaterThan(0);
      expect(view.limits).toHaveLength(3);
    }
    expect(licenseView(undefined).title).toBe("No pudimos leer la licencia");
    expect(licenseView({}).title).toBe("Solo lectura");
  });

  it("límites: muestra el tope y el uso solo si el servidor lo informa", () => {
    const sinUso = licenseView(active).limits.map(limitText);
    expect(sinUso).toEqual(["hasta 1", "hasta 3", "hasta 10"]);
    const conUso = licenseView({
      ...active,
      usage: { branches: 1, boxes: 2, users: 4 },
    }).limits.map(limitText);
    expect(conUso).toEqual([
      "1 de 1 en uso",
      "2 de 3 en uso",
      "4 de 10 en uso",
    ]);
    const rotos = licenseView({
      ...active,
      limits: { branches: 0, boxes: 2.5, users: "9" },
      usage: { users: -1 },
    });
    expect(rotos.limits.map(limitText)).toEqual([
      "sin dato",
      "sin dato",
      "sin dato",
    ]);
  });

  it("fechas: solo acepta fechas ISO válidas", () => {
    expect(formatLicenseDate("2027-01-05T10:00:00.000Z")).toBe(
      "5 de enero de 2027",
    );
    expect(formatLicenseDate("2027-13-01")).toBeNull();
    expect(formatLicenseDate("no es fecha")).toBeNull();
    expect(formatLicenseDate(undefined)).toBeNull();
  });
});

describe("pantalla Licencia · activación y datos del equipo", () => {
  it("activación: éxito y licencia que deja solo lectura", () => {
    expect(activationMessage(active)).toBe(
      "Licencia activada. Ya puedes vender en este equipo.",
    );
    expect(
      activationMessage({ mode: "read-only", reason: "revoked" }),
    ).toContain("anulada");
  });

  it("activación: error de negocio o error sin mensaje", () => {
    expect(
      activationMessage(undefined, new Error("La licencia es de otro equipo.")),
    ).toBe("La licencia es de otro equipo.");
    expect(activationMessage(undefined, new Error("x".repeat(400)))).toContain(
      "no es válida",
    );
    expect(activationMessage(undefined, "boom")).toContain("no es válida");
    expect(activationMessage(undefined, { message: "   " })).toContain(
      "no es válida",
    );
  });

  it("datos del equipo: los tres códigos para Norexos, sin vacíos rotos", () => {
    expect(
      identityCopyText({
        installationId: "inst-1",
        tenantId: "tenant-1",
        deviceHash: "abc123",
      }),
    ).toBe(
      "Código de instalación: inst-1\nCódigo de la empresa: tenant-1\nCódigo del equipo: abc123",
    );
    expect(identityCopyText(undefined)).toMatch(/Código del equipo: $/);
  });
});

describe("pantalla Licencia · avisos de uso", () => {
  it("sin alertas no muestra nada, ni con datos raros", () => {
    expect(usageNotices({ backupAlert: false, fingerprintMismatch: false })).toEqual([]);
    expect(usageNotices(undefined)).toEqual([]);
    expect(usageNotices("x")).toEqual([]);
  });
  it("respaldo atrasado y licencia copiada muestran su aviso", () => {
    const both = usageNotices({ backupAlert: true, fingerprintMismatch: true });
    expect(both).toHaveLength(2);
    expect(both[0]).toContain("48 horas");
    expect(both[1]).toContain("copiada de otra PC");
    expect(usageNotices({ backupAlert: true })).toHaveLength(1);
  });
});
