import { afterEach, expect, it, vi } from "vitest";
import { sessionStore } from "./accounts";
import { submitQuote, type QuoteSaver } from "./orders";
import { QuotePage } from "./pages";
import { MAX_ENCODED } from "./whatsapp";

vi.mock("./config", async (original) => {
  const config = await original<typeof import("./config")>();
  return {
    ...config,
    WHATSAPP_BY_AREA: {
      maquillaje: "",
      suplementos: "18095550152",
      "fajas-tenis": "",
      ropa: "",
    },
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

const customer = { name: "Prueba", phone: "", note: "" };
const cart = [1, 2].map((i) => ({
  name: "Nombre anterior",
  label: "Viejo",
  price: 10,
  qty: 1,
  slug: "ejemplo",
  productId: "p" + i,
  variantId: "v" + i,
}));
const quote = {
  number: "WEB-QA",
  area: "maquillaje",
  total: 20,
  lines: cart.map((line, index) => ({
    name: "Producto confirmado",
    variantLabel: "Azul",
    quantity: 1,
    unitPrice: index === 0 ? 8 : 12,
    productId: line.productId,
    variantId: line.variantId,
  })),
};
function saveFromPage(body: object) {
  vi.spyOn(sessionStore, "get").mockReturnValue(crypto.randomUUID());
  vi.stubGlobal("fetch", async () => Response.json(body, { status: 201 }));
  const view = QuotePage({
    group: "maquillaje",
    catalog: { updatedAt: "", items: [] },
  });
  return (view.props as { save: QuoteSaver }).save;
}
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

it("no consume cupo si el WhatsApp elegido sigue pendiente", async () => {
  const save = vi.fn(async () => ({ orderNumber: "WEB-QA" }));
  const result = await submitQuote(
    "suplementos",
    cart,
    customer,
    "whatsapp",
    save,
    "maquillaje",
  );
  expect(save).not.toHaveBeenCalled();
  expect(result.configPending).toBe(true);
  expect(result.whatsappUrl).toBeUndefined();
});
it("envía al destino seleccionado las líneas confirmadas y usa esas mismas líneas en el PDF", async () => {
  const result = await submitQuote(
    "maquillaje",
    cart,
    { ...customer, note: "🌿".repeat(480) },
    "whatsapp",
    saveFromPage(quote),
    "suplementos",
  );
  expect(result.whatsappUrl).toMatch(/^https:\/\/wa\.me\/18095550152\?/);
  const message = new URL(result.whatsappUrl!).searchParams.get("text")!;
  expect(message).toContain("WEB-QA");
  expect(message).toContain("Precios de la cotización guardada");
  expect(message).toContain("Producto confirmado (Azul)");
  expect(message).toContain("RD$ 8.00");
  expect(message).not.toContain("Nombre anterior");
  expect(message).not.toContain("RD$ 10.00");
  expect(encodeURIComponent(message).length).toBeLessThanOrEqual(MAX_ENCODED);
  expect(result.confirmedLines).toMatchObject([
    { price: 8, name: "Producto confirmado" },
    { price: 12, label: "Azul" },
  ]);
});
it.each([{ number: quote.number }, { ...quote, total: 50 }])(
  "con referencia y sin detalle fiable nunca publica importes locales como guardados",
  async (body) => {
    const result = await submitQuote(
      "maquillaje",
      cart,
      customer,
      "whatsapp",
      saveFromPage(body),
      "suplementos",
    );
    const message = new URL(result.whatsappUrl!).searchParams.get("text")!;
    expect(message).toContain("WEB-QA");
    expect(message).not.toContain("RD$");
    expect(result.referenceOnly).toBe(true);
    expect(result.confirmedLines).toBeUndefined();
  },
);
