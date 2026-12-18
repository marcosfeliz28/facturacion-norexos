/**
 * Monto de caja escrito a mano (fondo inicial o conteo de cierre).
 * Acepta «1500», «1500.50», «1,500» y «1,500.50» (coma de miles, punto
 * decimal, hasta 2 decimales; «RD$» al inicio se ignora). Devuelve null para
 * vacío, solo espacios, negativos o cualquier otra forma («1.500,50», «abc»):
 * así nunca se manda 0 sin querer ni NaN al servidor.
 */
export function parseCashAmount(text: string): number | null {
  const plain = text.trim().replace(/^RD\$\s*/i, "");
  if (!/^(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d{1,2})?$/.test(plain)) return null;
  const value = Number(plain.replace(/,/g, ""));
  return Number.isFinite(value) ? value : null;
}

export const CASH_AMOUNT_HINT =
  "Escribe el monto en números, por ejemplo 1500 o 1,500.00.";
