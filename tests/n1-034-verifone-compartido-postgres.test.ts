// N1-034 · Diagnóstico del terminal Verifone compartido (encargo de Marcos,
// 21-dic). Solo datos ficticios y PostgreSQL desechable. Estas pruebas NO
// cambian código: fijan el comportamiento de dot/terminal-compartido
// (259a5a61) en los casos de aceptación que su propia suite no cubre. Las que
// se llaman «BRECHA» documentan lo que hoy hace la rama y que contradice la
// regla de Marcos; deben cambiar de signo cuando se cierre la brecha.
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, expect, it } from "vitest";
import { startTiendaApp } from "./setup/tienda-pg-app";

let app: Awaited<ReturnType<typeof startTiendaApp>>;
let terminal: string, role: string;
const flag = "CASH_SHARED_TERMINAL_ENABLED";
const previous = process.env[flag];
const reason = "Conciliación ficticia del verifone";
beforeAll(async () => {
  process.env[flag] = "true";
  app = await startTiendaApp("nexora_n1_034_verifone");
  terminal = (await app.db.terminal.findFirstOrThrow()).id;
  role = (
    await app.db.role.create({
      data: { name: "Caja ficticia N1-034", permissions: ["cash:write"] },
    })
  ).id;
});
afterAll(async () => {
  if (previous === undefined) delete process.env[flag];
  else process.env[flag] = previous;
  await app?.stop();
});

async function open(opened = new Date(Date.now() - 60000)) {
  const userId = randomUUID();
  await app.db.user.create({
    data: {
      id: userId,
      name: "Caja ficticia " + userId.slice(0, 8),
      email: userId + "@example.invalid",
      roleId: role,
      passwordHash: randomUUID(),
      pinHash: randomUUID(),
    },
  });
  const s = await app.db.cashSession.create({
    data: { userId, registerId: terminal, openingAmount: 0, openedAt: opened },
  });
  return s.id as string;
}
// Una venta con uno o varios pagos (mixta si hay más de uno).
async function sale(id: string, payments: [string, number][]) {
  const { userId } = await row(id);
  const total = payments.reduce((a, [, n]) => a + n, 0);
  const s = await app.db.sale.create({
    data: {
      number: "N1-" + randomUUID(),
      offlineUuid: randomUUID(),
      sellerId: userId,
      cashSessionId: id,
      subtotal: total,
      total,
      taxTotal: 0,
      discountTotal: 0,
      costTotal: 1,
    },
  });
  for (const [method, amount] of payments)
    await app.db.payment.create({
      data: {
        saleId: s.id,
        cashSessionId: id,
        method,
        amount,
        tendered: amount,
      },
    });
  return s.id as string;
}
const row = (id: string) =>
  app.db.cashSession.findUniqueOrThrow({ where: { id } });
const body = (
  batchNumber: string,
  countedCard: number,
  others: string[] = [],
  countedCash = 0,
) => ({
  batchNumber,
  countedCash,
  countedTransfer: 0,
  countedCard,
  notes: reason,
  differenceReason: reason,
  ...(others.length ? { sharedTerminal: { withSessionIds: others } } : {}),
});
const post = (id: string, b: unknown) =>
  app.post("/cash-sessions/" + id + "/close", b);
async function close(id: string, b: ReturnType<typeof body>) {
  const r = await post(id, b);
  expect(r.status, r.body.message).toBe(201);
  return row(id);
}
const card = (...ids: string[]) =>
  Promise.all(ids.map(async (id) => (await row(id)).differenceCard.toString()));

// Caso 1 y 3 · ejemplo literal de Marcos: A 3.000 + B 2.000, ambas declaran 5.000.
it("caso 1/3: 3.000 + 2.000 declarados 5.000 por las dos cajas concilian 5.000 una sola vez", async () => {
  const a = await open(),
    b = await open();
  await sale(a, [["card", 3000]]);
  await sale(b, [["card", 2000]]);
  await close(a, body("N1-501", 5000, [b]));
  await close(b, body("N1-501", 5000, [a]));
  expect(await card(a, b)).toEqual(["0", "0"]);
  const [ra, rb] = [await row(a), await row(b)];
  // Cada caja conserva su parte según sus pagos registrados.
  expect(ra.expectedCard.toString()).toBe("3000");
  expect(rb.expectedCard.toString()).toBe("2000");
  // El consolidado de diferencias de tarjeta es 0, no +5.000 (doble conteo).
  const sum = Number(ra.differenceCard) + Number(rb.differenceCard);
  expect(sum).toBe(0);
  // Pero countedCard guarda 5.000 en cada fila: una suma ingenua da 10.000.
  expect(Number(ra.countedCard) + Number(rb.countedCard)).toBe(10000);
});

// Caso 2 · la primera cierra; la segunda sigue cobrando con tarjeta.
it("caso 2: la primera caja queda pendiente con diferencia 0 y la segunda sigue cobrando hasta cerrar", async () => {
  const a = await open(),
    b = await open();
  await sale(a, [["card", 3000]]);
  await sale(b, [["card", 1500]]);
  const first = await close(a, body("N1-502", 5000, [b]));
  expect(first.closeDetails.sharedTerminal).toMatchObject({
    pending: true,
    included: true,
  });
  expect(first.differenceCard.toString()).toBe("0");
  // B no puede salir del grupo con un cierre ordinario ni con otro lote.
  const escape = await post(b, body("N1-999", 2000));
  expect(escape.status).toBe(400);
  expect(escape.body.message).toMatch(/pertenece a otro lote compartido/);
  // El cuadre de A no imprime un descuadre de tarjeta (usa differenceCard).
  const cuadre = await app.get("/cash-sessions/" + a + "/cuadre");
  expect(cuadre.status, cuadre.body.message).toBe(200);
  expect(cuadre.body.descuadre).toBeNull();
  // B sigue abierta y cobra más con tarjeta.
  await sale(b, [["card", 500]]);
  const pend = await app.get("/cash-sessions/shared-terminal");
  expect(pend.status).toBe(200);
  const seen = pend.body.sessions.find((s: { id: string }) => s.id === a);
  expect(seen.sharedTerminal).toMatchObject({ declaredCard: "5000" });
  await close(b, body("N1-502", 5000, [a]));
  expect(await card(a, b)).toEqual(["0", "0"]);
  expect((await row(a)).closeDetails.sharedTerminal.pending).toBe(false);
});

// Caso 2 (BRECHA): si la otra caja nunca se cierra, el lote queda pendiente
// sin alerta y la primera sigue en 0.
it("BRECHA caso 2: grupo pendiente indefinidamente sin alerta", async () => {
  const a = await open(),
    b = await open();
  await sale(a, [["card", 3000]]);
  await sale(b, [["card", 2000]]);
  await close(a, body("N1-503", 4100, [b]));
  expect((await row(a)).differenceCard.toString()).toBe("0");
  expect(
    await app.db.alert.count({
      where: { entityId: { in: [a, b] }, type: { not: "cash_voucher" } },
    }),
  ).toBe(0);
});

// Control: un cierre ordinario con descuadre de tarjeta sobre el límite (100)
// sí abre la alerta cash_difference en la misma transacción.
it("control: un descuadre de tarjeta de 300 en un cierre ordinario abre cash_difference", async () => {
  const c = await open();
  await sale(c, [["card", 2000]]);
  await close(c, body("N1-520", 1700));
  expect(
    await app.db.alert.findMany({
      where: { entityId: c },
      select: { type: true },
    }),
  ).toEqual([{ type: "cash_difference" }]);
});

// Caso 4 (BRECHA): declaraciones distintas. La rama deja aviso visual, pero
// asigna la diferencia completa a la última caja con SU declaración. La única
// alerta es la cash_difference ordinaria, a nombre de la última caja; no hay
// alerta de revisión del grupo ni de la discrepancia.
it("BRECHA caso 4: declaraciones distintas asignan la diferencia a la última caja sin alerta de revisión", async () => {
  const a = await open(),
    b = await open();
  await sale(a, [["card", 3000]]);
  await sale(b, [["card", 2000]]);
  await close(a, body("N1-504", 5000, [b]));
  await close(b, body("N1-504", 4700, [a]));
  expect(await card(a, b)).toEqual(["0", "-300"]);
  expect((await row(b)).closeDetails.sharedTerminal.discrepancy).toBe(true);
  expect(
    await app.db.alert.findMany({
      where: { entityId: { in: [a, b] } },
      select: { type: true, entityId: true },
    }),
  ).toEqual([{ type: "cash_difference", entityId: b }]);
});

// BRECHA atribución: declaraciones iguales pero el lote no cuadra con la suma.
// Nadie sabe a qué caja corresponde; la rama lo carga entero a la última.
it("BRECHA atribución: faltante del lote conjunto cargado a la última caja que cierra", async () => {
  const a = await open(),
    b = await open();
  await sale(a, [["card", 3000]]);
  await sale(b, [["card", 2000]]);
  // Cierra primero B; A cierra última.
  await close(b, body("N1-505", 4800, [a]));
  await close(a, body("N1-505", 4800, [b]));
  expect(await card(a, b)).toEqual(["-200", "0"]);
  // La alerta cae en la caja que cerró última, no en el grupo.
  expect(
    await app.db.alert.findMany({
      where: { entityId: { in: [a, b] } },
      select: { type: true, entityId: true },
    }),
  ).toEqual([{ type: "cash_difference", entityId: a }]);
});

// Caso 5 · venta mixta (efectivo + tarjeta) y devolución a tarjeta, con la
// política vigente de cashExpected (la devolución resta en la caja donde se hace).
it("caso 5: venta mixta y devolución a tarjeta: el lote neto concilia sin tocar el efectivo", async () => {
  const a = await open(),
    b = await open();
  const saleA = await sale(a, [["card", 3000]]);
  await sale(b, [
    ["card", 1500],
    ["cash", 700],
  ]);
  await sale(b, [["card", 500]]);
  // Devolución de una venta de A hecha desde B, reembolsada a tarjeta.
  const { userId } = await row(b);
  await app.db.saleReturn.create({
    data: {
      saleId: saleA,
      number: "N1-DEV-" + randomUUID(),
      reason,
      total: 200,
      taxTotal: 0,
      costTotal: 0,
      refundAmount: 200,
      refundMethod: "card",
      cashSessionId: b,
      userId,
      items: [],
    },
  });
  // Lote del verifone: 3.000 + 1.500 + 500 − 200 = 4.800.
  await close(a, body("N1-506", 4800, [b]));
  const last = await close(b, body("N1-506", 4800, [a], 700));
  expect(await card(a, b)).toEqual(["0", "0"]);
  expect((await row(a)).expectedCard.toString()).toBe("3000");
  expect(last.expectedCard.toString()).toBe("1800");
  expect(last.expectedCash.toString()).toBe("700");
  expect(last.differenceCash.toString()).toBe("0");
});

// Caso 6 · reenvío de la misma declaración tras un cierre exitoso.
it("caso 6: reenviar la misma declaración no vuelve a cerrar ni cambia diferencias", async () => {
  const a = await open(),
    b = await open();
  await sale(a, [["card", 3000]]);
  await sale(b, [["card", 2000]]);
  await close(a, body("N1-507", 5000, [b]));
  await close(b, body("N1-507", 5000, [a]));
  const before = await Promise.all([row(a), row(b)]);
  const retryA = await post(a, body("N1-507", 5000, [b]));
  const retryB = await post(b, body("N1-507", 5000, [a]));
  expect(retryA.status).toBeGreaterThanOrEqual(400);
  expect(retryB.status).toBeGreaterThanOrEqual(400);
  const after = await Promise.all([row(a), row(b)]);
  expect(after.map((s) => s.differenceCard.toString())).toEqual(["0", "0"]);
  expect(after.map((s) => s.closedAt?.toISOString())).toEqual(
    before.map((s) => s.closedAt?.toISOString()),
  );
  expect(
    await app.db.auditLog.count({
      where: { entityId: { in: [a, b] }, action: "shared_terminal" },
    }),
  ).toBe(2);
});

// Caso 6 · dos reenvíos simultáneos de la MISMA caja.
it("caso 6: dos envíos simultáneos del mismo cierre dejan un solo cierre", async () => {
  const a = await open(),
    b = await open();
  await sale(a, [["card", 3000]]);
  await sale(b, [["card", 2000]]);
  await close(a, body("N1-508", 5000, [b]));
  const both = await Promise.all([
    post(b, body("N1-508", 5000, [a])),
    post(b, body("N1-508", 5000, [a])),
  ]);
  expect(both.map((r) => r.status).filter((s) => s === 201)).toHaveLength(1);
  expect(await card(a, b)).toEqual(["0", "0"]);
});

// Caso 7 · otro verifone, otra caja: con la bandera ENCENDIDA, un cierre
// ordinario se rechaza si el número de lote coincide con cualquier cierre
// histórico de la sucursal (sin límite de fecha). Los lotes del verifone son
// secuencias por terminal que se repiten.
it("BRECHA caso 7/8: con la bandera encendida, un lote repetido de otro verifone (o de hace un año) bloquea el cierre ordinario", async () => {
  const old = await open(new Date(Date.now() - 400 * 86400000));
  await sale(old, [["card", 900]]);
  await close(old, body("030", 900));
  await app.db.cashSession.update({
    where: { id: old },
    data: { closedAt: new Date(Date.now() - 399 * 86400000) },
  });
  const c = await open();
  await sale(c, [["card", 1200]]);
  const r = await post(c, body("030", 1200));
  expect(r.status).toBe(400);
  expect(r.body.message).toMatch(/ya está registrado en otra caja/);
  // Con la bandera apagada (comportamiento de hoy) el mismo cierre pasa.
  delete process.env[flag];
  try {
    const ok = await close(c, body("030", 1200));
    expect(ok.differenceCard.toString()).toBe("0");
    expect(ok.closeDetails.sharedTerminal).toBeUndefined();
  } finally {
    process.env[flag] = "true";
  }
});

// Caso 8 · cierre normal de una sola caja con la bandera apagada: idéntico al de hoy.
it("caso 8: con la bandera apagada el cierre individual con sobrante calcula como hoy", async () => {
  const c = await open();
  await sale(c, [["card", 2000]]);
  delete process.env[flag];
  try {
    const one = await close(c, body("N1-509", 5000));
    expect(one.differenceCard.toString()).toBe("3000");
    expect(one.closeDetails.sharedTerminal).toBeUndefined();
  } finally {
    process.env[flag] = "true";
  }
});

// Diagnóstico del código en vivo (bandera apagada = nexora-cloud): cada caja
// compara el total completo del verifone con SU esperado. De ahí el sobrante
// falso: +2.000 en A y +3.000 en B, consolidado +5.000 (el lote contado dos veces).
it("diagnóstico hoy: sin grupo, el total compartido da sobrante falso en las dos cajas", async () => {
  const a = await open(),
    b = await open();
  await sale(a, [["card", 3000]]);
  await sale(b, [["card", 2000]]);
  delete process.env[flag];
  try {
    await close(a, body("N1-510", 5000));
    await close(b, body("N1-510", 5000));
  } finally {
    process.env[flag] = "true";
  }
  expect(await card(a, b)).toEqual(["2000", "3000"]);
  // Si una declara 5.000 y la otra 0: sobrante en una y faltante en la otra.
  const c = await open(),
    e = await open();
  await sale(c, [["card", 3000]]);
  await sale(e, [["card", 2000]]);
  delete process.env[flag];
  try {
    await close(c, body("N1-511", 5000));
    await close(e, body("N1-511", 0));
  } finally {
    process.env[flag] = "true";
  }
  expect(await card(c, e)).toEqual(["2000", "-2000"]);
});

// Caso 7 · cajas de otro verifone con lotes distintos, bandera encendida:
// cierran cada una por su cuenta, como hoy.
it("caso 7: con la bandera encendida, dos cajas con lotes distintos y sin marca cierran por separado", async () => {
  const a = await open(),
    b = await open();
  await sale(a, [["card", 3000]]);
  await sale(b, [["card", 2000]]);
  const ra = await close(a, body("N1-530", 3000));
  const rb = await close(b, body("N1-531", 2100));
  expect([ra.differenceCard.toString(), rb.differenceCard.toString()]).toEqual([
    "0",
    "100",
  ]);
  expect(ra.closeDetails.sharedTerminal).toBeUndefined();
  expect(rb.closeDetails.sharedTerminal).toBeUndefined();
});

// Caso 7 (BRECHA): nada identifica el verifone. Una caja de otro puesto
// (otro registerId) puede quedar reservada por error en el grupo, y entonces
// no puede cerrar con su propio lote: no hay vía para sacarla del grupo.
it("BRECHA caso 7: una caja de otro puesto se puede reservar por error y queda atrapada", async () => {
  const other = await app.db.terminal.create({
    data: { id: randomUUID(), name: "Puesto ficticio 2", branchId: "main" },
  });
  const a = await open();
  const c = await open();
  await app.db.cashSession.update({
    where: { id: c },
    data: { registerId: other.id },
  });
  await sale(a, [["card", 3000]]);
  await sale(c, [["card", 800]]);
  // Se acepta aunque C está en otro puesto (no hay chequeo de terminal).
  await close(a, body("N1-540", 3000, [c]));
  const own = await post(c, body("N1-541", 800));
  expect(own.status).toBe(400);
  expect(own.body.message).toMatch(/pertenece a otro lote compartido/);
  expect((await row(c)).closedAt).toBeNull();
});
