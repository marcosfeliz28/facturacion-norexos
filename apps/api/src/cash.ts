import {
  Body,
  Controller,
  Get,
  Header,
  Inject,
  Param,
  Post,
  Query,
  Res,
} from "@nestjs/common";
import type { Response } from "express";
import { Prisma } from "@prisma/client";
import {
  d,
  money,
  can,
  z,
  cashCloseSchema,
  countDenominations,
  cashDifference,
  deliveredSplit,
  formatAmount,
  formatMoney,
  moneyAmount,
  businessDate,
} from "@fitstore/shared";
import {
  Actor,
  CurrentUser,
  Database,
  Permit,
  RequireTerminal,
  parse,
  uuid,
  amount,
  reason,
  audit,
  bad,
  denied,
  conflict,
  canViewCashExpected,
  seesOpenCashExpected,
} from "./common";
import { cashLock, terminalName, terminalNames } from "./sales";
import { STORE_REPORTS, storeReport, sendStoreReport } from "./reports";
import { managerPinApproval, verifyManagerPin } from "./security";

// Revisión 25-oct #5: intentos de cierre sin cuadrar antes de exigir PIN.
const CLOSE_ATTEMPTS = 2;
// Lote «basura» (4.ª auditoría): se normaliza (sin espacios, puntos, barras,
// guiones, guion bajo ni mayúsculas) y valen como «SIN LOTE» las variantes de
// «no hay» y todo lote sin al menos 2 caracteres alfanuméricos distintos
// (por ejemplo «0», «00», «-», «.», «x», «xx»). Un lote real es el que
// los tiene: «12», «A7», «030», «4081234».
const NO_BATCH_WORDS = new Set([
  "sinlote",
  "sl",
  "na",
  "ninguno",
  "ninguna",
  "nohay",
  "null",
  "none",
]);
export function isNoBatch(raw: string): boolean {
  const text = raw.toLowerCase().replace(/[\s./\\_-]/g, "");
  // Vacío de verdad: lo atiende la regla del lote vacío (olvido). Hecho solo
  // de signos («-», «.», «/»): es basura.
  if (!text) return raw.trim() !== "";
  if (NO_BATCH_WORDS.has(text)) return true;
  // 29-nov: el cero cuenta como carácter. Antes se quitaban los ceros y
  // lotes reales del verifón como «030», «30», «100» o «300» quedaban con
  // un solo carácter distinto y se trataban como SIN LOTE. Siguen siendo
  // basura los de un solo carácter repetido: «0», «00», «x», «xx», «11».
  const meaningful = new Set(text.replace(/[^\p{L}\p{N}]/gu, ""));
  return meaningful.size < 2;
}
// 30-nov: clave con la que se compara un lote contra el de otra caja: la misma
// normalización de isNoBatch (sin espacios, puntos, barras, guiones ni
// mayúsculas). «030» y «30» siguen siendo lotes distintos.
export const batchKey = (raw: string) =>
  raw.toLowerCase().replace(/[\s./\\_-]/g, "");
// Mismo orden de operaciones que batchKey y misma expresión que el índice
// CashSession_branch_batch_key_idx. ICU raíz convierte también fuera de ASCII.
// Se enumeran los espacios ECMAScript porque los de PostgreSQL no coinciden.
const sqlBatchKey = Prisma.sql`translate(lower(("closeDetails"->>'batchNumber') COLLATE "und-x-icu"),
    U&'\\0009\\000A\\000B\\000C\\000D\\0020\\00A0\\1680\\2000\\2001\\2002\\2003\\2004\\2005\\2006\\2007\\2008\\2009\\200A\\2028\\2029\\202F\\205F\\3000\\FEFF\\002E\\002F\\005C\\005F\\002D', '') COLLATE "C"`;
// ICU del servidor y Node pueden reconocer distintas mayúsculas Unicode.
// Para lotes no ASCII añadimos sólo los candidatos con los mismos dígitos
// ASCII (invariantes al normalizar) y verificamos la igualdad con batchKey.
const nonAsciiBatch = Prisma.sql`octet_length("closeDetails"->>'batchNumber') <> length("closeDetails"->>'batchNumber')`;
const rawUnicodeBatch = Prisma.sql`CASE WHEN ${nonAsciiBatch} THEN "closeDetails"->>'batchNumber' END`;
const matchingBatch = (key: string) => Prisma.sql`(
  ${sqlBatchKey} = ${key} OR
  (${nonAsciiBatch} AND
    regexp_replace(("closeDetails"->>'batchNumber') COLLATE "C", '[^0-9]', '', 'g') = ${key.replace(/[^0-9]/g, "")})
)`;
// Corrección del lote de una caja ya cerrada (la cajera escribió «029» y el
// voucher decía «030»). Mismo criterio de motivo que «SIN LOTE»: 10 letras.
export const cashBatchCorrectionSchema = z.object({
  batchNumber: z
    .string()
    .trim()
    .min(1, "Escribe el número de lote correcto del verifón.")
    .max(40),
  reason: z
    .string()
    .trim()
    .max(500)
    .refine((v) => v.replace(/\s/g, "").length >= 10, {
      message:
        "Escribe el motivo de la corrección: al menos 10 letras (qué se escribió mal y qué dice el voucher).",
    }),
  managerPin: z
    .string()
    .regex(/^\d{4,6}$/, "El PIN son de 4 a 6 dígitos.")
    .optional(),
});
const NO_BATCH_MESSAGE =
  "«SIN LOTE» solo vale si hubo cobros con tarjeta y pide una justificación de al menos 10 letras y el PIN de un gerente (la dueña, solo la justificación).";
const CLOSE_ATTEMPTS_MESSAGE =
  "Ya hubo 2 intentos de cierre que no cuadraron. Para cerrar se necesita la justificación y el PIN de otra persona con permiso.";
import { notify } from "./notifications";
import { cashDifferenceMessage } from "./alerts";
import { antirroboLimit, safeAfterCommit } from "./antirrobo";
// Aparte del import anterior de ./sales para no chocar al fusionar ramas.
import { MONEY_TRANSACTION } from "./sales";
import { moneyDb } from "./database-errors";

export async function cashExpected(db: any, session: any) {
  // Sólo las columnas que se suman (D-M6): sin select, Prisma traía también
  // Payment.proofUrl, la foto base64 de cada abono (26 MB con 20 fotos),
  // dentro de transacciones que retienen el bloqueo de la caja.
  const payments = await db.payment.findMany({
    where: {
      cashSessionId: session.id,
      sale: { status: "completed" },
      // M-3: una transferencia de venta rechazada no entró (pasó a cobrar).
      status: { not: "rejected" },
      OR: [{ entryType: { not: "installment" } }, { status: "ok" }],
    },
    select: {
      method: true,
      amount: true,
      currency: true,
      change: true,
      amountUsd: true,
    },
  });
  const movements = await db.cashMovement.findMany({
    where: { sessionId: session.id },
  });
  const returns = await db.saleReturn.findMany({
    where: { cashSessionId: session.id },
    select: { refundMethod: true, refundAmount: true },
  });
  const expected = {
    cash: d(session.openingAmount),
    card: d(0),
    transfer: d(0),
  };
  let usd = d(0);
  for (const p of payments)
    if (p.currency === "USD") {
      // Los dólares van a su gaveta; de los pesos sólo sale el vuelto.
      usd = usd.plus(p.amountUsd);
      expected.cash = expected.cash.minus(p.change);
    } else if (p.method in expected)
      expected[p.method as keyof typeof expected] = expected[
        p.method as keyof typeof expected
      ].plus(p.amount);
  for (const m of movements)
    expected.cash = expected.cash.plus(
      m.type === "in" ? m.amount : d(m.amount).negated(),
    );
  for (const r of returns)
    if (r.refundMethod in expected)
      expected[r.refundMethod as keyof typeof expected] = expected[
        r.refundMethod as keyof typeof expected
      ].minus(r.refundAmount);
  return {
    cash: money(expected.cash),
    card: money(expected.card),
    transfer: money(expected.transfer),
    usd: money(usd),
    movements,
  };
}
// Esperado de varias cajas a la vez (GET /cash-sessions): una consulta
// agrupada por tabla en vez de tres por caja; con 100 cajas en paralelo el
// pool de Prisma se agotaba (P2024). Misma fórmula que cashExpected, que
// sigue siendo la del cierre y los movimientos; tests/perf-api.test.ts
// comprueba que ambas coinciden.
export async function cashExpectedMany(db: any, sessions: any[]) {
  const result = new Map<string, Awaited<ReturnType<typeof cashExpected>>>();
  const ids = sessions.map((s) => s.id);
  if (!ids.length) return result;
  const payments = await db.payment.groupBy({
    by: ["cashSessionId", "method", "currency"],
    where: {
      cashSessionId: { in: ids },
      sale: { status: "completed" },
      // M-3: igual que cashExpected, una transferencia de venta rechazada no
      // entró en la caja (pasó a cobrar) y no cuenta en la lista de cajas.
      status: { not: "rejected" },
      OR: [{ entryType: { not: "installment" } }, { status: "ok" }],
    },
    _sum: { amount: true, change: true, amountUsd: true },
  });
  const movements = await db.cashMovement.findMany({
    where: { sessionId: { in: ids } },
  });
  const returns = await db.saleReturn.groupBy({
    by: ["cashSessionId", "refundMethod"],
    where: { cashSessionId: { in: ids } },
    _sum: { refundAmount: true },
  });
  for (const session of sessions) {
    const expected = {
      cash: d(session.openingAmount),
      card: d(0),
      transfer: d(0),
    };
    let usd = d(0);
    for (const p of payments) {
      if (p.cashSessionId !== session.id) continue;
      if (p.currency === "USD") {
        usd = usd.plus(p._sum.amountUsd ?? 0);
        expected.cash = expected.cash.minus(p._sum.change ?? 0);
      } else if (p.method in expected)
        expected[p.method as keyof typeof expected] = expected[
          p.method as keyof typeof expected
        ].plus(p._sum.amount ?? 0);
    }
    const own = movements.filter((m: any) => m.sessionId === session.id);
    for (const m of own)
      expected.cash = expected.cash.plus(
        m.type === "in" ? m.amount : d(m.amount).negated(),
      );
    for (const r of returns)
      if (r.cashSessionId === session.id && r.refundMethod in expected)
        expected[r.refundMethod as keyof typeof expected] = expected[
          r.refundMethod as keyof typeof expected
        ].minus(r._sum.refundAmount ?? 0);
    result.set(session.id, {
      cash: money(expected.cash),
      card: money(expected.card),
      transfer: money(expected.transfer),
      usd: money(usd),
      movements: own,
    });
  }
  return result;
}
const sharedEnabled = () => process.env.CASH_SHARED_TERMINAL_ENABLED === "true";
const sharedInput = z.object({
  sharedTerminal: z
    .object({
      withSessionIds: z.array(uuid).min(1),
    })
    .strict()
    .optional(),
});
const DUPLICATE_BATCH =
  "Ese número de lote ya está registrado en otra caja cerrada de este comercio. Revisa el voucher del verifón.";
const OTHER_GROUP =
  "Esta caja pertenece a otro lote compartido. Revisa el lote y selecciona todas las cajas del grupo.";

type SharedMark = {
  group: string;
  withSessionIds: string[];
  withLabels: string[];
  markedBy: string;
  markedAt: string;
  approvedBy: string;
  pending: boolean;
  discrepancy: boolean;
  included: boolean;
};

const sharedMark = (session: any): SharedMark | undefined =>
  session.closeDetails?.sharedTerminal;

async function lockBatches(tx: any, branchId: string) {
  await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtext(${"cash-batch-correction:" + branchId}))::text AS locked`;
}

async function sessionLabels(tx: any, branchId: string, sessions: any[]) {
  const names = await terminalNames(
    tx,
    sessions.map((s) => s.registerId),
  );
  const users: { id: string; name: string }[] = await tx.user.findMany({
    where: { branchId, id: { in: sessions.map((s) => s.userId) } },
    select: { id: true, name: true },
  });
  const byId = new Map(users.map((u) => [u.id, u.name]));
  return (s: any) =>
    [names(s.registerId), byId.get(s.userId)].filter(Boolean).join(" · ");
}

// El lote y el conjunto de sesiones quedan fijados por la primera declaración.
// Una sesión reservada no puede salir del grupo cerrando en otro lote.
async function checkBatch(
  tx: any,
  branchId: string,
  id: string,
  batch: string,
  others?: string[],
) {
  const enabled = sharedEnabled();
  const key = batch && !isNoBatch(batch) ? batchKey(batch) : "";
  const ids = new Set([id, ...(others ?? [])]);
  // Otro lote también puede reservar una de las cajas del grupo. Incluir
  // ambas direcciones de la relación, incluso con la función apagada.
  const members = [...ids];
  const rows = (await tx.$queryRaw`
    SELECT id, ${sqlBatchKey} = ${key} AS same, ${rawUnicodeBatch} AS original,
      "closeDetails"->'sharedTerminal' AS mark FROM "CashSession"
    WHERE "branchId" = ${branchId} AND "closedAt" IS NOT NULL
      AND "closeDetails"->>'batchNumber' IS NOT NULL
      AND (${enabled} OR "closeDetails"->'sharedTerminal' IS NOT NULL)
      AND (
        (${key} <> '' AND ${matchingBatch(key)}) OR
        ("closeDetails"->'sharedTerminal' IS NOT NULL AND (
          id = ANY(${members}::uuid[]) OR
          ("closeDetails" #> '{sharedTerminal,withSessionIds}') ?| ${members}::text[]
        ))
      )
  `) as { id: string; same: boolean; original: string | null; mark: SharedMark | null }[];
  for (const row of rows) {
    const same = key && (row.original === null ? row.same : batchKey(row.original) === key);
    const mark = row.mark;
    if (!others) {
      if (same) bad(DUPLICATE_BATCH);
      if (mark?.pending && mark.withSessionIds.includes(id)) bad(OTHER_GROUP);
      continue;
    }
    if (same && !mark) bad(DUPLICATE_BATCH);
    if (
      !mark ||
      (!same &&
        !ids.has(row.id) &&
        !mark.withSessionIds.some((x) => ids.has(x)))
    )
      continue;
    if (
      !same ||
      !mark.pending ||
      mark.group !== key ||
      !ids.has(row.id) ||
      mark.withSessionIds.length !== others.length ||
      !mark.withSessionIds.every((x) => ids.has(x))
    )
      bad(OTHER_GROUP);
  }
}

async function lockMembers(
  tx: any,
  branchId: string,
  ids: string[],
  closedOnly = false,
) {
  // El cierre reserva también las abiertas. El recálculo sólo bloquea las
  // cerradas: otra caja del grupo puede estar cobrando. El LEFT JOIN comprueba
  // pertenencia y distingue una abierta de una cerrada ocupada, sin esperarla.
  // Para calcular usamos los valores de la fila bloqueada, no los de la revisión.
  const rows: any[] = await tx.$queryRaw`
    WITH locked AS (
      SELECT * FROM "CashSession"
      WHERE "branchId" = ${branchId} AND id = ANY(${ids}::uuid[])
        AND (NOT ${closedOnly} OR "closedAt" IS NOT NULL)
      ORDER BY id FOR UPDATE SKIP LOCKED
    )
    SELECT locked.*, s."closedAt" IS NOT NULL AS "wasClosed"
    FROM "CashSession" s LEFT JOIN locked ON locked.id = s.id
    WHERE s."branchId" = ${branchId} AND s.id = ANY(${ids}::uuid[])
    ORDER BY s.id`;
  if (rows.length !== ids.length)
    bad("Selecciona únicamente cajas de esta sucursal.");
  if (rows.some((row) => !row.id && (!closedOnly || row.wasClosed)))
    conflict(
      "Otra operación está actualizando una caja del grupo. Vuelve a intentar.",
    );
  return rows.filter((row) => row.id);
}

// El último cierre se identifica al serializar las declaraciones. No depende
// de marcas horarias empatadas ni del orden de una consulta posterior.
export function groupCardDifference(
  sessions: any[],
  expectedBySession: ReadonlyMap<string, { card: number }>,
) {
  const result = new Map<string, number>();
  let total = d(0);
  for (const s of sessions) {
    const expected = expectedBySession.get(s.id);
    if (!expected) bad("No se pudo calcular la tarjeta del grupo.");
    total = total.plus(expected.card);
    result.set(s.id, 0);
  }
  const reporter = sessions.find((s) => !sharedMark(s)?.included);
  if (reporter)
    result.set(reporter.id, money(d(reporter.countedCard).minus(total)));
  return result;
}

async function sharedClose(
  tx: any,
  session: any,
  others: string[],
  batch: string,
  countedCard: number,
  actor: Actor,
  approvedBy: string,
  expectedCard: number,
) {
  const peers = await lockMembers(tx, actor.branchId, others);
  const closed = peers.filter((s) => s.closedAt);
  const group = batchKey(batch);
  if (
    closed.some(
      (s) => sharedMark(s)?.group !== group || !sharedMark(s)?.pending,
    )
  )
    bad(OTHER_GROUP);
  const pending = peers.length !== closed.length;
  const discrepancy = closed.some((s) => !d(s.countedCard).eq(countedCard));
  const label = await sessionLabels(tx, actor.branchId, peers);
  const mark: SharedMark = {
    group,
    withSessionIds: others,
    withLabels: others.map((id) => label(peers.find((s) => s.id === id))),
    markedBy: actor.id,
    markedAt: new Date().toISOString(),
    approvedBy,
    pending,
    discrepancy,
    included: pending,
  };
  const declarations = [
    ...closed,
    { id: session.id, countedCard, closeDetails: { sharedTerminal: mark } },
  ];
  const expected = new Map<string, { card: number }>(
    closed.map((s) => [s.id, { card: s.expectedCard }]),
  );
  expected.set(session.id, { card: expectedCard });
  const card = groupCardDifference(declarations, expected).get(session.id)!;
  const changed = closed
    .filter((peer) => {
      const before = sharedMark(peer)!;
      return before.pending !== pending || before.discrepancy !== discrepancy;
    })
    .map((peer) => peer.id);
  if (changed.length) {
    const flags = JSON.stringify({ pending, discrepancy });
    const updated = await tx.$executeRaw`
      UPDATE "CashSession"
      SET "closeDetails" = jsonb_set("closeDetails", '{sharedTerminal}',
        ("closeDetails"->'sharedTerminal') || ${flags}::jsonb)
      WHERE "branchId" = ${actor.branchId} AND id = ANY(${changed}::uuid[])
        AND "closedAt" IS NOT NULL`;
    if (updated !== changed.length) conflict(OTHER_GROUP);
  }
  await audit(
    tx,
    actor,
    "shared_terminal",
    "cash",
    session.id,
    undefined,
    mark,
  );
  return { mark, card };
}

// Diferencias de una caja cerrada: contado (+ vales) contra lo esperado.
function closeDifferences(session: any, expected: any, groupCard?: number) {
  const vouchers = (session.closeDetails as any)?.vouchers ?? 0;
  return {
    cash: money(
      d(session.countedCash ?? 0)
        .plus(vouchers)
        .minus(expected.cash),
    ),
    card: groupCard ?? money(d(session.countedCard ?? 0).minus(expected.card)),
    transfer: money(d(session.countedTransfer ?? 0).minus(expected.transfer)),
    usd: money(
      d((session.closeDetails as any)?.countedUsd ?? 0).minus(
        expected.usd ?? 0,
      ),
    ),
  };
}
export { canViewCashExpected } from "./common";

// El cierre de una cajera es realmente ciego: cualquier diferencia exige una
// explicación, sin comunicar si está cerca o lejos del monto esperado. Quien
// gestiona ventas conserva el umbral configurable para cierres supervisados.
export function cashCloseRequiresNote(
  actor: Actor,
  differences: {
    cash: unknown;
    card: unknown;
    transfer: unknown;
    usd?: unknown;
  },
  differenceLimit: number,
  usdRate = 0,
) {
  const values = [
    Math.abs(Number(differences.cash)),
    Math.abs(Number(differences.card)),
    Math.abs(Number(differences.transfer)),
    // Dólares: el umbral está en pesos, se compara su equivalente.
    Math.abs(Number(differences.usd ?? 0)) * (Number(usdRate) || 0),
  ];
  if (!canViewCashExpected(actor) && Number(differences.usd ?? 0) !== 0)
    return true;
  return canViewCashExpected(actor)
    ? Math.max(...values) > differenceLimit
    : values.some((value) => value > 0);
}
// Cierres hechos con la regla «las transferencias las suma el sistema»
// (commit 02a834e4 del 14-oct; se toma desde el 16-oct por margen de
// despliegue): los nuevos llevan la marca; los demás se reconocen por fecha.
const AUTO_TRANSFER_SINCE = new Date("2026-10-16T04:00:00.000Z");
export function transferCountedBySystem(session: any) {
  if ((session.closeDetails as any)?.transferBySystem === true) return true;
  return (
    !!session.closedAt && new Date(session.closedAt) >= AUTO_TRANSFER_SINCE
  );
}
// Recalcula lo esperado de una caja ya cerrada (venta offline sincronizada o
// transferencia verificada después del cierre) y guarda las diferencias.
export async function refreshClosedCash(tx: any, session: any) {
  const mark = sharedMark(session);
  if (mark) {
    await lockBatches(tx, session.branchId);
    const closed = await lockMembers(
      tx,
      session.branchId,
      [session.id, ...mark.withSessionIds],
      true,
    );
    if (
      !closed.some((s) => s.id === session.id) ||
      closed.some((s) => sharedMark(s)?.group !== mark.group)
    )
      bad(OTHER_GROUP);
    const expected = await cashExpectedMany(tx, closed);
    const cards = groupCardDifference(closed, expected);
    const updates = closed.map((member) => ({
      id: member.id,
      ...closedCashUpdate(member, expected.get(member.id)!, cards.get(member.id)),
    }));
    // Una única escritura con los mismos importes redondeados que el cierre
    // individual. Si no aplica USD o transferencia automática, conservar el dato.
    const values = updates.map(({ id, data }) => ({ id, ...data }));
    const updated = await tx.$executeRaw`
      UPDATE "CashSession" AS s SET
        "countedTransfer" = COALESCE(v."countedTransfer", s."countedTransfer"),
        "closeDetails" = COALESCE(v."closeDetails", s."closeDetails"),
        "expectedCash" = v."expectedCash",
        "expectedCard" = v."expectedCard",
        "expectedTransfer" = v."expectedTransfer",
        "differenceCash" = v."differenceCash",
        "differenceCard" = v."differenceCard",
        "differenceTransfer" = v."differenceTransfer",
        difference = v.difference
      FROM jsonb_to_recordset(${JSON.stringify(values)}::jsonb) AS v(
        id uuid, "countedTransfer" numeric, "closeDetails" jsonb,
        "expectedCash" numeric, "expectedCard" numeric, "expectedTransfer" numeric,
        "differenceCash" numeric, "differenceCard" numeric,
        "differenceTransfer" numeric, difference numeric)
      WHERE s.id = v.id AND s."branchId" = ${session.branchId}
        AND s."closedAt" IS NOT NULL`;
    if (updated !== closed.length) conflict(OTHER_GROUP);
    return updates.find((u) => u.id === session.id)!.differences;
  }
  const { data, differences } = closedCashUpdate(
    session,
    await cashExpected(tx, session),
  );
  await tx.cashSession.update({ where: { id: session.id }, data });
  return differences;
}

function closedCashUpdate(
  session: any,
  expected: Awaited<ReturnType<typeof cashExpected>>,
  groupCard?: number,
) {
  // A2 (auditoría 19-nov): desde el 14-oct la transferencia «contada» la pone
  // el sistema al cerrar (= esperada), no la cajera. Si después se verifica un
  // abono o se rechaza una transferencia, lo contado sigue a lo esperado para
  // no inventar un faltante/sobrante de transferencia. Los cierres anteriores
  // pudieron traer una cifra escrita por la cajera: ésos no se pisan.
  const autoTransfer = transferCountedBySystem(session);
  const differences = closeDifferences(
    autoTransfer ? { ...session, countedTransfer: expected.transfer } : session,
    expected,
    groupCard,
  );
  const details = (session.closeDetails as any) ?? {};
  return {
    differences,
    data: {
      ...(autoTransfer ? { countedTransfer: expected.transfer } : {}),
      // Los cierres anteriores al pago en dólares no esperaban US$: no se
      // les inventa un descuadre al recalcular.
      ...(details.expectedUsd !== undefined || expected.usd
        ? {
            closeDetails: {
              ...details,
              expectedUsd: expected.usd,
              differenceUsd: differences.usd,
            },
          }
        : {}),
      expectedCash: expected.cash,
      expectedCard: expected.card,
      expectedTransfer: expected.transfer,
      differenceCash: differences.cash,
      differenceCard: differences.card,
      differenceTransfer: differences.transfer,
      difference: money(
        d(differences.cash).plus(differences.card).plus(differences.transfer),
      ),
    },
  };
}
// A3 (auditoría 19-nov): abrir con menos fondo del que dejó el último cierre
// no se bloquea (solo pide nota, dueña 15-oct), pero deja una alerta alta con
// el faltante, quién abrió y la nota para que gerencia lo revise.
export async function openingShortfallAlert(
  tx: any,
  actor: Actor,
  session: { id: string; branchId: string; openingAmount: unknown },
  shortfall: { suggested: number },
  note: string | undefined,
) {
  const missing = d(shortfall.suggested).minus(session.openingAmount as any);
  await tx.alert.upsert({
    where: { key: "opening-shortfall:" + session.id },
    create: {
      key: "opening-shortfall:" + session.id,
      type: "opening_shortfall",
      severity: "high",
      entityId: session.id,
      branchId: session.branchId,
      message:
        `Fondo de apertura menor: ${actor.name} abrió con RD$ ${formatAmount(Number(session.openingAmount))}; ` +
        `el último cierre dejó RD$ ${formatAmount(shortfall.suggested)} (faltan RD$ ${formatAmount(Number(missing))}). ` +
        `Nota: ${note ?? ""}`,
    },
    update: {},
  });
}
// #6 (revisión 25-oct): algo cambió una caja ya cerrada (método corregido,
// venta sin conexión registrada o anulación después del cierre). Lo pide con
// justificación quien lo hace y queda una alerta para la dueña; si entró
// tarjeta y el cierre no tiene lote del verifón, otra alerta «falta lote».
export async function closedCashChanged(
  tx: any,
  actor: Actor,
  session: any,
  change: { ref: string; what: string; reason: string; differences: any },
) {
  const cashier = await tx.user.findUnique({
    where: { id: session.userId },
    select: { name: true },
  });
  const diff = change.differences ?? {};
  const message =
    `Caja cerrada de ${cashier?.name ?? "otra persona"} cambiada por ${actor.name}: ${change.what}. ` +
    `Justificación: ${change.reason}. Diferencia ahora: efectivo RD$ ${formatAmount(Number(diff.cash ?? 0))}, ` +
    `tarjeta RD$ ${formatAmount(Number(diff.card ?? 0))}, transferencia RD$ ${formatAmount(Number(diff.transfer ?? 0))}, ` +
    `dólares US$ ${formatAmount(Number(diff.usd ?? 0))}.`;
  await tx.alert.upsert({
    where: { key: `cash-after-close:${session.id}:${change.ref}` },
    create: {
      key: `cash-after-close:${session.id}:${change.ref}`,
      type: "cash_after_close",
      severity: "high",
      entityId: session.id,
      branchId: session.branchId,
      message,
    },
    update: { message, status: "new" },
  });
  // «SIN LOTE» (closeDetails.noBatch) cuenta como lote ausente.
  if (
    (session.closeDetails as any)?.batchNumber &&
    !(session.closeDetails as any)?.noBatch
  )
    return;
  const cards = await tx.payment.count({
    where: {
      cashSessionId: session.id,
      method: "card",
      sale: { status: "completed" },
      status: { not: "rejected" },
    },
  });
  if (cards)
    await tx.alert.upsert({
      where: { key: "card-batch-missing:" + session.id },
      create: {
        key: "card-batch-missing:" + session.id,
        type: "card_batch_missing",
        severity: "high",
        entityId: session.id,
        branchId: session.branchId,
        message: `Falta lote: la caja cerrada de ${cashier?.name ?? "otra persona"} tiene pagos con tarjeta y su cierre no tiene número de lote del verifón.`,
      },
      update: { status: "new" },
    });
}
// Cierre con «SIN LOTE»: la alerta alta existente «Falta lote» (misma clave que
// la de una caja cambiada después del cierre) con el motivo en el mensaje. Se
// crea dentro de la transacción del cierre; el upsert es idempotente.
export async function noBatchAlert(
  tx: any,
  session: { id: string; userId: string; branchId: string },
  noBatch: {
    reason?: string;
    by?: { id?: string; name?: string };
    approvedBy?: string | null;
  },
) {
  const [cashier, approver] = await Promise.all([
    tx.user.findUnique({
      where: { id: session.userId },
      select: { name: true },
    }),
    noBatch.approvedBy && noBatch.approvedBy !== noBatch.by?.id
      ? tx.user.findUnique({
          where: { id: noBatch.approvedBy },
          select: { name: true },
        })
      : null,
  ]);
  const message = `Falta lote: la caja de ${cashier?.name ?? "otra persona"} se cerró con SIN LOTE (tiene pagos con tarjeta y no hay número de lote del verifón). Cerró ${noBatch.by?.name ?? "una persona"}${approver ? `, aprobó ${approver.name}` : ""}. Motivo: ${String(noBatch.reason ?? "").slice(0, 200)}`;
  await tx.alert.upsert({
    where: { key: "card-batch-missing:" + session.id },
    create: {
      key: "card-batch-missing:" + session.id,
      type: "card_batch_missing",
      severity: "high",
      entityId: session.id,
      branchId: session.branchId,
      message,
    },
    update: { message, status: "new" },
  });
}
// Hallazgo 19: cierre con total de la terminal en 0 aunque el sistema esperaba
// tarjeta. Siempre queda una alerta alta para la dueña (se crea tras el cierre).
export async function cardZeroCloseAlert(
  db: any,
  actor: Actor,
  sessionId: string,
  reason: string,
) {
  const session = await db.cashSession.findFirst({
    where: { id: sessionId, branchId: actor.branchId },
    select: { id: true, userId: true, branchId: true },
  });
  if (!session) return;
  const cashier = await db.user.findUnique({
    where: { id: session.userId },
    select: { name: true },
  });
  const by = session.userId === actor.id ? "" : ` (cerrada por ${actor.name})`;
  await db.alert.upsert({
    where: { key: "card-zero-close:" + session.id },
    create: {
      key: "card-zero-close:" + session.id,
      type: "card_zero_close",
      severity: "high",
      entityId: session.id,
      branchId: session.branchId,
      message: `Cierre con tarjeta en cero: la caja de ${cashier?.name ?? "otra persona"}${by} se cerró con el total de la terminal en cero aunque el sistema registró cobros con tarjeta. Justificación: ${reason.trim().slice(0, 200)}`,
    },
    update: {},
  });
}
// Hallazgo 24 (dueña, 23-nov): al cerrar una caja, si los faltantes de esa
// persona (diferencias negativas de efectivo y de tarjeta; un sobrante no
// compensa) en los últimos 7 días llegan a `shortfallWeekLimit` (RD$ 500 por
// defecto), alerta alta para la dueña. Sólo cuando ESTE cierre tiene faltante:
// un cierre limpio no repite el aviso de faltantes anteriores. La clave es la
// de la caja que cierra: reintentar el mismo cierre no duplica la alerta. No
// bloquea el cierre y se crea después de confirmarlo. El mensaje trae montos de faltantes, nunca lo esperado.
export async function shortfallWeekAlert(
  tx: any,
  session: { id: string; userId: string; branchId: string },
  closed: { differenceCash: unknown; differenceCard: unknown },
  settings: unknown,
) {
  // Una diferencia nula (cierres antiguos) cuenta como 0, nunca lanza.
  const short = (value: unknown) =>
    value == null || !d(value as any).lt(0) ? d(0) : d(value as any).neg();
  const shortOf = (r: { differenceCash: unknown; differenceCard: unknown }) =>
    short(r.differenceCash).plus(short(r.differenceCard));
  if (!shortOf(closed).gt(0)) return;
  const since = new Date(Date.now() - 7 * 86_400_000);
  const rows = await tx.cashSession.findMany({
    where: {
      branchId: session.branchId,
      userId: session.userId,
      closedAt: { gte: since },
    },
    select: { differenceCash: true, differenceCard: true },
  });
  const cash = rows.reduce(
    (a: any, r: any) => a.plus(short(r.differenceCash)),
    d(0),
  );
  const card = rows.reduce(
    (a: any, r: any) => a.plus(short(r.differenceCard)),
    d(0),
  );
  const total = cash.plus(card);
  const limit = antirroboLimit(settings, "shortfallWeekLimit");
  if (total.lt(limit)) return;
  const person = await tx.user.findUnique({
    where: { id: session.userId },
    select: { name: true },
  });
  const count = rows.filter((r: any) => shortOf(r).gt(0)).length;
  await tx.alert.upsert({
    where: { key: "shortfall-week:" + session.id },
    create: {
      key: "shortfall-week:" + session.id,
      type: "shortfall_week",
      severity: "high",
      entityId: session.id,
      branchId: session.branchId,
      message:
        `Faltantes acumulados: ${person?.name ?? "una persona"} suma RD$ ${formatAmount(Number(total))} de faltante en los últimos 7 días ` +
        `(efectivo RD$ ${formatAmount(Number(cash))}, tarjeta RD$ ${formatAmount(Number(card))}) en ${count} ${count === 1 ? "cierre" : "cierres"}; ` +
        `el aviso salta desde RD$ ${formatAmount(limit)}.`,
    },
    update: {},
  });
}
const sumOf = (rows: { amount: unknown }[]) =>
  money(rows.reduce((a, r) => a.plus(r.amount as any), d(0)));
// Datos del impreso «Cuadre de Caja» (docs/tienda/CUADRE_REPORTES_FACTURA.md).
export async function buildCuadre(db: any, actor: Actor, session: any) {
  const [settingsRow, terminal, cashier, sales, installments, movements] =
    await Promise.all([
      db.settings.findUnique({ where: { id: session.branchId } }),
      UUID_RE.test(session.registerId)
        ? db.terminal.findUnique({ where: { id: session.registerId } })
        : null,
      db.user.findUnique({ where: { id: session.userId } }),
      db.sale.findMany({
        where: { cashSessionId: session.id, branchId: session.branchId },
        include: { payments: true },
      }),
      db.payment.findMany({
        where: {
          cashSessionId: session.id,
          entryType: "installment",
          sale: { status: "completed" },
        },
        include: {
          sale: {
            include: {
              payments: true,
              customer: { select: { name: true } },
            },
          },
        },
        orderBy: { createdAt: "asc" },
      }),
      db.cashMovement.findMany({ where: { sessionId: session.id } }),
    ]);
  const returns = await db.saleReturn.findMany({
    where: { cashSessionId: session.id },
  });
  // Hallazgo 4 (19-nov): los cobros de venta se cuentan por la caja del
  // pago, como en cashExpected. Así un cobro movido a otra caja sale de este
  // cuadre y entra en el de la otra, y la diferencia impresa es la guardada.
  const salePayments = await db.payment.findMany({
    where: {
      cashSessionId: session.id,
      entryType: "sale",
      sale: { status: "completed", branchId: session.branchId },
    },
  });
  // Las ventas devueltas en esta caja, aunque se vendieran en otra: el cuadre
  // nombra cada devolución con su venta original (R9-A02).
  const returnedSales = returns.length
    ? await db.sale.findMany({
        where: { id: { in: returns.map((r: any) => r.saleId) } },
        select: { id: true, number: true, cashSessionId: true },
      })
    : [];
  const settings = (settingsRow?.data ?? {}) as any;
  const details = (session.closeDetails ?? {}) as any;
  const completed = sales.filter((s: any) => s.status === "completed");
  const voided = sales.filter((s: any) => s.status === "voided");
  // Ventas por forma de pago (lo cobrado al vender, neto del cambio).
  const salesByMethod: Record<string, number> = {};
  for (const method of [
    "cash",
    "card",
    "transfer",
    "credit",
    "cod",
    "credit_note",
  ])
    salesByMethod[method] = sumOf(
      salePayments
        .filter((p: any) => p.method === method && p.status !== "rejected")
        // Efectivo en dólares: a la gaveta de pesos sólo le toca el vuelto.
        .map((p: any) =>
          p.currency === "USD" ? { amount: d(p.change).negated() } : p,
        ),
    );
  const usdSales = salePayments.filter((p: any) => p.currency === "USD");
  const expectedUsd = money(
    usdSales.reduce((a: any, p: any) => a.plus(p.amountUsd), d(0)),
  );
  // Abonos de la caja: recibos CxC y cobros de contraentrega van aparte.
  const isCod = (p: any) =>
    p.sale.payments.some(
      (x: any) => x.method === "cod" && x.entryType === "sale",
    );
  const byMethod = (rows: any[]) => {
    const ok = rows.filter((p) => p.status === "ok");
    const out = {
      cash: sumOf(ok.filter((p) => p.method === "cash")),
      card: sumOf(ok.filter((p) => p.method === "card")),
      transfer: sumOf(ok.filter((p) => p.method === "transfer")),
      total: sumOf(ok),
      pendingVerification: sumOf(
        rows.filter((p) => p.status === "pending_verification"),
      ),
    };
    return out;
  };
  const receiptRows = installments.filter((p: any) => !isCod(p));
  const codRows = installments.filter(isCod);
  const receipts = byMethod(receiptRows);
  const codCollected = byMethod(codRows);
  const cashIn = sumOf(movements.filter((m: any) => m.type === "in"));
  const cashOut = sumOf(movements.filter((m: any) => m.type === "out"));
  const refunds = sumOf(
    returns
      .filter((r: any) => r.refundMethod === "cash")
      .map((r: any) => ({ amount: r.refundAmount })),
  );
  // Punto 10: todo lo que entra en efectivo menos lo que sale.
  const cashSalesDetail = {
    sales: salesByMethod.cash,
    receipts: receipts.cash,
    cod: codCollected.cash,
    cashIn,
    refunds,
    cashOut,
    total: money(
      d(salesByMethod.cash)
        .plus(receipts.cash)
        .plus(codCollected.cash)
        .plus(cashIn)
        .minus(refunds)
        .minus(cashOut),
    ),
  };
  const closed = !!session.closedAt;
  const counted =
    session.countedCash === null || session.countedCash === undefined
      ? null
      : Number(session.countedCash);
  const vouchers = Number(details.vouchers ?? 0);
  const opening = Number(session.openingAmount);
  const differenceDop =
    counted === null
      ? null
      : cashDifference({
          counted,
          vouchers,
          cashSales: cashSalesDetail.total,
          opening,
        });
  const usdRate = details.usdRate ?? settings.usdRate ?? null;
  const eurRate = details.eurRate ?? settings.eurRate ?? null;
  const foreign = (counted: number, rate: number | null, expected = 0) => ({
    counted,
    expected,
    difference: money(d(counted).minus(expected)),
    rate,
    dop: rate ? money(d(counted).times(rate)) : null,
  });
  const countedUsd = Number(details.countedUsd ?? 0);
  const countedEur = Number(details.countedEur ?? 0);
  const differenceUsd = money(d(countedUsd).minus(expectedUsd));
  // Rentabilidad: ventas sin ITBIS menos costo, neto de las devoluciones que
  // se registraron EN ESTA caja. Una devolución hecha después desde otra caja
  // ajusta el cuadre de esa otra caja, con referencia a la venta original; el
  // cierre ya aprobado no se reescribe (R9-A02).
  const showProfit = can(actor.permissions, "profit:read");
  const profit = showProfit
    ? money(
        completed
          .reduce(
            (a: any, s: any) =>
              a.plus(s.total).minus(s.taxTotal).minus(s.costTotal),
            d(0),
          )
          .minus(
            returns.reduce(
              (b: any, r: any) =>
                b.plus(r.total).minus(r.taxTotal).minus(r.costTotal),
              d(0),
            ),
          ),
      )
    : null;
  const total = money(
    completed.reduce((a: any, s: any) => a.plus(s.total), d(0)),
  );
  const discounts = money(
    completed.reduce((a: any, s: any) => a.plus(s.discountTotal), d(0)),
  );
  const values: [string, string, number | null][] = [
    ["credit", "Crédito RD$", salesByMethod.credit],
    ["cash", "Efectivo RD$", counted],
    ["cards", "Tarjetas", salesByMethod.card],
    ["transfers", "Transferencia", salesByMethod.transfer],
    ["vouchers", "Vale de caja", vouchers],
    ["usd", "Dólares US$", countedUsd],
    ["eur", "Euro €", countedEur],
    ["tickets", "Cantidad ticket", completed.length],
    ["voidedTickets", "Ticket nulo", voided.length],
    ["cashSales", "Total en venta efectivo", cashSalesDetail.total],
    ["receipts", "Recibos CxC", receipts.total],
    ["differenceDop", "Diferencias RD$", differenceDop],
    ["differenceUsd", "Diferencias US$", closed ? differenceUsd : null],
    ["differenceEur", "Diferencias €", closed ? countedEur : null],
    ["discounts", "Total Desc.", discounts],
    ["total", "Total", total],
    ["profit", "Rentabilidad", profit],
    ["openingAmount", "Fondo Caja inicial", opening],
  ];
  const counts = countDenominations(details.denominations ?? {});
  const split = closed
    ? {
        delivered: details.delivered ?? null,
        left: details.left ?? null,
      }
    : { delivered: null, left: null };
  // Dueña (21-oct): falte o sobre, el descuadre se ve en grande con su
  // justificación y quién lo aprobó.
  const offCash = closed ? Number(session.differenceCash ?? 0) : 0;
  const offCard = closed ? Number(session.differenceCard ?? 0) : 0;
  const offTransfer = closed ? Number(session.differenceTransfer ?? 0) : 0;
  // Sólo los cierres con pago en dólares guardan la diferencia en US$; en
  // los anteriores no se esperaban dólares y no se marca descuadre.
  const offUsd = closed ? Number(details.differenceUsd ?? 0) : 0;
  const approverIds = [
    details.cashApprovedBy,
    details.cardApprovedBy,
    details.usdApprovedBy,
  ].filter(Boolean);
  const approvers = approverIds.length
    ? await db.user.findMany({
        where: { id: { in: approverIds } },
        select: { id: true, name: true },
      })
    : [];
  const nameOf = (id: unknown) =>
    approvers.find((u: any) => u.id === id)?.name ?? null;
  const descuadre =
    offCash || offCard || offTransfer || offUsd
      ? {
          cash: offCash,
          card: offCard,
          transfer: offTransfer,
          usd: offUsd,
          usdApprovedBy: nameOf(details.usdApprovedBy),
          reason: details.differenceReason ?? null,
          resolution: details.differenceResolution?.note ?? null,
          notes: session.notes ?? null,
          cashApprovedBy: nameOf(details.cashApprovedBy),
          cardApprovedBy: nameOf(details.cardApprovedBy),
        }
      : null;
  return {
    sessionId: session.id,
    title: "Cuadre de Caja",
    descuadre,
    // CPC-2: lote del verifón.
    ...(details.sharedTerminal
      ? { sharedTerminal: details.sharedTerminal }
      : {}),
    cardBatch: details.batchNumber ? { number: details.batchNumber } : null,
    footer: "FIN DEL CUADRE",
    business: {
      name: settings.name ?? "",
      branchName: settings.branchName ?? "",
      address: settings.address ?? "",
      legalId: settings.legalId ?? "",
      phone: settings.phone ?? "",
      phone2: settings.phone2 ?? "",
      logo: settings.logo ?? null,
    },
    register: {
      id: session.registerId,
      number: terminal?.registerNumber ?? null,
      name: terminal?.registerName || terminal?.name || session.registerId,
    },
    cashier: {
      id: session.userId,
      number: cashier?.cashierNumber ?? null,
      name: cashier?.name ?? "",
    },
    // Quién cerró la caja; «en nombre de» cuando no es su dueña. Las cajas
    // cerradas antes de la decisión 38 no lo guardaron: null.
    closedBy: details.closedBy?.id
      ? {
          id: details.closedBy.id,
          name: details.closedBy.name ?? "",
          onBehalfOf: details.closedBy.id !== session.userId,
        }
      : null,
    nonFiscalNotice: "DOCUMENTO NO FISCAL – NO ES COMPROBANTE FISCAL",
    openedAt: session.openedAt,
    closedAt: session.closedAt,
    denominations: counts.lines.map((l) => ({
      value: l.value,
      qty: l.qty,
      total: l.total,
    })),
    denominationsSubtotal: details.denominations ? counts.total : counted,
    lines: values.map(([key, label, value], n) => ({
      line: n + 1,
      key,
      label,
      value,
    })),
    salesByMethod,
    cashSalesDetail,
    receipts,
    receiptsNote:
      "RD$ " +
      formatAmount(receipts.cash) +
      " de recibos CxC del mismo día ya están incluidos en Ventas Efectivo",
    cod: {
      sold: salesByMethod.cod,
      collected: codCollected,
      // Estadística (dueña, 19-oct): cobrado según la etiqueta de la venta.
      // Ya está sumado en `collected`; esto sólo lo reparte.
      collectedByKind: {
        credit: sumOf(
          codRows.filter(
            (p: any) => p.status === "ok" && p.sale.receivableKind === "credit",
          ),
        ),
        cod: sumOf(
          codRows.filter(
            (p: any) => p.status === "ok" && p.sale.receivableKind === "cod",
          ),
        ),
      },
      rows: codRows.map((p: any) => ({
        kind: p.sale.receivableKind ?? null,
        paymentId: p.id,
        saleId: p.saleId,
        number: p.sale.number,
        customerName: p.sale.customer?.name ?? null,
        soldAt: p.sale.createdAt,
        method: p.method,
        amount: Number(p.amount),
        status: p.status,
        reference: p.reference,
        hasProof: !!p.proofUrl,
        proofContentType:
          /^data:([^;,]+);base64,/.exec(p.proofUrl ?? "")?.[1] ?? null,
        proofBytes: p.proofUrl
          ? Math.max(
              0,
              Math.floor(((p.proofUrl.split(",", 2)[1] ?? "").length * 3) / 4),
            )
          : 0,
        createdAt: p.createdAt,
      })),
    },
    returns: returns.map((r: any) => {
      const sold = returnedSales.find((x: any) => x.id === r.saleId);
      return {
        id: r.id,
        number: r.number,
        saleId: r.saleId,
        saleNumber: sold?.number ?? null,
        fromOtherSession: !!sold && sold.cashSessionId !== session.id,
        refundMethod: r.refundMethod,
        refundAmount: Number(r.refundAmount),
        total: Number(r.total),
        taxTotal: Number(r.taxTotal),
        // El costo sólo lo ve quien puede ver la rentabilidad.
        ...(showProfit ? { costTotal: Number(r.costTotal) } : {}),
        createdAt: r.createdAt,
      };
    }),
    voided: {
      count: voided.length,
      total: money(voided.reduce((a: any, s: any) => a.plus(s.total), d(0))),
      numbers: voided.map((s: any) => s.number),
    },
    foreign: {
      usd: foreign(countedUsd, usdRate, expectedUsd),
      eur: foreign(countedEur, eurRate),
    },
    summary: {
      formula:
        "12-Diferencias = (2-Efectivo introducido + 5-Vale de caja) − 10-Total venta efectivo − 18-Total fondo",
      text:
        differenceDop === null
          ? null
          : `${formatAmount(differenceDop)} = (${formatAmount(counted!)} + ${formatAmount(vouchers)}) − ${formatAmount(cashSalesDetail.total)} − ${formatAmount(opening)}`,
    },
    delivered: split,
    // Bloque A2 (24-oct): esperado, contado y diferencia en renglones propios.
    cashCheck:
      differenceDop === null
        ? null
        : {
            expected: money(d(cashSalesDetail.total).plus(opening)),
            counted: money(d(counted!).plus(vouchers)),
            difference: differenceDop,
          },
    // Efectivo que la dueña recibió en la mano mientras la caja estuvo
    // abierta (A1): informativo, no suma al esperado de la gaveta. Sólo los
    // cobros que registró la cajera de esta caja (bitácora credit_collection).
    ownerReceived: (
      await db.payment.findMany({
        where: {
          id: { in: await ownerCollectionIds(db, session) },
          entryType: "installment",
          method: "cash",
          cashSessionId: null,
          status: "ok",
          reference: { startsWith: "Recibido por la dueña" },
          sale: { branchId: session.branchId },
          createdAt: {
            gte: session.openedAt,
            ...(session.closedAt ? { lte: session.closedAt } : {}),
          },
        },
        select: {
          id: true,
          amount: true,
          sale: {
            select: { number: true, customer: { select: { name: true } } },
          },
        },
        orderBy: { createdAt: "asc" },
      })
    ).map((p: any) => ({
      paymentId: p.id,
      number: p.sale.number,
      customerName: p.sale.customer?.name ?? null,
      amount: Number(p.amount),
    })),
    notes: session.notes,
  };
}
async function ownerCollectionIds(db: any, session: any): Promise<string[]> {
  const logs = await db.auditLog.findMany({
    where: {
      action: "credit_collection",
      userId: session.userId,
      createdAt: {
        gte: session.openedAt,
        ...(session.closedAt ? { lte: session.closedAt } : {}),
      },
    },
    select: { after: true },
  });
  return logs.flatMap((l: any) =>
    ((l.after?.lines ?? []) as any[]).map((x) => String(x.paymentId)),
  );
}
const UUID_RE = /^[0-9a-f-]{36}$/i;
// Cajas cerradas que lista GET /cash-sessions (además de todas las abiertas).
const CLOSED_SESSIONS_LIMIT = 100;
@Controller("cash-sessions")
export class CashController {
  constructor(@Inject(Database) private db: Database) {}
  @Get()
  @Permit("cash:write")
  async sessions(@CurrentUser() actor: Actor) {
    const showExpected = seesOpenCashExpected(actor);
    const scope = {
      branchId: actor.branchId,
      ...(can(actor.permissions, "sale:manage") ? {} : { userId: actor.id }),
    };
    // Todas las cajas abiertas (aunque sean antiguas) y las cerradas más
    // recientes; el esperado se calcula para todas con consultas agrupadas.
    const open = await this.db.cashSession.findMany({
      where: { ...scope, closedAt: null },
      orderBy: { openedAt: "desc" },
    });
    const closed = await this.db.cashSession.findMany({
      where: { ...scope, closedAt: { not: null } },
      orderBy: { openedAt: "desc" },
      take: CLOSED_SESSIONS_LIMIT,
    });
    const sessions = [...open, ...closed].sort(
      (a, b) => b.openedAt.getTime() - a.openedAt.getTime(),
    );
    const registerName = await terminalNames(
      this.db,
      sessions.map((s) => s.registerId),
    );
    // Dueño de cada caja: gerencia ve de quién es cada una para cerrarla.
    const owners = new Map(
      (
        await this.db.user.findMany({
          where: { id: { in: [...new Set(sessions.map((s) => s.userId))] } },
          select: { id: true, name: true },
        })
      ).map((u) => [u.id, u.name]),
    );
    // La cajera nunca recibe el esperado (cierre ciego): ni se calcula.
    const expectedBySession = showExpected
      ? await cashExpectedMany(this.db, sessions)
      : new Map();
    return Promise.all(
      sessions.map(async (s) => {
        const {
          expectedCash,
          expectedCard,
          expectedTransfer,
          difference,
          differenceCash,
          differenceCard,
          differenceTransfer,
          ...visible
        } = s;
        return {
          ...visible,
          registerName: registerName(s.registerId),
          userName: owners.get(s.userId) ?? null,
          ...(showExpected
            ? {
                expectedCash,
                expectedCard,
                expectedTransfer,
                difference,
                differenceCash,
                differenceCard,
                differenceTransfer,
                expected: expectedBySession.get(s.id),
                differences: s.closedAt
                  ? {
                      cash: Number(s.differenceCash),
                      card: Number(s.differenceCard),
                      transfer: Number(s.differenceTransfer),
                    }
                  : null,
              }
            : {}),
        };
      }),
    );
  }
  @Get("shared-terminal")
  @Header("Cache-Control", "private, no-store")
  @Permit("sale:manage")
  async sharedTerminal(@CurrentUser() actor: Actor) {
    if (!can(actor.permissions, "sale:manage")) denied();
    if (!sharedEnabled()) return { enabled: false, sessions: [] };
    // Ruta JSON y valor constantes para usar el índice parcial incluso
    // al reutilizar el plan de la consulta preparada.
    const sessions = await this.db.$queryRaw<
      {
        id: string;
        userId: string;
        registerId: string;
        closeDetails: unknown;
        countedCard: Prisma.Decimal | null;
      }[]
    >`
      SELECT id, "userId", "registerId", "closeDetails", "countedCard"
      FROM "CashSession"
      WHERE "branchId" = ${actor.branchId}
        AND ("closedAt" IS NULL OR ("closeDetails" #> '{sharedTerminal,pending}') = 'true'::jsonb)
    `;
    const label = await sessionLabels(this.db, actor.branchId, sessions);
    return {
      enabled: true,
      sessions: sessions.map((s) => {
        const mark = sharedMark(s);
        return {
          id: s.id,
          label: label(s),
          ...(mark
            ? {
                sharedTerminal: {
                  withSessionIds: mark.withSessionIds,
                  group: mark.group,
                  declaredCard: String(s.countedCard),
                },
              }
            : {}),
        };
      }),
    };
  }
  @Post("open")
  @RequireTerminal()
  @Permit("cash:write")
  async open(@Body() body: unknown, @CurrentUser() actor: Actor) {
    const {
      openingNote,
      managerPin: _managerPin,
      ...data
    } = parse(
      z.object({
        openingAmount: amount,
        registerId: z.string().min(1).max(80).default("terminal-1"),
        // Solo si el fondo es menor que lo dejado en el último cierre (D-03).
        openingNote: reason.optional(),
        managerPin: z
          .string()
          .regex(/^\d{4,6}$/)
          .optional(),
      }),
      body,
    );
    if (actor.terminalId) data.registerId = actor.terminalId;
    // D-03: el fondo que se declara al abrir no puede ser menor que lo que el
    // último cierre de este equipo dejó en la gaveta sin que quede explicado.
    // Menor exige solo una nota (sin PIN, orden de la dueña 15-oct); la
    // diferencia queda en la bitácora y en una alerta alta (A3). Igual o
    // mayor abre como siempre.
    let shortfall: {
      suggested: number;
      fromSessionId: string;
      approvedBy: string | null;
    } | null = null;
    const alreadyOpen = await this.db.cashSession.findFirst({
      where: { branchId: actor.branchId, closedAt: null, userId: actor.id },
      select: { id: true },
    });
    const suggestion = alreadyOpen ? null : await this.openingSuggestion(actor);
    if (
      suggestion?.amount != null &&
      d(data.openingAmount).lt(suggestion.amount)
    ) {
      if (!openingNote)
        bad(
          `El fondo es menor que lo dejado en el último cierre (RD$ ${formatAmount(suggestion.amount)}). Agrega una nota que explique la diferencia.`,
        );
      shortfall = {
        suggested: suggestion.amount,
        fromSessionId: suggestion.fromSessionId!,
        approvedBy: null,
      };
    }
    try {
      return await this.db.$transaction(async (tx) => {
        // Una apertura es poco frecuente. Serializar las aperturas de la sucursal
        // evita que el índice único parcial (una caja abierta por usuario)
        // termine mostrando un error Prisma al cajero en un doble clic.
        await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtext(${actor.branchId + ":cash-open"}))::text AS locked`;
        // Repetir "Abrir caja" (doble clic, respuesta perdida o una pantalla
        // desactualizada) no debe crear otra caja ni dejar al usuario bloqueado.
        // Si la persona ya tiene una abierta, devolvemos esa misma sesión; la
        // interfaz indicará si pertenece a otro equipo y permitirá trasladarla.
        const own = await tx.cashSession.findFirst({
          where: {
            branchId: actor.branchId,
            closedAt: null,
            userId: actor.id,
          },
        });
        if (own) return own;
        // Decisión 38: otra persona puede tener su caja abierta en este mismo
        // equipo; la caja es de quien la abre, no del equipo.
        const row = await tx.cashSession.create({
          data: { ...data, userId: actor.id, branchId: actor.branchId },
        });
        await audit(tx, actor, "open", "cash", row.id, undefined, row);
        if (shortfall)
          await audit(
            tx,
            actor,
            "opening_difference",
            "cash",
            row.id,
            {
              suggested: shortfall.suggested,
              fromSessionId: shortfall.fromSessionId,
            },
            {
              declared: Number(row.openingAmount),
              difference: money(
                d(row.openingAmount).minus(shortfall.suggested),
              ),
              note: openingNote,
              approvedBy: shortfall.approvedBy,
            },
          );
        if (shortfall)
          await openingShortfallAlert(tx, actor, row, shortfall, openingNote);
        return row;
      });
    } catch (error: any) {
      // Durante un despliegue gradual puede responder otra instancia que aún
      // no usa el advisory lock. Recuperar el conflicto de los índices únicos
      // parciales y devolver la sesión del usuario o un mensaje accionable.
      if (error?.code !== "P2002") throw error;
      const own = await this.db.cashSession.findFirst({
        where: {
          branchId: actor.branchId,
          closedAt: null,
          userId: actor.id,
        },
      });
      if (own) return own;
      throw error;
    }
  }
  @Post(":id/movements")
  @RequireTerminal()
  @Permit("cash:write")
  async movement(
    @Param("id") id: string,
    @Body() body: unknown,
    @CurrentUser() actor: Actor,
  ) {
    const { managerPin, operationId, ...data } = parse(
      z.object({
        // D-M4 (auditoría 06): clave que la web genera una vez por formulario.
        // Obligatoria (DIN-02): sin ella un reenvío registra otra salida.
        operationId: uuid,
        type: z.enum(["in", "out"]),
        // 2 decimales y un tope (D-04/D-08): 0.004 o 1e15 son un 400, no un
        // movimiento de 0.00 ni un error 500 de la base.
        amount: moneyAmount(10000000),
        reason,
        managerPin: z
          .string()
          .regex(/^\d{4,6}$/)
          .optional(),
      }),
      body,
    );
    // Salidas (retiros y vales) de quien no gestiona ventas (D-04): si las
    // salidas del día superan cashMovementApprovalLimit (RD$ 1,000 por
    // defecto) hace falta el PIN de un gerente. Se suman todas las salidas de
    // la caja para que partir un retiro en varios vales no evite el control.
    const needsApproval =
      data.type === "out" && !can(actor.permissions, "sale:manage");
    let approvedBy: string | null = null;
    if (needsApproval && managerPin) {
      approvedBy = await managerPinApproval(this.db, actor, managerPin);
    }
    return moneyDb(this.db).$transaction(async (tx) => {
      const session = await cashLock(tx, actor, parse(uuid, id));
      // El bloqueo de la sesión serializa movimientos y ventas concurrentes.
      // D-M4: un reintento con la misma clave devuelve el mismo movimiento
      // (antes que el tope y el saldo, que ya lo incluyen).
      if (operationId) {
        const existing = await tx.cashMovement.findUnique({
          where: { operationId },
        });
        if (existing) {
          if (
            existing.sessionId !== id ||
            existing.userId !== actor.id ||
            existing.type !== data.type ||
            !d(existing.amount).eq(data.amount) ||
            existing.reason !== data.reason
          )
            bad("La clave de la operación ya corresponde a otro movimiento.");
          return existing;
        }
      }
      if (needsApproval && !approvedBy) {
        const settings = await tx.settings.findUnique({
          where: { id: actor.branchId },
        });
        const limit = Number(
          (settings?.data as any)?.cashMovementApprovalLimit ?? 1000,
        );
        // M-4 (auditoría 01): el tope es por usuaria y día de negocio, no
        // por turno; cerrar y reabrir ya no lo reinicia. Se suman las salidas
        // de este turno (aunque empezara ayer) y las de la usuaria hoy.
        const dayStart = new Date(businessDate() + "T00:00:00-04:00");
        const outs = await tx.cashMovement.aggregate({
          where: {
            type: "out",
            OR: [
              { sessionId: session.id },
              { userId: actor.id, createdAt: { gte: dayStart } },
            ],
          },
          _sum: { amount: true },
        });
        if (
          d(outs._sum.amount ?? 0)
            .plus(data.amount)
            .gt(limit)
        )
          bad(
            `Las salidas de efectivo de este turno superan ${formatMoney(limit)}: se requiere el PIN de un gerente.`,
          );
      }
      // Un retiro nunca puede dejar el efectivo calculado por debajo de cero;
      // el mensaje deliberadamente no expone el saldo ni el monto esperado
      // (arqueo ciego): ninguna cifra, tampoco lo que falta.
      if (data.type === "out") {
        const expected = await cashExpected(tx, session);
        if (d(data.amount).gt(expected.cash))
          bad("No hay suficiente efectivo en caja.");
      }
      const row = await tx.cashMovement.create({
        data: {
          ...data,
          sessionId: id,
          userId: actor.id,
          ...(operationId ? { operationId } : {}),
        },
      });
      await audit(tx, actor, "movement", "cash", id, undefined, {
        ...row,
        ...(approvedBy ? { approvedBy } : {}),
      });
      return row;
    });
  }
  // Traslada la caja abierta del usuario al equipo desde el que se solicita
  // (por ejemplo, si el equipo original se dañó). Un vendedor necesita el PIN
  // de un gerente; el traslado queda en la bitácora con ambos equipos.
  @Post(":id/transfer")
  @RequireTerminal()
  @Permit("cash:write")
  async transfer(
    @Param("id") id: string,
    @Body() body: unknown,
    @CurrentUser() actor: Actor,
  ) {
    const data = parse(
      z.object({
        managerPin: z
          .string()
          .regex(/^\d{4,6}$/)
          .optional(),
      }),
      body,
    );
    const target = actor.terminalId;
    if (!target) bad("Este equipo aún no está registrado. Recarga la página.");
    let approvedBy: string | null = null;
    if (!can(actor.permissions, "sale:manage")) {
      if (!data.managerPin)
        bad("Trasladar la caja requiere el PIN de un gerente.");
      approvedBy = await managerPinApproval(this.db, actor, data.managerPin);
    }
    return this.db.$transaction(async (tx) => {
      const sessionId = parse(uuid, id);
      await tx.$queryRaw`SELECT id FROM "CashSession" WHERE id = ${sessionId}::uuid FOR UPDATE`;
      const session = await tx.cashSession.findFirstOrThrow({
        where: { id: sessionId, branchId: actor.branchId, closedAt: null },
      });
      if (session.userId !== actor.id) denied();
      if (session.registerId === target) return session;
      const from = await terminalName(tx, session.registerId);
      const to = await terminalName(tx, target!);
      const row = await tx.cashSession.update({
        where: { id: sessionId },
        data: { registerId: target },
      });
      await audit(
        tx,
        actor,
        "cash_transferred",
        "cash",
        sessionId,
        { registerId: session.registerId, terminal: from },
        { registerId: target, terminal: to, approvedBy },
      );
      return { ...row, registerName: to };
    });
  }
  @Post(":id/close")
  @RequireTerminal()
  @Permit("cash:write")
  async close(
    @Param("id") id: string,
    @Body() body: unknown,
    @CurrentUser() actor: Actor,
  ) {
    const input = parse(cashCloseSchema, body);
    const peers = parse(sharedInput, body).sharedTerminal?.withSessionIds;
    if (peers) {
      if (!sharedEnabled())
        bad("El cierre con terminal compartido no está habilitado.");
      if (!can(actor.permissions, "sale:manage")) denied();
      if (!input.batchNumber || isNoBatch(input.batchNumber))
        bad("Escribe un número de lote real para compartir el terminal.");
      if (
        new Set(peers).size !== peers.length ||
        peers.includes(parse(uuid, id))
      )
        bad("Selecciona otras cajas distintas para compartir el terminal.");
      if (!can(actor.permissions, "*") && !input.managerPin)
        bad("Compartir el terminal requiere el PIN de otro gerente.");
    }

    // Conteo por denominaciones: el subtotal es el efectivo contado.
    const counted = input.denominations
      ? countDenominations(input.denominations).total
      : input.countedCash!;
    if (
      input.denominations &&
      input.countedCash !== undefined &&
      !d(input.countedCash).eq(counted)
    )
      bad("El efectivo contado no coincide con el conteo por denominaciones.");
    let split: ReturnType<typeof deliveredSplit>;
    try {
      split = deliveredSplit(counted, input.delivered);
    } catch (e: any) {
      bad(e.message);
    }
    // A-1 (auditoría 01): un «Vale de caja» compensa efectivo que no está en
    // la gaveta. Sin control, una cajera se llevaba el turno entero y cerraba
    // en 0. Todo vale exige una nota; el de quien no gestiona ventas, además,
    // el PIN de un gerente (como las salidas sobre el tope, D-04). Queda en la
    // bitácora y como alerta alta que sólo una persona resuelve.
    const hasVoucher = d(input.vouchers).gt(0);
    if (hasVoucher && !input.notes.trim())
      bad(
        "Explica en las notas del cierre qué comprobantes forman el vale de caja.",
      );
    const manager = can(actor.permissions, "sale:manage");
    const admin = can(actor.permissions, "*");
    const pinRequired = (userId?: string) =>
      !manager || (userId === actor.id && !admin);
    const owner =
      (hasVoucher || input.managerPin) && !admin
        ? await this.db.cashSession.findFirst({
            where: { id: parse(uuid, id), branchId: actor.branchId },
            select: { userId: true, closedAt: true },
          })
        : null;
    const voucherNeedsPin = hasVoucher && pinRequired(owner?.userId);
    if (voucherNeedsPin && !input.managerPin)
      bad(
        "Cerrar con un vale de caja requiere el PIN de otro gerente. Si fue una salida de efectivo, regístrala en «Salida» antes de cerrar.",
      );

    const noBatchUsed = isNoBatch(input.batchNumber);
    const cardWhere = {
      cashSessionId: parse(uuid, id),
      method: "card",
      sale: { status: "completed" },
      status: { not: "rejected" },
      // Mismo filtro que cashExpected: un abono pendiente de verificar no cuenta.
      OR: [{ entryType: { not: "installment" } }, { status: "ok" }],
    };
    // bcrypt y los límites de intentos se ejecutan una sola vez, sin tener
    // bloqueada la sucursal. La lectura preliminar nunca autoriza un cierre.
    let proof: Awaited<ReturnType<typeof verifyManagerPin>> | undefined;
    let pinError: unknown;
    if (
      input.managerPin &&
      owner &&
      !owner.closedAt &&
      (manager || owner.userId === actor.id) &&
      (peers || pinRequired(owner.userId))
    ) {
      // No consumir intentos en lotes olvidados ni en un SIN LOTE inválido.
      const checkPin =
        voucherNeedsPin ||
        (input.batchNumber && !noBatchUsed) ||
        (noBatchUsed
          ? input.differenceReason.replace(/\s/g, "").length >= 10 &&
            !!(await this.db.payment.findFirst({
              where: cardWhere,
              select: { id: true },
            }))
          : !(await this.db.payment.findFirst({
              where: cardWhere,
              select: { id: true },
            })));
      if (checkPin) {
        try {
          proof = await verifyManagerPin(this.db, actor, input.managerPin, [
            owner.userId,
          ]);
        } catch (error) {
          if (voucherNeedsPin) throw error;
          // Conservar el orden de errores y el contador ciego de descuadres.
          pinError = error;
        }
      }
    }
    const approvedId = () => {
      if (pinError) throw pinError;
      if (!proof) conflict("Cambió la caja. Repite la aprobación del cierre.");
      return proof.id;
    };
    // Revisión 25-oct #5: los intentos de cierre que no cuadran se cuentan en
    // el servidor por caja (la respuesta 400 no guarda nada, así que sin
    // contador se podía adivinar el esperado reintentando).
    const attemptKey = "cash-close:" + parse(uuid, id);
    // Un conteo que no cuadra y no termina en cierre (sin PIN, PIN falso o
    // propio, sin justificación…) cuenta como intento fallido.
    let mismatched = false;
    // Hallazgo 19: este cierre declaró 0 con tarjeta esperada (alerta aparte).
    let cardZeroClose = false;
    let shortfallClose = null as {
      session: { id: string; userId: string; branchId: string };
      closed: { differenceCash: unknown; differenceCard: unknown };
      settings: unknown;
    } | null;
    const closing = moneyDb(this.db).$transaction(async (tx) => {
      await lockBatches(tx, actor.branchId);
      const session = await cashLock(
        tx,
        actor,
        parse(uuid, id),
        true,
        undefined,
        { closing: true },
      );
      if (owner && owner.userId !== session.userId)
        conflict("Cambió la caja. Repite la aprobación del cierre.");
      if (proof) {
        // @claude revisa: si cambió el PIN, la sucursal, el estado o los
        // permisos durante la espera, la aprobación previa deja de valer.
        // FOR SHARE mantiene vigentes usuario y rol hasta confirmar o revertir.
        const rows = await tx.$queryRaw<
          { id: string; pinHash: string; permissions: string[] }[]
        >`
          SELECT u.id, u."pinHash", r.permissions
          FROM "User" u JOIN "Role" r ON r.id = u."roleId"
          WHERE u.id IN (${proof.id}::uuid, ${actor.id}::uuid, ${session.userId}::uuid)
            AND u.active AND u."branchId" = ${actor.branchId}
          ORDER BY u.id FOR SHARE OF u, r`;
        const approver = rows.find((row) => row.id === proof.id);
        const requester = rows.find((row) => row.id === actor.id);
        if (
          !approver ||
          !requester ||
          approver.id === actor.id ||
          approver.id === session.userId ||
          !proof.stillMatches(rows) ||
          !can(approver.permissions, "sale:manage") ||
          !can(requester.permissions, "cash:write") ||
          (manager && !can(requester.permissions, "sale:manage"))
        )
          conflict(
            "La aprobación ya no es válida. Solicita otra autorización.",
          );
      }
      const voucherApprovedBy = voucherNeedsPin ? approvedId() : null;
      // Con la caja bloqueada: dos intentos a la vez no leen el mismo conteo.
      const failedBefore =
        (await tx.authAttempt.findUnique({ where: { key: attemptKey } }))
          ?.failedAttempts ?? 0;
      const expected = await cashExpected(tx, session);
      const settings = (
        await tx.settings.findUnique({ where: { id: actor.branchId } })
      )?.data as any;
      // CPC-2 (dueña, 24-oct) y hallazgo 19 (dueña, 23-nov): todo cierre de una
      // caja que tuvo pagos con tarjeta (venta sola o mixta, cuente o no al
      // esperado neto: devuelta, anulada en el verifón…) exige el número de lote,
      // para cualquier rol y también al cerrar la caja de otra persona. El
      // mensaje es el mismo siempre y no depende del esperado. Un lote vacío
      // (olvido) se rechaza sin contar como intento fallido.
      // Dueña (25-oct): nadie aprueba su propio descuadre. Un gerente que cierra
      // SU caja necesita el PIN de otra persona; la dueña («*») no.
      const needsPin = pinRequired(session.userId);
      let noBatchApprover: string | null = null;
      if (!input.batchNumber || noBatchUsed) {
        const cardPayments = await tx.payment.count({ where: cardWhere });
        if (!input.batchNumber && cardPayments > 0)
          bad(
            "Hubo ventas con tarjeta: escribe el número de lote del verifón (cierra el lote en el verifón y copia el número del voucher). Si el verifón anuló el cobro y no hay lote, escribe SIN LOTE: pide una justificación y el PIN de un gerente (la dueña, solo la justificación).",
          );
        if (noBatchUsed) {
          // «SIN LOTE» vale solo con pagos con tarjeta y SIEMPRE con
          // justificación y PIN (la dueña, solo justificación), cuadre o no el
          // total. Se evalúa antes de comparar totales y de la lógica de PIN del
          // descuadre: el mismo mensaje y el mismo conteo de intentos sin
          // importar el total declarado.
          const reasonOk =
            input.differenceReason.replace(/\s/g, "").length >= 10;
          if (needsPin && input.managerPin && cardPayments > 0 && reasonOk)
            noBatchApprover = approvedId();
          if (
            cardPayments === 0 ||
            !reasonOk ||
            (needsPin && !noBatchApprover)
          ) {
            mismatched = needsPin;
            bad(NO_BATCH_MESSAGE);
          }
        }
      }
      // Un total de la terminal en 0 con tarjeta esperada no se bloquea (el
      // cobro pudo anularse en el verifón y devolverse en efectivo o con nota de
      // crédito: sin salida la cajera quedaría atrapada): sigue el camino de
      // descuadre de siempre (justificación de 10 letras y PIN de gerente; la
      // dueña, sólo justificación), sin mensajes que dependan del esperado, y
      // queda marcado en el cierre (closeDetails.cardZeroClose) y con alerta.
      const cardZero = d(expected.card).gt(0) && !d(input.countedCard).gt(0);
      cardZeroClose = cardZero;
      const data = {
        countedCash: counted,
        countedCard: input.countedCard,
        // Las transferencias las suma el sistema, no la cajera (dueña, 14-oct).
        countedTransfer: expected.transfer,
        notes: input.notes,
        closeDetails: {
          denominations: input.denominations ?? null,
          denominationsTotal: input.denominations ? counted : null,
          vouchers: input.vouchers,
          batchNumber: input.batchNumber || null,
          countedUsd: input.countedUsd,
          countedEur: input.countedEur,
          delivered: split!.delivered,
          left: split!.left,
          usdRate: settings?.usdRate ?? null,
          eurRate: settings?.eurRate ?? null,
          // Decisión 38: quién cerró la caja (puede no ser su dueño).
          closedBy: { id: actor.id, name: actor.name },
          // A2: la transferencia contada la puso el sistema, no la cajera.
          transferBySystem: true,
        },
      };
      await checkBatch(
        tx,
        actor.branchId,
        session.id,
        input.batchNumber,
        peers,
      );
      const sharedApprover = peers
        ? can(actor.permissions, "*")
          ? actor.id
          : approvedId()
        : null;
      const shared =
        peers && sharedApprover
          ? await sharedClose(
              tx,
              session,
              peers,
              input.batchNumber,
              input.countedCard,
              actor,
              sharedApprover,
              expected.card,
            )
          : null;
      if (shared) (data.closeDetails as any).sharedTerminal = shared.mark;
      const differences = closeDifferences(data, expected, shared?.card);
      const differenceLimit = Number(settings?.cashDifferenceLimit ?? 100);
      // Tarjeta = lo que imprimió el verifón. Si la cajera declara un total
      // distinto del sistema, no cierra sola: necesita el PIN de un gerente
      // (dueña, 14-oct). Así nadie «cuadra» ventas antes del cierre.
      // Igual con el efectivo (dueña, 17-oct): si no cuadra, la cajera no
      // cierra hasta que un gerente autorice con su PIN. El mensaje no dice
      // cuánto falta ni sobra (el cierre sigue siendo ciego).
      const cardOff = Number(differences.card) !== 0;
      const cashOff = Number(differences.cash) !== 0;
      // Pago en dólares (25-oct): los US$ contados contra los cobrados en
      // dólares en la caja, con las mismas reglas que los pesos.
      const usdOff = Number(differences.usd) !== 0;
      (data.closeDetails as any).expectedUsd = expected.usd;
      (data.closeDetails as any).differenceUsd = differences.usd;
      // La primera declaración en cero conserva la justificación de seguridad
      // aun cuando la diferencia del lote todavía esté pendiente.
      const anyOff = cardOff || cashOff || usdOff || cardZero;
      // #5: desde el 2.º intento que no cuadró, todo cierre (cuadre o no) pide
      // justificación y el PIN de otra persona, con la misma respuesta, para
      // que el mensaje no diga si este conteo es el bueno.
      const guessed = needsPin && failedBefore >= CLOSE_ATTEMPTS;
      mismatched = needsPin && anyOff;
      // Un PIN enviado siempre se valida, cuadre o no: si no, «PIN incorrecto»
      // sólo saldría con el conteo malo y delataría el bueno.
      const approver =
        sharedApprover ??
        noBatchApprover ??
        (needsPin && input.managerPin ? approvedId() : null);
      if ((anyOff || guessed) && needsPin) {
        if (!approver)
          bad(
            guessed
              ? CLOSE_ATTEMPTS_MESSAGE
              : cardOff
                ? "El total de tarjeta no coincide con el sistema. Revisa el voucher del verifón; para cerrar con esta diferencia se necesita el PIN de un gerente."
                : cashOff
                  ? "La caja no cuadra con el sistema. Vuelve a contar; para cerrar con esta diferencia se necesita el PIN de un gerente."
                  : "Los dólares contados no coinciden con el sistema. Vuelve a contar; para cerrar con esta diferencia se necesita el PIN de un gerente.",
          );
        if (cardOff || cardZero)
          (data.closeDetails as any).cardApprovedBy = approver;
        if (cashOff) (data.closeDetails as any).cashApprovedBy = approver;
        if (usdOff) (data.closeDetails as any).usdApprovedBy = approver;
        if (guessed) {
          (data.closeDetails as any).failedCloseAttempts = failedBefore;
          (data.closeDetails as any).attemptsApprovedBy = approver;
        }
      } else if (anyOff) {
        // Un gerente que cierra con descuadre queda como quien lo aprobó.
        if (cardOff || cardZero)
          (data.closeDetails as any).cardApprovedBy =
            sharedApprover ?? actor.id;
        if (cashOff) (data.closeDetails as any).cashApprovedBy = actor.id;
        if (usdOff) (data.closeDetails as any).usdApprovedBy = actor.id;
      }
      // Dueña (21-oct): falte o sobre, nadie cierra un descuadre sin decir
      // qué pasó, tampoco un gerente. El mensaje sigue sin decir el monto.
      if (
        (anyOff || guessed) &&
        input.differenceReason.replace(/\s/g, "").length < 10
      )
        bad(
          guessed
            ? "Escribe la justificación del descuadre: qué pasó en los intentos de cierre y quién lo sabe."
            : "La caja no cuadra. Escribe la justificación del descuadre: qué pasó y quién lo sabe.",
        );
      if (anyOff || guessed)
        (data.closeDetails as any).differenceReason = input.differenceReason;
      // «SIN LOTE»: el motivo queda siempre en el cierre (cuadre o no) y es lo
      // que reconstruye la alerta «Falta lote».
      if (noBatchUsed)
        (data.closeDetails as any).noBatch = {
          reason: input.differenceReason.trim().slice(0, 500),
          by: { id: actor.id, name: actor.name },
          approvedBy: needsPin ? noBatchApprover : actor.id,
        };
      // Garantizado en la propia transacción del cierre: aunque la alerta falle
      // después, el cierre queda marcado y se puede reconstruir quién lo
      // justificó y quién lo aprobó.
      if (cardZero)
        (data.closeDetails as any).cardZeroClose = {
          justifiedBy: { id: actor.id, name: actor.name },
          approvedBy: (data.closeDetails as any).cardApprovedBy ?? null,
          reason: input.differenceReason.trim().slice(0, 500),
        };
      if (
        cashCloseRequiresNote(
          actor,
          differences,
          differenceLimit,
          settings?.usdRate,
        ) &&
        !input.notes.trim()
      )
        bad(
          "Para cerrar con estos conteos, agrega una nota que explique la situación.",
        );
      const row = await tx.cashSession.update({
        where: { id },
        data: {
          ...data,
          expectedCash: expected.cash,
          expectedCard: expected.card,
          expectedTransfer: expected.transfer,
          difference: money(
            d(differences.cash)
              .plus(differences.card)
              .plus(differences.transfer),
          ),
          differenceCash: differences.cash,
          differenceCard: differences.card,
          differenceTransfer: differences.transfer,
          closedAt: new Date(),
        },
      });
      await audit(tx, actor, "close", "cash", id, session, row);
      // «SIN LOTE»: la alerta «Falta lote» va en la misma transacción del cierre
      // (upsert idempotente, como el vale de caja y la diferencia de caja).
      if (noBatchUsed)
        await noBatchAlert(
          tx,
          {
            id: session.id,
            userId: session.userId,
            branchId: session.branchId,
          },
          (data.closeDetails as any).noBatch,
        );
      // Cierre de emergencia: la administración cierra la caja de otra
      // persona. Queda «cerrada por X en nombre de Y» con el equipo.
      if (session.userId !== actor.id) {
        const owner = await tx.user.findUnique({
          where: { id: session.userId },
          select: { name: true },
        });
        await audit(tx, actor, "close_on_behalf", "cash", id, undefined, {
          ownerId: session.userId,
          ownerName: owner?.name ?? null,
          closedById: actor.id,
          closedByName: actor.name,
          registerId: session.registerId,
          terminal: await terminalName(tx, session.registerId),
          notes: input.notes,
        });
      }
      // D-10: Prisma.Decimal(0) es un objeto (verdadero); se compara el número.
      if (
        Number(row.differenceCash) ||
        Number(row.differenceCard) ||
        Number(row.differenceTransfer) ||
        usdOff
      )
        await audit(tx, actor, "close_difference", "cash", id, session, row);
      // Hallazgo 24: el aviso se crea DESPUÉS de confirmar el cierre.
      shortfallClose = {
        session: {
          id: session.id,
          userId: session.userId,
          branchId: session.branchId,
        },
        closed: {
          differenceCash: row.differenceCash,
          differenceCard: row.differenceCard,
        },
        settings,
      };
      if (d(input.vouchers).gt(0)) {
        const approver = voucherApprovedBy
          ? await tx.user.findUnique({
              where: { id: voucherApprovedBy },
              select: { name: true },
            })
          : null;
        await audit(tx, actor, "close_vouchers", "cash", id, undefined, {
          vouchers: input.vouchers,
          notes: input.notes,
          approvedBy: voucherApprovedBy,
        });
        const message =
          `Caja cerrada con vale de caja por RD$ ${formatAmount(input.vouchers)} · ` +
          `${actor.name}` +
          (approver ? ` · aprobó ${approver.name}` : "") +
          ` · ${input.notes.trim().slice(0, 200)}`;
        await tx.alert.upsert({
          where: { key: "voucher:" + id },
          create: {
            key: "voucher:" + id,
            type: "cash_voucher",
            severity: "high",
            entityId: id,
            branchId: actor.branchId,
            message,
          },
          update: { status: "new", message },
        });
      }
      const usdNote = usdOff ? `, dólares US$ ${differences.usd}` : "";
      if (
        Math.max(
          Math.abs(Number(row.differenceCash)),
          Math.abs(Number(row.differenceCard)),
          Math.abs(Number(row.differenceTransfer)),
          Math.abs(Number(differences.usd)) * (Number(settings?.usdRate) || 0),
        ) > differenceLimit
      )
        await tx.alert.upsert({
          where: { key: "cash:" + id },
          create: {
            key: "cash:" + id,
            type: "cash_difference",
            severity: "high",
            entityId: id,
            branchId: actor.branchId,
            message: cashDifferenceMessage(row) + usdNote,
          },
          update: {
            status: "new",
            message: cashDifferenceMessage(row) + usdNote,
          },
        });
      const showExpected = seesOpenCashExpected(actor);
      return showExpected
        ? { ...row, differences }
        : { id: row.id, closedAt: row.closedAt };
      // D-M2 (auditoría 06): el cierre recalcula todo el turno; mismo plazo
      // que la venta en vez de los 5 s por defecto.
    }, MONEY_TRANSACTION);
    const closed = await closing.catch(async (error) => {
      if (mismatched)
        await this.db.authAttempt.upsert({
          where: { key: attemptKey },
          create: { key: attemptKey, failedAttempts: 1 },
          update: { failedAttempts: { increment: 1 } },
        });
      throw error;
    });
    if (shortfallClose) {
      const info = shortfallClose;
      await safeAfterCommit("faltantes acumulados", () =>
        shortfallWeekAlert(this.db, info.session, info.closed, info.settings),
      );
    }
    if (cardZeroClose)
      await safeAfterCommit("cierre con tarjeta en cero", () =>
        cardZeroCloseAlert(this.db, actor, id, input.differenceReason),
      );
    notify(this.db, "cash_close", closed.id);
    return closed;
  }
  // Fondo sugerido para abrir (decisión 40): lo dejado en el último cierre de
  // la propia persona, en cualquier equipo; si nunca cerró una caja, en el
  // último cierre de este equipo (D-03); si tampoco hay, 0.
  @Get("opening-suggestion")
  @Permit("cash:write")
  async openingSuggestion(@CurrentUser() actor: Actor) {
    const lastWhere = { branchId: actor.branchId, closedAt: { not: null } };
    const own = await this.db.cashSession.findFirst({
      where: { ...lastWhere, userId: actor.id },
      orderBy: { closedAt: "desc" },
    });
    const last =
      own ??
      (actor.terminalId
        ? await this.db.cashSession.findFirst({
            where: { ...lastWhere, registerId: actor.terminalId },
            orderBy: { closedAt: "desc" },
          })
        : null);
    // A-2 (auditoría 01): si el cierre no informó «Entregado», nada salió de
    // la gaveta: lo contado es lo dejado (es lo que la pantalla de cierre
    // anuncia como fondo sugerido). Sirve también para cierres ya guardados.
    const left =
      (last?.closeDetails as any)?.left ?? last?.countedCash ?? undefined;
    return left === undefined || left === null
      ? { amount: 0, fromSessionId: null }
      : { amount: Number(left), fromSessionId: last!.id };
  }
  // La cajera ve su propia caja; quien tiene sale:manage, cualquiera.
  private async ownSession(actor: Actor, id: string) {
    const session = await this.db.cashSession.findFirstOrThrow({
      where: { id: parse(uuid, id), branchId: actor.branchId },
    });
    if (session.userId !== actor.id && !can(actor.permissions, "sale:manage"))
      denied();
    return session;
  }
  // Dueña (21-oct): cómo se resolvió un descuadre. Queda en el cierre, en la
  // bitácora y cierra la alerta; el reporte «Descuadres» lo muestra.
  @Post(":id/descuadre")
  @Permit("*")
  async resolveDifference(
    @Param("id") id: string,
    @Body() body: unknown,
    @CurrentUser() actor: Actor,
  ) {
    const { resolution } = parse(
      z.object({ resolution: z.string().trim().min(5).max(500) }),
      body,
    );
    return this.db.$transaction(async (tx) => {
      // Conservar la marca que acaba de actualizar el último cierre o la sincronización.
      const sessionId = parse(uuid, id);
      await tx.$queryRaw`SELECT id FROM "CashSession"
        WHERE id = ${sessionId}::uuid AND "branchId" = ${actor.branchId} FOR UPDATE`;
      const session = await tx.cashSession.findFirstOrThrow({
        where: { id: sessionId, branchId: actor.branchId },
      });
      if (!session.closedAt) bad("La caja sigue abierta.");
      const details = (session.closeDetails ?? {}) as Record<string, unknown>;
      const differenceResolution = {
        note: resolution,
        byId: actor.id,
        byName: actor.name,
        at: new Date().toISOString(),
      };
      const row = await tx.cashSession.update({
        where: { id: session.id },
        data: { closeDetails: { ...details, differenceResolution } as any },
      });
      await tx.alert.updateMany({
        where: { key: "cash:" + session.id, branchId: actor.branchId },
        data: { status: "resolved" },
      });
      await audit(
        tx,
        actor,
        "difference_resolved",
        "cash",
        session.id,
        undefined,
        differenceResolution,
      );
      return row;
    });
  }
  // 30-nov: corrige SOLO el número de lote del verifón de una caja ya cerrada.
  // Gerencia (sale:manage) o la dueña. Un gerente necesita el PIN de OTRA
  // persona con permiso (ni el suyo ni el de la dueña de la caja); la dueña
  // («*»), solo el motivo, igual que en el cierre. No toca montos, esperados,
  // diferencias, alertas ni pagos: reescribe closeDetails.batchNumber y añade
  // la línea a closeDetails.batchCorrections (el valor anterior no se pierde).
  @Post(":id/correct-batch")
  @Permit("sale:manage")
  async correctBatch(
    @Param("id") id: string,
    @Body() body: unknown,
    @CurrentUser() actor: Actor,
  ) {
    const input = parse(cashBatchCorrectionSchema, body);
    const sessionId = parse(uuid, id);
    const found = await this.db.cashSession.findFirstOrThrow({
      where: { id: sessionId, branchId: actor.branchId },
      select: { id: true, userId: true, closedAt: true, closeDetails: true },
    });
    if (!found.closedAt)
      bad("La caja sigue abierta: el lote se escribe al cerrarla.");
    if ((found.closeDetails as any)?.noBatch)
      bad(
        "Este cierre se hizo con «SIN LOTE» justificado: no se corrige por aquí.",
      );
    if (!input.batchNumber || isNoBatch(input.batchNumber))
      bad("Escribe un número de lote real del verifón (no «SIN LOTE» ni 0).");
    const ownerOfAction = can(actor.permissions, "*");
    let approvedBy: string | null = null;
    if (!ownerOfAction) {
      if (!input.managerPin)
        bad(
          "Corregir el lote requiere el PIN de otro gerente (la dueña, solo el motivo).",
        );
      approvedBy = await managerPinApproval(this.db, actor, input.managerPin, [
        found.userId,
      ]);
    }
    return this.db.$transaction(async (tx) => {
      // La caja y las correcciones de la sucursal se serializan: dos
      // correcciones a la vez no pueden dejar el mismo lote en dos cajas.
      await lockBatches(tx, actor.branchId);
      await tx.$queryRaw`SELECT id FROM "CashSession" WHERE id = ${sessionId}::uuid FOR UPDATE`;
      const session = await tx.cashSession.findFirstOrThrow({
        where: { id: sessionId, branchId: actor.branchId },
      });
      if (!session.closedAt)
        bad("La caja sigue abierta: el lote se escribe al cerrarla.");
      const details = (session.closeDetails ?? {}) as Record<string, any>;
      if (details.noBatch)
        bad(
          "Este cierre se hizo con «SIN LOTE» justificado: no se corrige por aquí.",
        );
      if (details.sharedTerminal)
        bad(
          "No se puede cambiar el lote de una sola caja de un terminal compartido.",
        );
      const from = (details.batchNumber ?? null) as string | null;
      const to = input.batchNumber;
      if (from !== null && batchKey(String(from)) === batchKey(to))
        bad("La caja ya tiene ese número de lote.");
      const key = batchKey(to);
      const others = (await tx.$queryRaw`
        SELECT ${rawUnicodeBatch} AS original FROM "CashSession"
        WHERE "branchId" = ${actor.branchId} AND "closedAt" IS NOT NULL
          AND id <> ${sessionId}::uuid AND ${matchingBatch(key)}
      `) as { original: string | null }[];
      if (others.some((o) => o.original === null || batchKey(o.original) === key))
        bad(
          "Ese número de lote ya está registrado en otra caja cerrada de este comercio. Revisa el voucher del verifón.",
        );
      const at = new Date().toISOString();
      const entry = {
        from,
        to,
        reason: input.reason,
        at,
        byUserId: actor.id,
        byName: actor.name,
        approvedBy: ownerOfAction ? actor.id : approvedBy,
      };
      const history = Array.isArray(details.batchCorrections)
        ? details.batchCorrections
        : [];
      await tx.cashSession.update({
        where: { id: session.id },
        data: {
          closeDetails: {
            ...details,
            batchNumber: to,
            batchCorrections: [...history, entry],
          } as any,
        },
      });
      await audit(
        tx,
        actor,
        "batch_corrected",
        "cash",
        session.id,
        { batchNumber: from },
        { batchNumber: to, reason: input.reason, approvedBy: entry.approvedBy },
      );
      return { id: session.id, batchNumber: to, previousBatchNumber: from, at };
    });
  }
  @Get(":id/cuadre")
  @Permit("cash:write")
  async cuadre(@Param("id") id: string, @CurrentUser() actor: Actor) {
    const session = await this.ownSession(actor, id);
    if (!session.closedAt && !seesOpenCashExpected(actor))
      bad("Cierra la caja para consultar el cuadre.");
    const report = await buildCuadre(this.db, actor, session);
    const showExpected = seesOpenCashExpected(actor);
    if (showExpected) return report;
    const publicForeign = (currency: any) => {
      const { expected, difference, ...visible } = currency;
      void expected;
      void difference;
      return visible;
    };
    // Dueña (21-oct): ya cerrada, la cajera también imprime el aviso de
    // descuadre (la dueña lo revisa en la foto del cuadre). Antes de cerrar
    // sigue siendo ciego: sin cierre no hay cuadre para ella.
    return {
      ...report,
      lines: report.lines.filter(
        (line: any) => !String(line.key).startsWith("difference"),
      ),
      foreign: {
        usd: publicForeign(report.foreign.usd),
        eur: publicForeign(report.foreign.eur),
      },
      summary: { formula: null, text: null },
    };
  }
  // Reportes del día de una caja, para imprimir al cerrar.
  @Get(":id/reports/:name")
  @Permit("cash:write")
  async sessionReport(
    @Param("id") id: string,
    @Param("name") name: string,
    @Query() query: Record<string, string>,
    @CurrentUser() actor: Actor,
    @Res() res: Response,
  ) {
    if (!STORE_REPORTS.includes(name)) bad("Reporte no disponible.");
    const session = await this.ownSession(actor, id);
    if (!session.closedAt && !seesOpenCashExpected(actor))
      bad("Cierra la caja para consultar sus reportes.");
    const report = await storeReport(this.db, actor, name, {
      cashSessionId: session.id,
    });
    return sendStoreReport(res, report, query.format);
  }
}
