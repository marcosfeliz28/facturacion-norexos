// Envío de correo compartido por las cuentas de la tienda (verificación,
// recuperación) y los avisos de reposición. Una sola interfaz `Mailer` con dos
// proveedores: `outbox` (por defecto: NO envía nada; los avisos quedan en
// StockAlertNotice y los correos de cuentas en una memoria acotada) y `resend`
// (HTTP; clave y remitente SOLO desde el entorno). Nunca hay claves en el
// repositorio ni se escribe el correo de nadie ni un token en logs.

export type MailMessage = {
  /** Solo cuentas: tipo de mensaje (útil para pruebas y para el proveedor). */
  kind?: "verify" | "reset" | "already_registered";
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

const MAX_OUTBOX = 200;
export class OutboxMailer implements Mailer {
  readonly name = "outbox" as const;
  readonly delivers = false;
  private readonly box: MailMessage[] = [];
  /**
   * Cuentas de la tienda: guarda el mensaje en memoria (acotado) en vez de
   * enviarlo. El cuerpo lleva un enlace con token: por eso NUNCA va a logs ni
   * a la base de datos; solo vive aquí hasta que se recoge o el proceso reinicia.
   */
  capture(message: MailMessage) {
    this.box.push(message);
    if (this.box.length > MAX_OUTBOX) this.box.shift();
  }
  /** Solo para pruebas y para quien enchufe un proveedor real. */
  peek() {
    return [...this.box];
  }
  take() {
    return this.box.splice(0, this.box.length);
  }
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
    private readonly replyTo?: string,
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
          ...(this.replyTo ? { reply_to: this.replyTo } : {}),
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
 * Elige el proveedor con MAIL_PROVIDER o STOCK_ALERT_MAILER (alias de los
 * avisos; basta que una diga `resend`); `outbox` por defecto. `resend` necesita RESEND_API_KEY y
 * el remitente (MAIL_FROM o STOCK_ALERT_FROM); si falta algo se queda en outbox
 * (nunca impide arrancar la API). En pruebas, sin un fetch inyectado, jamás se
 * construye un proveedor que pueda enviar correo real.
 */
export function createMailer(
  env: Record<string, string | undefined> = process.env,
  fetchImpl?: typeof fetch,
): Mailer {
  // `resend` en CUALQUIERA de las dos variables lo enciende (MAIL_PROVIDER=outbox
  // por defecto en .env.example no anula STOCK_ALERT_MAILER=resend de los avisos).
  // El proveedor es único: encenderlo para una función lo enciende para la otra.
  const wanted = [env.MAIL_PROVIDER, env.STOCK_ALERT_MAILER].map((v) =>
    (v ?? "").trim().toLowerCase(),
  );
  const provider = wanted.includes("resend") ? "resend" : "outbox";
  const key = (env.RESEND_API_KEY ?? "").trim();
  const from = (env.MAIL_FROM || env.STOCK_ALERT_FROM || "").trim();
  if (provider !== "resend" || !key || !from) return new OutboxMailer();
  const testing = env.NODE_ENV === "test" || !!process.env.VITEST;
  if (testing && !fetchImpl) return new OutboxMailer();
  const reply = env.MAIL_REPLY_TO ?? "";
  const valid = reply.length <= 254 && /^[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}$/i.test(reply);
  return new ResendMailer(key, from, fetchImpl, valid ? reply : undefined);
}

let current: Mailer | null = null;
/** Proveedor único del proceso (cuentas y avisos), elegido por el entorno. */
export function mailer(): Mailer {
  return (current ??= createMailer());
}
/** Solo para pruebas. */
export function setMailerForTests(sender: Mailer | null) {
  current = sender;
}

/**
 * Correo de las cuentas de la tienda. Con `outbox` queda en memoria (no envía);
 * con `resend` se envía. Un fallo del proveedor NO se propaga: registro y
 * recuperación responden igual exista o no la cuenta (anti-enumeración) y no
 * deben caer por el correo. Solo se registra el estado, nunca correo ni enlace.
 */
export async function deliverAccountMail(message: MailMessage): Promise<void> {
  const m = mailer();
  if (m instanceof OutboxMailer) return m.capture(message);
  try {
    await m.send(message);
  } catch (err) {
    console.warn(
      `Correo de cuentas no enviado (${m.name}, estado ${String((err as MailerError)?.status ?? "red")}).`,
    );
  }
}
