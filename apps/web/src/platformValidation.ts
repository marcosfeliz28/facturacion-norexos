// Validaciones del panel de plataforma. El token sigue el formato de platform.ts;
// la fecha va más allá del servidor (que solo exige AAAA-MM-DD, no que exista).
// ASCII imprimible: una cabecera HTTP no puede llevar otros caracteres (fetch lanzaría TypeError).
export const isValidPlatformToken = (token: string) =>
  /^[\x21-\x7E]{64,512}$/.test(token);

// Código del autenticador (TOTP): seis dígitos ASCII. Vacío vale si el servidor no lo exige.
export const isValidTotpCode = (code: string) => /^\d{6}$/.test(code);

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
