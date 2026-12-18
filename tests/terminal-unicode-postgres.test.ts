import { expect, it } from "vitest";
import { startTiendaApp } from "./setup/tienda-pg-app";

it("conserva equivalencias Unicode del lote aunque cambie la versión de ICU", async () => {
  const app = await startTiendaApp("nexora_qa_terminal_unicode");
  const previous = process.env.CASH_SHARED_TERMINAL_ENABLED;
  process.env.CASH_SHARED_TERMINAL_ENABLED = "true";
  try {
    const { id: userId } = await app.db.user.findFirstOrThrow();
    const registerId = (await app.db.terminal.findFirstOrThrow()).id;
    const open = () =>
      app.db.cashSession.create({
        data: { userId, registerId, openingAmount: 0 },
      });
    const close = (id: string, batchNumber: string) =>
      app.post("/cash-sessions/" + id + "/close", {
        countedCash: 0,
        countedTransfer: 0,
        countedCard: 0,
        batchNumber,
      });
    // Algunas versiones de ICU no convierten las mayúsculas Mtavruli.
    const upper = "\u1C90-920";
    const lower = "\u1C90".toLowerCase() + "920";
    const first = await open();
    expect((await close(first.id, upper)).status).toBe(201);
    const second = await open();
    expect((await close(second.id, lower)).status).toBe(400);
    // Mismos dígitos y otra letra. El filtro de candidatos no decide igualdad.
    expect((await close(second.id, "\u1C91-920")).status).toBe(201);
    const result = await app.post(
      "/cash-sessions/" + second.id + "/correct-batch",
      {
        batchNumber: lower,
        reason: "Revisión del lote sintético",
      },
    );
    expect(result.status).toBe(400);
    const row = await app.db.cashSession.findUniqueOrThrow({
      where: { id: second.id },
    });
    expect(row.closeDetails.batchNumber).toBe("\u1C91-920");
    expect(
      await app.q(
        "SELECT 1 FROM pg_indexes WHERE schemaname='public' AND indexname='CashSession_branch_batch_unicode_idx'",
      ),
    ).toHaveLength(1);
  } finally {
    if (previous === undefined) delete process.env.CASH_SHARED_TERMINAL_ENABLED;
    else process.env.CASH_SHARED_TERMINAL_ENABLED = previous;
    await app.stop();
  }
});
