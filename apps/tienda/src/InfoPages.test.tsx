import { describe, expect, it } from "vitest";
import { renderToStaticMarkup as html } from "react-dom/server";
import { InfoFooter, InfoPage, isInfoPath, contactNumber } from "./InfoPages";
import { WHATSAPP_PLACEHOLDER } from "./config";

describe("Información de MACGEN", () => {
  it.each(["contacto","nosotros","privacidad","terminos","envios","devoluciones"])("ofrece acceso directo a %s", slug => {
    const path = "/" + slug;
    expect(isInfoPath(path)).toBe(true);
    expect(html(<InfoFooter />)).toContain('href="' + path + '"');
    const out = html(<InfoPage path={path} />);
    expect(out.match(/<h1/g)).toHaveLength(1);
    expect(out).toContain("Plaza Lope de Vega");
    expect(out).not.toContain("000-000");
  });
  it("reconoce el enlace antiguo y no captura rutas desconocidas",()=>{
    expect(html(<InfoPage path="/pages/contacto" />)).toBe(html(<InfoPage path="/contacto" />));
    expect(isInfoPath("/inexistente")).toBe(false);
    expect(isInfoPath("/constructor")).toBe(false);
  });
  it("no genera enlaces para números de prueba o ambiguos",()=>{
    for(const value of [...Object.values(WHATSAPP_PLACEHOLDER),"","123","8095550100","1-809-555-0111","abc1234567890","0000000000000","18094440000/8295551111"])
      expect(contactNumber(value)).toBeNull();
    expect(contactNumber("+1 (809) 234-5678")).toBe("18092345678");
    expect(contactNumber("829 234 5678")).toBe("18292345678");
  });
});
