// Resumen de un error apto para los registros (B7): tipo, código y una línea
// corta, nunca el objeto completo. Un error de Prisma copia en su mensaje los
// argumentos de la consulta (nombres, teléfonos, cédulas, montos); por eso de
// los errores de Prisma sólo se guardan el tipo y el código (P2002...), y de
// los demás la primera línea del mensaje, recortada y sin correos ni números
// largos.
const MAX_MESSAGE = 160;

function field(error: unknown, key: string): unknown {
  return error && typeof error === "object"
    ? (error as Record<string, unknown>)[key]
    : undefined;
}

export function safeErrorSummary(error: unknown): string {
  const rawName = field(error, "name");
  const name =
    typeof rawName === "string" && /^[A-Za-z0-9_$.]{1,60}$/.test(rawName)
      ? rawName
      : error instanceof Error
        ? "Error"
        : typeof error;
  const rawCode = field(error, "code");
  const code =
    (typeof rawCode === "string" || typeof rawCode === "number") &&
    /^[A-Za-z0-9_.-]{1,40}$/.test(String(rawCode))
      ? String(rawCode)
      : "";
  const parts = [name];
  if (code) parts.push(code);
  if (!name.startsWith("PrismaClient")) {
    const rawMessage = field(error, "message");
    const message = (typeof rawMessage === "string" ? rawMessage : "")
      .split("\n")
      .map((l) => l.trim())
      .find(Boolean);
    if (message)
      parts.push(
        message
          .replace(/[^\s@]+@[^\s@]+/g, "[correo]")
          .replace(/\d{6,}/g, "[número]")
          .slice(0, MAX_MESSAGE),
      );
  }
  return parts.join(" · ");
}

/** console.error con el contexto y el resumen seguro del error. */
export function logSafeError(context: string, error: unknown): void {
  console.error(context + " " + safeErrorSummary(error));
}
