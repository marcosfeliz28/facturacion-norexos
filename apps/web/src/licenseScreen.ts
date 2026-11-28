// Pantalla «Licencia» (Ajustes, solo en la instalación local). Lógica pura de
// presentación: convierte la respuesta de /api/local-license/status en textos,
// tonos y avisos. Nunca lanza: si la respuesta viene vacía o rara, muestra un
// aviso claro en lugar de romper la pantalla.

export type LicenseTone = "ok" | "warning" | "danger" | "neutral";

export type LicenseLimitRow = {
  label: string;
  limit: number | null;
  used: number | null;
};

export type LicenseView = {
  tone: LicenseTone;
  title: string;
  message: string;
  // Solo la licencia activa deja vender. El soporte vencido NO bloquea la venta.
  canSell: boolean;
  supportLine: string | null;
  supportNotice: string | null;
  limits: LicenseLimitRow[];
};

const MONTHS = [
  "enero",
  "febrero",
  "marzo",
  "abril",
  "mayo",
  "junio",
  "julio",
  "agosto",
  "septiembre",
  "octubre",
  "noviembre",
  "diciembre",
];

const LIMIT_LABELS = [
  ["branches", "Sucursales"],
  ["boxes", "Cajas"],
  ["users", "Usuarios"],
] as const;

type Raw = Record<string, unknown>;
const isRecord = (value: unknown): value is Raw =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/** «2027-11-23…» → «23 de noviembre de 2027». Sin fecha válida, devuelve null. */
export function formatLicenseDate(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(value.trim());
  if (!match) return null;
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  return `${day} de ${MONTHS[month - 1]} de ${match[1]}`;
}

const wholeNumber = (value: unknown, min: number, max: number) =>
  typeof value === "number" &&
  Number.isInteger(value) &&
  value >= min &&
  value <= max
    ? value
    : null;

function limitRows(limits: unknown, usage: unknown): LicenseLimitRow[] {
  const claims = isRecord(limits) ? limits : {};
  const used = isRecord(usage) ? usage : {};
  return LIMIT_LABELS.map(([key, label]) => ({
    label,
    limit: wholeNumber(claims[key], 1, 1000),
    // El uso es opcional: hoy el servidor local no lo informa en el estado.
    used: wholeNumber(used[key], 0, 100000),
  }));
}

/** Texto corto de un límite: «3 de 10 en uso», «hasta 10» o «sin dato». */
export function limitText(row: LicenseLimitRow): string {
  if (row.limit === null) return "sin dato";
  if (row.used === null) return `hasta ${row.limit}`;
  return `${row.used} de ${row.limit} en uso`;
}

const UNREADABLE: LicenseView = {
  tone: "neutral",
  title: "No pudimos leer la licencia",
  message:
    "Revisa que el sistema de esta PC esté encendido y vuelve a abrir esta pantalla. Mientras tanto no se puede vender.",
  canSell: false,
  supportLine: null,
  supportNotice: null,
  limits: limitRows(undefined, undefined),
};

/** Estado de la licencia → lo que ve la dueña. Acepta cualquier valor. */
export function licenseView(raw: unknown): LicenseView {
  if (!isRecord(raw)) return UNREADABLE;
  const reason = typeof raw.reason === "string" ? raw.reason : "";
  const support = raw.support;
  const date = formatLicenseDate(raw.supportUntil);
  const limits = limitRows(raw.limits, raw.usage);
  const writable = raw.mode === "write";
  const dateText = date ?? "fecha sin dato";

  // Prueba de 7 días (instalación nueva sin licencia): se vende y, desde el día 5, avisa cuántos días quedan.
  if (writable && reason === "trial") {
    const trial = isRecord(raw.trial) ? raw.trial : {};
    const left = wholeNumber(trial.daysLeft, 0, 7) ?? 0;
    const days = `${left} ${left === 1 ? "día" : "días"}`;
    const warn = trial.warn === true;
    return {
      tone: warn ? "warning" : "ok",
      title: warn ? `Prueba gratis: quedan ${days}` : "Prueba gratis de 7 días",
      message: warn
        ? `Puedes vender normalmente, pero la prueba termina en ${days}. Pide tu licencia a Norexos y pégala aquí para seguir vendiendo sin interrupción.`
        : "Puedes vender normalmente durante 7 días. Después necesitarás tu licencia.",
      canSell: true,
      supportLine: null,
      supportNotice: warn
        ? "Envía a Norexos los códigos de abajo para recibir tu licencia."
        : null,
      limits,
    };
  }

  if (writable && reason !== "revoked") {
    const common = { canSell: true, limits };
    if (support === "expired")
      return {
        ...common,
        tone: "warning",
        title: "Soporte vencido",
        message:
          "Puedes seguir vendiendo con normalidad. Solo dejan de llegar actualizaciones.",
        supportLine: `Soporte vencido el ${dateText}`,
        supportNotice:
          "Renueva el soporte cuando quieras. La caja no se bloquea por esto.",
      };
    if (support === "expiring")
      return {
        ...common,
        tone: "warning",
        title: "Soporte por vencer",
        message:
          "Tu licencia está activa. Faltan 30 días o menos para que venza el soporte.",
        supportLine: `Soporte vence el ${dateText}`,
        supportNotice:
          "Pide la renovación a Norexos. Mientras tanto la caja sigue igual.",
      };
    return {
      ...common,
      tone: "ok",
      title: "Licencia activa",
      message:
        "Puedes vender en este equipo. Es de pago único: la caja no vence.",
      supportLine: date ? `Soporte y actualizaciones hasta ${date}` : null,
      supportNotice: null,
    };
  }

  const blocked = (
    title: string,
    message: string,
    tone: LicenseTone = "danger",
  ): LicenseView => ({
    tone,
    title,
    message,
    canSell: false,
    supportLine: date ? `Soporte hasta ${date}` : null,
    supportNotice: null,
    limits,
  });

  switch (reason) {
    case "missing":
      return blocked(
        "Sin licencia activada",
        "Este equipo todavía no tiene licencia. Envía a Norexos los códigos de abajo y pega aquí la licencia que te entreguen. Mientras tanto solo puedes consultar.",
      );
    case "trial-expired":
      return blocked(
        "La prueba gratis terminó",
        "Pasaron los 7 días de prueba. Solo puedes consultar la información. Envía a Norexos los códigos de abajo y pega aquí la licencia que te entreguen para volver a vender.",
        "warning",
      );
    case "revoked":
      return blocked(
        "Licencia anulada",
        "Esta licencia fue anulada. Solo puedes consultar la información. Comunícate con Norexos.",
      );
    case "clock-backwards":
      return blocked(
        "Fecha u hora atrasadas",
        "La fecha u hora de esta PC está atrasada. Corrígela para volver a vender.",
      );
    case "unpaid":
      return blocked(
        "Licencia suspendida",
        "La licencia está suspendida por falta de pago. Solo puedes consultar. Comunícate con Norexos.",
      );
    case "expired":
      return blocked(
        "Licencia vencida",
        "La licencia anterior venció. Solo puedes consultar. Pide una licencia nueva a Norexos.",
      );
    default:
      return blocked(
        "Solo lectura",
        "No pudimos verificar la licencia de este equipo, así que no se puede vender. Si sigue igual, comunícate con Norexos.",
      );
  }
}

const DEFAULT_ACTIVATION_ERROR =
  "La licencia no es válida para este equipo. Revisa que la copiaste completa.";

/** Mensaje tras «Activar»: la respuesta del servidor o el error de negocio. */
export function activationMessage(response: unknown, error?: unknown): string {
  if (error !== undefined) {
    const message = (error as { message?: unknown } | null)?.message;
    return typeof message === "string" &&
      message.trim() &&
      message.length <= 300
      ? message
      : DEFAULT_ACTIVATION_ERROR;
  }
  const view = licenseView(response);
  return view.canSell
    ? "Licencia activada. Ya puedes vender en este equipo."
    : view.message;
}

/** Los tres códigos que Norexos necesita para emitir la licencia. */
export function identityCopyText(identity: unknown): string {
  const data = isRecord(identity) ? identity : {};
  const text = (key: string) =>
    typeof data[key] === "string" ? (data[key] as string) : "";
  return [
    `Código de instalación: ${text("installationId")}`,
    `Código de la empresa: ${text("tenantId")}`,
    `Código del equipo: ${text("deviceHash")}`,
  ].join("\n");
}

/** Avisos de /local-license/usage: respaldo atrasado y licencia copiada de otra PC. */
export function usageNotices(usage: unknown): string[] {
  const data = isRecord(usage) ? usage : {};
  const notices: string[] = [];
  if (data.backupAlert === true)
    notices.push("Hace más de 48 horas que no hay copia de respaldo externa.");
  if (data.fingerprintMismatch === true)
    notices.push(
      "Esta licencia parece copiada de otra PC: no se pueden dar de alta productos/usuarios/cajas nuevas; las ventas siguen.",
    );
  return notices;
}
