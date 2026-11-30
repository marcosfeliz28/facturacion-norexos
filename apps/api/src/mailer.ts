// Envío de correo de los avisos de reposición. Interfaz mínima con dos
// proveedores: `outbox` (por defecto: no envía; los avisos quedan guardados en
// StockAlertNotice) y `resend` (HTTP, clave y remitente desde el entorno).
// Nunca hay claves en el repositorio ni se escribe el correo de nadie en logs.

export type MailMessage = {
  to: string;
  subject: string;
  text: string;
  headers?: Record<string, string>;
};

export class MailerError extends Error {
  override name = "MailerError";
  constructor(
    message: string,
    readonly status: number | null,
    readonly retryable: boolean,
  ) {
    super(message);
  }
}

export interface Mailer {
  readonly name: "outbox" | "resend";
  /** false = solo guarda: el trabajador no intenta enviar. */
  readonly delivers: boolean;
  send(message: MailMessage): Promise<{ id?: string }>;
}

export class OutboxMailer implements Mailer {
  readonly name = "outbox" as const;
  readonly delivers = false;
  async send(): Promise<{ id?: string }> {
    // No se llama en operación normal (delivers=false); si alguien lo llama,
    // que sea ruidoso en vez de fingir que envió.
    throw new MailerError("El proveedor outbox no envía correo.", null, false);
  }
}

const RESEND_URL = "https://api.resend.com/emails";

export class ResendMailer implements Mailer {
  readonly name = "resend" as const;
  readonly delivers = true;
  constructor(
    private readonly apiKey: string,
    private readonly from: string,
    private readonly fetchImpl: typeof fetch = fetch,
  ) {}
  async send(message: MailMessage): Promise<{ id?: string }> {
    let response: Response;
    try {
      response = await this.fetchImpl(RESEND_URL, {
        method: "POST",
        headers: {
          authorization: `Bearer ${this.apiKey}`,
          "content-type": "application/json",
        },
        body: JSON.stringify({
          from: this.from,
          to: [message.to],
          subject: message.subject,
          text: message.text,
          ...(message.headers ? { headers: message.headers } : {}),
        }),
        signal: AbortSignal.timeout(10_000),
      });
    } catch {
      // El mensaje de red puede traer la URL o datos: no se copia.
      throw new MailerError("Resend no respondió.", null, true);
    }
    if (!response.ok) {
      // El cuerpo del error puede repetir el correo del cliente: no se copia.
      throw new MailerError(
        `Resend respondió ${response.status}.`,
        response.status,
        response.status === 429 || response.status >= 500,
      );
    }
    const body = (await response.json().catch(() => ({}))) as { id?: unknown };
    return { id: typeof body.id === "string" ? body.id : undefined };
  }
}

/**
 * Elige el proveedor con STOCK_ALERT_MAILER (`outbox` por defecto). `resend`
 * necesita RESEND_API_KEY y STOCK_ALERT_FROM; si falta algo se queda en outbox
 * (nunca impide arrancar la API). En pruebas, sin un fetch inyectado, jamás se
 * construye un proveedor que pueda enviar correo real.
 */
export function createMailer(
  env: Record<string, string | undefined> = process.env,
  fetchImpl?: typeof fetch,
): Mailer {
  const provider = (env.STOCK_ALERT_MAILER ?? "outbox").trim().toLowerCase();
  const key = (env.RESEND_API_KEY ?? "").trim();
  const from = (env.STOCK_ALERT_FROM ?? "").trim();
  if (provider !== "resend" || !key || !from) return new OutboxMailer();
  const testing = env.NODE_ENV === "test" || !!process.env.VITEST;
  if (testing && !fetchImpl) return new OutboxMailer();
  return new ResendMailer(key, from, fetchImpl);
}
