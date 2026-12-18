import { renderToString } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { SavedQuotesPanel } from "./cotizaciones-guardadas";

describe("Mis cotizaciones", () => {
  it("presenta lista, privacidad y acciones desde Mi espacio", () => {
    const client = {
      quotes: vi.fn(),
      repeatQuote: vi.fn(),
      data: vi.fn(),
    } as any;
    const html = renderToString(
      <SavedQuotesPanel
        client={client}
        token="token-ficticio"
        initialQuotes={[
          {
            id: "72000000-0000-4000-8000-000000000201",
            number: "WEB-261216-123456",
            area: "maquillaje",
            total: 2500,
            createdAt: "2026-12-16T00:00:00.000Z",
            lines: [],
          },
        ]}
      />,
    );
    expect(html).toContain("Mis cotizaciones");
    expect(html).toContain("WEB-261216-123456");
    expect(html).toContain("no guardamos datos de pago");
    expect(html).toContain("Ver mis datos");
    expect(html).toContain("Exportar mis datos");
    expect(html).toContain("pendiente de confirmaci");
  });
});
