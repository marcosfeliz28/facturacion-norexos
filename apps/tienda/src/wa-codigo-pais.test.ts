import { describe, expect, it } from "vitest";
import { buildWhatsAppUrl } from "./whatsapp";

describe("wa.me con el código de país de República Dominicana (auditoría 21-dic)", () => {
  it("antepone 1 a los números dominicanos de 10 dígitos", () => {
    for (const n of ["809-555-0100", "(829) 555 0100", "849.555.0100", "8095550100"]) expect(buildWhatsAppUrl(n, "hola")).toMatch(/^https:\/\/wa\.me\/1(809|829|849)5550100\?text=hola$/);
  });
  it("deja igual los que ya traen el 1 o son de otro país", () => {
    expect(buildWhatsAppUrl("+1 809 555 0100", "x")).toBe("https://wa.me/18095550100?text=x");
    expect(buildWhatsAppUrl("+34 612 345 678", "x")).toBe("https://wa.me/34612345678?text=x");
    expect(buildWhatsAppUrl("3055550100", "x")).toBe("https://wa.me/3055550100?text=x");
  });
});
