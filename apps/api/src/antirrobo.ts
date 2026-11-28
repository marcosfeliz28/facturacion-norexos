import { can, d, formatAmount } from "@fitstore/shared";
import { currentTenantId, tenantUnique } from "./tenant-context";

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
// Dos avisos, ambos de severidad alta y sin bloquear nada:
//  - por nota: la devolución llega sola al umbral (clave por devolución);
//  - por venta: la suma de lo devuelto en efectivo de esa venta por personas sin
//    «*» llega al umbral en dos o más notas (clave por venta; se actualiza). Así
//    dividir una devolución en partes pequeñas no esquiva el aviso.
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
  const returns = await db.saleReturn.findMany({
    where: {
      tenantId: currentTenantId(),
      saleId: info.saleId,
      refundMethod: "cash",
    },
    select: { userId: true, refundAmount: true },
  });
  const users = await db.user.findMany({
    where: {
      tenantId: currentTenantId(),
      id: { in: [...new Set(returns.map((r: any) => r.userId))] },
    },
    select: { id: true, role: { select: { permissions: true } } },
  });
  const owners = new Set(
    users
      .filter((u: any) => can(u.role?.permissions ?? [], "*"))
      .map((u: any) => u.id),
  );
  const staff = returns.filter((r: any) => !owners.has(r.userId));
  const total = staff.reduce(
    (a: any, r: any) => a.plus(r.refundAmount ?? 0),
    d(0),
  );
  if (staff.length < 2 || total.lt(info.limit)) return;
  // Si cada nota ya avisó por sí sola, el acumulado no agrega nada.
  if (staff.every((r: any) => d(r.refundAmount ?? 0).gte(info.limit))) return;
  const message = `Devoluciones en efectivo acumuladas: la venta ${info.saleNumber} suma RD$ ${formatAmount(Number(total))} devueltos en efectivo en ${staff.length} notas por personal sin permiso de dueña (última: ${info.number}, ${actor.name}).`;
  const key = "return-cash-sale:" + info.saleId;
  // Dos devoluciones concurrentes de la misma venta pueden querer crear la
  // alerta a la vez: el índice único (empresa, clave) decide y quien pierde la
  // carrera (P2002) vuelve a leer y actualiza. Corre dentro de safeAfterCommit.
  for (let attempt = 0; attempt < 3; attempt++) {
    const found = await db.alert.findUnique({
      where: tenantUnique("key", key),
    });
    if (!found) {
      try {
        await db.alert.create({
          data: {
            tenantId: currentTenantId(),
            key,
            type: "return_cash_high",
            severity: "high",
            entityId: info.saleId,
            branchId: actor.branchId,
            message,
          },
        });
        return;
      } catch (error: any) {
        if (error?.code === "P2002") continue;
        throw error;
      }
    }
    // Una alerta que la dueña ya vio o resolvió NO se reabre por actualizarla:
    // solo se pone al día el mensaje (con el monto). Vuelve a «nueva»
    // únicamente si el acumulado sube respecto al que ya había visto.
    const before = /RD\$ ([\d,]+\.\d{2}) devueltos/.exec(found.message);
    const seen = before ? Number(before[1].replace(/,/g, "")) : 0;
    await db.alert.update({
      where: { id: found.id },
      data: {
        message,
        ...(found.status !== "new" && total.gt(seen) ? { status: "new" } : {}),
      },
    });
    return;
  }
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
