// Validaciones del panel de plataforma (iguales a las del servidor, platform.ts).
export const isValidPlatformToken = (token: string) =>
  /^\S{64,512}$/.test(token);

export function isRealDate(value: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

export const platformErrorMessage = (status: number) =>
  status === 401
    ? "Credencial no válida. Revisa el token."
    : status === 404
      ? "El panel no está activado en este servidor."
      : status === 429
        ? "Demasiados intentos. Espera un minuto."
        : "No se pudo completar la operación.";
