import { describe, expect, it } from "vitest";
import {
  DEFAULT_TENANT_ID,
  isToken,
  maskEmail,
  newToken,
  parseEmail,
  renderConfirmEmail,
  renderRestockEmail,
  stockAlertConfig,
} from "../apps/api/src/stock-alerts-core";

describe("avisos de reposición · correo", () => {
  it("normaliza a minúsculas y recorta espacios", () => {
    expect(parseEmail("  Ana.Perez@Correo.COM ")).toBe("ana.perez@correo.com");
  });
  it("acepta correos normales", () => {
    for (const ok of [
      "a@b.co",
      "ana+tienda@correo.com.do",
      "o'brien@x.org",
      "nombre_apellido@sub.dominio.com",
    ])
      expect(parseEmail(ok), ok).toBe(ok.toLowerCase());
  });
  it("un salto de línea al borde se recorta; dentro del correo se rechaza", () => {
    expect(parseEmail("a@b.com\r\n")).toBe("a@b.com");
    expect(parseEmail("a@b.com\r\nCc: x@y.com")).toBeNull();
  });
  it("rechaza lo que no es un correo o intenta inyectar cabeceras", () => {
    for (const bad of [
      "",
      "sin-arroba",
      "a@b",
      "a@@b.com",
      "a b@c.com",
      "a@b..com",
      ".a@b.com",
      "a.@b.com",
      "a@-b.com",
      "a@b-.com",
      "a@b.com\nBcc: x@y.com",
      "<a@b.com>",
      "a@b.com,c@d.com",
      "a@b.c",
      "ñ@b.com",
      `${"a".repeat(65)}@b.com`,
      `a@${"b".repeat(250)}.com`,
      123,
      null,
      undefined,
      {},
      ["a@b.com"],
    ])
      expect(parseEmail(bad as any), String(bad)).toBeNull();
  });
});

describe("avisos de reposición · tokens y enmascarado", () => {
  it("tokens aleatorios, distintos y con forma fija", () => {
    const a = newToken();
    const b = newToken();
    expect(a).not.toBe(b);
    expect(isToken(a)).toBe(true);
    expect(a).toMatch(/^[A-Za-z0-9_-]{43}$/);
  });
  it("isToken rechaza basura (también inyección)", () => {
    for (const bad of [
      "",
      "abc",
      "x".repeat(44),
      "../etc/passwd",
      "a'; DROP",
      5 as any,
    ])
      expect(isToken(bad)).toBe(false);
  });
  it("maskEmail nunca deja el correo completo", () => {
    const m = maskEmail("ana.perez@correo.com");
    expect(m).not.toContain("ana.perez");
    expect(m).not.toContain("correo");
    expect(m).toMatch(/^a\*+@c\*+\.com$/);
    expect(maskEmail("raro")).toBe("***");
  });
});

describe("avisos de reposición · configuración", () => {
  it("apagado por defecto y solo true/1 lo prende", () => {
    expect(stockAlertConfig({}).enabled).toBe(false);
    for (const v of ["false", "0", "", "yes", "TRUE "])
      expect(stockAlertConfig({ STOCK_ALERTS_ENABLED: v }).enabled, v).toBe(
        v.trim().toLowerCase() === "true",
      );
    expect(stockAlertConfig({ STOCK_ALERTS_ENABLED: "1" }).enabled).toBe(true);
    expect(stockAlertConfig({ STOCK_ALERTS_ENABLED: "true" }).enabled).toBe(
      true,
    );
  });
  it("el tenant sale de la configuración, con valor por defecto y validado", () => {
    expect(stockAlertConfig({}).tenantId).toBe(DEFAULT_TENANT_ID);
    const t = "11111111-2222-4333-8444-555555555555";
    expect(stockAlertConfig({ STOCK_ALERT_TENANT_ID: t }).tenantId).toBe(t);
    expect(
      stockAlertConfig({ STOCK_ALERT_TENANT_ID: "no-uuid" }).tenantId,
    ).toBe(DEFAULT_TENANT_ID);
  });
  it("URLs sin barra final y solo http(s)", () => {
    const c = stockAlertConfig({
      STOCK_ALERT_API_URL: "https://api.ejemplo.com/",
      STOCK_ALERT_STORE_URL: "javascript:alert(1)",
    });
    expect(c.apiUrl).toBe("https://api.ejemplo.com");
    expect(c.storeUrl).toBe("");
  });
});

describe("avisos de reposición · plantillas", () => {
  const base = {
    productName: "Labial mate",
    variantLabel: "Rosa",
    unsubscribeUrl:
      "https://api.ejemplo.com/api/public/stock-alerts/unsubscribe/TOKEN",
  };
  it("confirmación: corta, en español, con enlace de confirmar y de baja", () => {
    const m = renderConfirmEmail({
      ...base,
      confirmUrl:
        "https://api.ejemplo.com/api/public/stock-alerts/confirm/CTOKEN",
    });
    expect(m.subject).toMatch(/Confirma/);
    expect(m.text).toContain("CTOKEN");
    expect(m.text).toContain(base.unsubscribeUrl);
    expect(m.text).toContain("Labial mate");
    expect(m.text.split("\n").length).toBeLessThan(16);
  });
  it("reposición: avisa que llegó, con enlace al producto y de baja", () => {
    const m = renderRestockEmail({
      ...base,
      productUrl: "https://tienda.ejemplo.com/p/labial-mate-111111",
    });
    expect(m.subject).toMatch(/llegó/);
    expect(m.text).toContain("https://tienda.ejemplo.com/p/labial-mate-111111");
    expect(m.text).toContain(base.unsubscribeUrl);
  });
  it("sin datos internos: ni cantidades, ni precios, ni SKU, ni costos", () => {
    const m = renderRestockEmail({ ...base, productUrl: "https://t.test/p/x" });
    expect(m.text.replace(/https?:\/\/\S+/g, "")).not.toMatch(
      /RD\$|\$|sku|costo|stock|quedan|unidades|\d{3,}/i,
    );
  });
  it("el texto del producto no puede inyectar saltos de línea en el asunto", () => {
    const m = renderRestockEmail({
      ...base,
      productName: "Malo\r\nBcc: x@y.com",
      productUrl: "https://t.test/p/x",
    });
    expect(m.subject).not.toMatch(/[\r\n]/);
  });
});
