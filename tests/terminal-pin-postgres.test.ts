import { randomInt, randomUUID } from "node:crypto";
import { setTimeout as pause } from "node:timers/promises";
import { afterAll, beforeAll, expect, it } from "vitest";
import { hash } from "../apps/api/src/password-hash";
import { startTiendaApp } from "./setup/tienda-pg-app";

let app: Awaited<ReturnType<typeof startTiendaApp>>;
let terminal: string;
const flag = "CASH_SHARED_TERMINAL_ENABLED";
const previous = process.env[flag];
let nextPin = randomInt(100000, 900000);
beforeAll(async () => {
  process.env[flag] = "true";
  app = await startTiendaApp("nexora_terminal_pin");
  terminal = (await app.db.terminal.findFirstOrThrow()).id;
  await app.db.settings.create({ data: { id: "main", data: {} } });
});
afterAll(async () => {
  if (previous === undefined) delete process.env[flag];
  else process.env[flag] = previous;
  await app?.stop();
});

async function profile(pinHash: string = randomUUID()) {
  const id = randomUUID();
  return app.db.user.create({
    data: {
      id,
      name: "Perfil sintético",
      email: id + "@example.invalid",
      passwordHash: randomUUID(),
      pinHash,
      role: {
        create: {
          name: "Prueba " + id,
          permissions: ["sale:manage", "cash:write"],
        },
      },
    },
  });
}
const open = (userId: string) =>
  app.db.cashSession.create({
    data: { userId, registerId: randomUUID(), openingAmount: 0 },
  });

it.each([
  "vigente",
  "permiso",
  "inactivo",
  "cambio de PIN",
  "PIN incorrecto",
  "PIN del solicitante",
  "permiso del solicitante",
  "PIN del titular",
  "permiso del titular",
])(
  "comprueba la aprobación antes de esperar por la sucursal y la revalida al cerrar · %s",
  async (scenario) => {
    const pin = String(nextPin++);
    const actor = await profile();
    const manager = await profile(await hash(pin, 4));
    const auth = await app.db.authSession.create({
      data: { userId: actor.id, terminalId: terminal },
    });
    const owner = scenario.endsWith("titular") ? await profile() : actor;
    const a = await open(owner.id);
    const b = await open((await profile()).id);
    const wrong = scenario === "PIN incorrecto";
    const key = "approval:" + actor.id;
    let closing: Promise<{ status: number }> | undefined;
    let attempts: number | undefined;
    await app.db.$transaction(
      async (tx: any) => {
        await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtext('cash-batch-correction:main'))::text AS locked`;
        closing = app.http
          .post("/api/cash-sessions/" + a.id + "/close")
          .set("Authorization", app.sign(actor.id, auth.id))
          .send({
            batchNumber: "QA-" + randomUUID().slice(0, 12),
            countedCash: wrong ? 1 : 0,
            countedCard: 0,
            countedTransfer: 0,
            managerPin: wrong ? String(nextPin++) : pin,
            ...(wrong ? {} : { sharedTerminal: { withSessionIds: [b.id] } }),
          })
          .then((r) => ({ status: r.status }));
        // Barrera real: no se asume que un número fijo de ms baste para bcrypt.
        const until = Date.now() + 10000;
        for (;;) {
          const [row] = await tx.$queryRaw`
          SELECT EXISTS(SELECT 1 FROM pg_locks w JOIN pg_locks h
          USING (locktype,database,classid,objid,objsubid)
          WHERE h.locktype='advisory' AND h.pid=pg_backend_pid()
          AND h.granted AND NOT w.granted) AS waiting`;
          if (row.waiting) break;
          if (Date.now() > until)
            throw new Error("El cierre no llegó al bloqueo de la sucursal");
          await pause(20);
        }
        attempts = (await tx.authAttempt.findUnique({ where: { key } }))
          ?.failedAttempts;
        if (scenario === "permiso")
          await tx.role.update({
            where: { id: manager.roleId },
            data: { permissions: ["cash:write"] },
          });
        if (scenario === "inactivo")
          await tx.user.update({
            where: { id: manager.id },
            data: { active: false },
          });
        if (scenario === "cambio de PIN" || scenario.startsWith("PIN del "))
          await tx.user.update({
            where: { id: scenario === "cambio de PIN" ? manager.id : owner.id },
            data: { pinHash: randomUUID() },
          });
        if (scenario.startsWith("permiso del "))
          await tx.role.update({
            where: { id: owner.roleId },
            data: { permissions: ["sale:manage", "cash:write", "cash:read"] },
          });
      },
      { timeout: 15000 },
    );
    const result = await closing!;
    const row = await app.db.cashSession.findUniqueOrThrow({
      where: { id: a.id },
    });
    expect(attempts).toBe(wrong ? 1 : 0);
    if (scenario === "vigente") {
      expect(result.status).toBe(201);
      expect(row.closeDetails.sharedTerminal.approvedBy).toBe(manager.id);
    } else {
      expect(result.status).toBe(wrong ? 400 : 409);
      expect(row.closedAt).toBeNull();
      if (wrong) {
        const count = await app.db.authAttempt.findUniqueOrThrow({
          where: { key: "cash-close:" + a.id },
        });
        expect(count.failedAttempts).toBe(1);
      }
    }
  },
);
