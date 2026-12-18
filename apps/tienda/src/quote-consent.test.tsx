import { afterEach, describe, expect, it, vi } from "vitest";
import { AccountError, accountsClient, sessionStore } from "./accounts";
import { submitQuote, type QuoteSaver } from "./orders";
import { QuotePage } from "./pages";
import type { Area } from "./types";

// Solo en este módulo de pruebas. El cliente no sale a la red.
vi.mock("./config", async (original) => {
  const config = await original<typeof import("./config")>();
  return {
    ...config,
    ACCOUNTS_API_URL: "https://example.invalid",
    FEATURES: {
      ...config.FEATURES,
      accounts: true,
      quotes: true,
      accountPrivacy: true,
    },
  };
});
vi.mock("./cart", async (original) => {
  const cart = await original<typeof import("./cart")>();
  return { ...cart, useCarts: cart.emptyCarts };
});
vi.mock("./whatsapp", () => ({
  whatsappFor: () => ({ url: "https://example.invalid/chat", trimmed: false }),
}));

const confirmed = {
  ok: true,
  consentAt: "2026-01-01T00:00:00.000Z",
  consentVersion: "v1",
  consentText: "Texto de prueba",
};

function saver(group: Area) {
  const view = QuotePage({ group, catalog: { updatedAt: "", items: [] } });
  return (view.props as { save?: QuoteSaver }).save;
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("Guardado opcional desde la página de cotización", () => {
  it.each([201, 403])(
    "hace solo POST /quotes y conserva el enlace con respuesta %s",
    async (status) => {
      vi.spyOn(sessionStore, "get").mockReturnValue(crypto.randomUUID());
      const calls: string[] = [];
      vi.stubGlobal("fetch", async (url: string, options: RequestInit) => {
        const path = new URL(url).pathname;
        calls.push(`${options.method} ${path}`);
        if (path === "/me") return Response.json({ privacy: confirmed });
        return Response.json(status === 201 ? { number: "WEB-QA" } : {}, {
          status,
        });
      });
      const result = await submitQuote(
        "maquillaje",
        [
          {
            productId: "p",
            variantId: "v",
            name: "Ejemplo",
            label: "A",
            slug: "ejemplo",
            price: 10,
            qty: 1,
          },
        ],
        { name: "Prueba", phone: "", note: "" },
        "whatsapp",
        saver("maquillaje"),
      );
      expect(calls).toEqual(["POST /quotes"]);
      expect(result.whatsappUrl).toBe("https://example.invalid/chat");
      if (status === 403) {
        expect(result.saveNotice).toMatch(/consentimiento/i);
        expect(result.orderNumber).not.toBe("WEB-QA");
      } else {
        expect(result.orderNumber).toBe("WEB-QA");
        expect(result.saveNotice).toBeUndefined();
      }
    },
  );

  it("omite el guardado para Ropa y para visitantes", () => {
    const session = vi
      .spyOn(sessionStore, "get")
      .mockReturnValue(crypto.randomUUID());
    expect(saver("ropa")).toBeUndefined();
    session.mockReturnValue(null);
    expect(saver("maquillaje")).toBeUndefined();
  });
});

describe("Confirmación del consentimiento", () => {
  it("recibe fecha y versión persistidas sin usar caché", async () => {
    const calls: unknown[] = [];
    const client = accountsClient({
      fetcher: async (url, options) => {
        calls.push([
          new URL(url).pathname,
          options?.method,
          options?.cache,
          JSON.parse(String(options?.body)),
        ]);
        return Response.json(confirmed);
      },
    });
    expect(await client.consent(crypto.randomUUID())).toEqual(confirmed);
    expect(calls).toEqual([
      ["/consent", "POST", "no-store", { accepted: true }],
    ]);
  });

  it.each([
    { ok: false },
    { consentAt: null },
    { consentAt: "inválida" },
    { consentVersion: "" },
    { consentText: "" },
  ])("rechaza un 200 sin confirmación completa %j", async (fields) => {
    const client = accountsClient({
      fetcher: async () => Response.json({ ...confirmed, ...fields }),
    });
    await expect(client.consent(crypto.randomUUID())).rejects.toBeInstanceOf(
      AccountError,
    );
  });
});
