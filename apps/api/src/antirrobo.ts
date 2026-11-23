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
