import { d, formatAmount } from "@fitstore/shared";
import { tenantUnique } from "./tenant-context";

// Umbrales antirrobo (hallazgos 22, 24 y 27 de QA nube, 22-nov). Viven en
// Settings.data (JSON): una clave nueva no necesita migración. Sin la clave, o
// con un valor inválido, se usa el valor por defecto de la dueña.
export const ANTIROBO_LIMITS = {
  // Devolución en efectivo de alguien sin «*» desde la que se avisa (RD$).
  returnCashAlertLimit: 2000,
  // Faltantes acumulados de una persona en 7 días desde los que se avisa (RD$).
  shortfallWeekLimit: 500,
  // Gasto de alguien sin «*» desde el que se avisa (RD$).
  expenseAlertLimit: 5000,
} as const;

export type AntirroboLimit = keyof typeof ANTIROBO_LIMITS;

export function antirroboLimit(data: unknown, key: AntirroboLimit): number {
  const value = (data as Record<string, unknown> | null | undefined)?.[key];
  return typeof value === "number" && Number.isFinite(value) && value >= 0
    ? value
    : ANTIROBO_LIMITS[key];
}

// Las alertas antirrobo nunca deben abortar la operación que avisan: se crean
// DESPUÉS de confirmar la transacción principal (cierre, devolución, gasto) y un
// fallo se registra, no se lanza.
export async function safeAfterCommit(
  label: string,
  work: () => Promise<unknown>,
): Promise<void> {
  try {
    await work();
  } catch (error: any) {
    console.error(
      `[antirrobo] No se pudo crear la alerta «${label}»: ${String(error?.message ?? error).slice(0, 200)}`,
    );
  }
}

export type ReturnCashAlertInput = {
  returnId: string;
  number: string;
  saleId: string;
  saleNumber: string;
  amount: number;
  limit: number;
};

// Hallazgo 22 (dueña, 23-nov): devolución en efectivo de alguien sin «*».
// Alerta alta, sin bloquear nada: la devolución llega sola al umbral (clave por
// devolución).
export async function returnCashAlerts(
  db: any,
  actor: { id: string; name: string; branchId: string },
  info: ReturnCashAlertInput,
) {
  if (d(info.amount).gte(info.limit))
    await db.alert.upsert({
      where: tenantUnique("key", "return-cash:" + info.returnId),
      create: {
        key: "return-cash:" + info.returnId,
        type: "return_cash_high",
        severity: "high",
        entityId: info.saleId,
        branchId: actor.branchId,
        message: `Devolución en efectivo alta: ${actor.name} devolvió RD$ ${formatAmount(info.amount)} en efectivo con la nota ${info.number} de la venta ${info.saleNumber}.`,
      },
      update: {},
    });
}

export type ExpenseAlertInput = {
  id: string;
  amount: unknown;
  method: string;
  categoryId: string;
  settings: unknown;
};

// Hallazgo 27 (dueña, 23-nov): gasto de quien no es la dueña desde
// expenseAlertLimit. Sólo el aviso; el mensaje no copia la descripción libre.
export async function expenseHighAlert(
  db: any,
  actor: { name: string; branchId: string },
  info: ExpenseAlertInput,
) {
  if (
    !d(info.amount as any).gte(
      antirroboLimit(info.settings, "expenseAlertLimit"),
    )
  )
    return;
  const category = await db.expenseCategory.findUnique({
    where: { id: info.categoryId },
    select: { name: true },
  });
  const label: Record<string, string> = {
    cash: "efectivo",
    card: "tarjeta",
    transfer: "transferencia",
  };
  await db.alert.upsert({
    where: tenantUnique("key", "expense-high:" + info.id),
    create: {
      key: "expense-high:" + info.id,
      type: "expense_high",
      severity: "high",
      entityId: info.id,
      branchId: actor.branchId,
      message: `Gasto alto: ${actor.name} registró un gasto de RD$ ${formatAmount(Number(info.amount))} (${category?.name ?? "sin categoría"}, ${label[info.method] ?? info.method}).`,
    },
    update: {},
  });
}
