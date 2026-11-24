import { readFileSync } from "node:fs";
import { join } from "node:path";

// El instalador (Backup-FitStore.ps1) escribe aquí el último respaldo externo
// verificado, en el mismo directorio persistente que la licencia.
export const RESPALDO_EXTERNO_ARCHIVO = "respaldo-externo.json";
export const RESPALDO_EXTERNO_MAX_HORAS = 48;

export type EstadoRespaldoExterno = {
  lastOkAt?: string | null;
  bytes?: number;
  file?: string;
};

// Solo informa: quien consume esta alerta no debe bloquear ventas ni cobros.
export function alertaRespaldoExterno(
  lastOkAt: string | null | undefined,
  ahora: Date,
): boolean {
  if (!lastOkAt) return true;
  const momento = Date.parse(lastOkAt);
  if (Number.isNaN(momento)) return true;
  return ahora.getTime() - momento > RESPALDO_EXTERNO_MAX_HORAS * 3_600_000;
}

export function copiaVerificada(
  origenBytes: number,
  destinoBytes: number,
): boolean {
  return origenBytes > 0 && origenBytes === destinoBytes;
}

// Sin archivo o con JSON dañado devuelve null: equivale a «nunca hubo respaldo externo».
export function leerEstadoRespaldoExterno(
  directorio: string | undefined,
): EstadoRespaldoExterno | null {
  if (!directorio) return null;
  try {
    return JSON.parse(
      readFileSync(join(directorio, RESPALDO_EXTERNO_ARCHIVO), "utf8"),
    ) as EstadoRespaldoExterno;
  } catch {
    return null;
  }
}
