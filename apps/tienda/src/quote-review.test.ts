import { describe, expect, it } from "vitest";
import { AccountError, accountsClient } from "./accounts";
import { submitQuote } from "./orders";
import { WHATSAPP_BY_AREA } from "./config";

describe("Revisión de cotizaciones de la tienda", () => {
  it("solo reenvía la confirmación expresa del catálogo y nunca el precio", async () => {
    const calls: unknown[] = [];
    const draft = {
      needsConfirmation: true,
      confirmation: "a".repeat(64),
      total: 24,
      lines: [{ variantId: "a", quantity: 2, unitPrice: 12 }],
      changes: [{ variantId: "a", name: "Ejemplo A", before: 10, after: 12 }],
      omitted: [{ variantId: "b", name: "Ejemplo B", reason: "Agotado" }],
    };
    const client = accountsClient({
      base: "https://example.invalid",
      fetcher: async (_, init) => {
        calls.push(JSON.parse(String(init?.body)));
        return Response.json(calls.length === 1 ? draft : { id: "nueva" });
      },
    });
    const review = await client.repeatQuote("", "original");
    expect(calls).toEqual([{}]);
    expect(review).toEqual(draft);
    if (!("needsConfirmation" in review)) throw new Error("Falta revisión");
    await client.repeatQuote("", "original", review.confirmation);
    expect(calls).toEqual([{}, { confirmation: draft.confirmation }]);
  });

  it.each([400, 429, 0])(
    "explica el fallo %s de guardado sin perder WhatsApp",
    async (status) => {
      const previous = WHATSAPP_BY_AREA.maquillaje;
      const targets = WHATSAPP_BY_AREA as Record<string, string>;
      targets.maquillaje = "18095550100";
      try {
        const quote = await submitQuote(
          "maquillaje",
          [
            {
              name: "Ejemplo",
              variantId: "a",
              productId: "b",
              slug: "ejemplo",
              qty: 1,
              price: 10,
              label: "A",
            },
          ],
          { name: "Prueba", phone: "", note: "" },
          "whatsapp",
          async () => {
            throw new AccountError("detalle interno", status);
          },
        );
        expect(quote.whatsappUrl).toMatch(/^https:\/\/wa\.me\//);
        expect(quote.saveNotice).toMatch(
          status === 429 ? /límite/ : status === 400 ? /catálogo/ : /guardar/,
        );
        expect(quote.saveNotice).not.toContain("detalle interno");
      } finally {
        targets.maquillaje = previous;
      }
    },
  );
});
