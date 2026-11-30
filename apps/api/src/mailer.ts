// Envío de correo de las cuentas de la tienda. No hay claves de ningún
// proveedor en el repositorio: el proveedor por defecto es `outbox`, que NO
// envía nada (guarda el mensaje en memoria, acotado, para pruebas y para que
// el equipo pueda enchufar un proveedor real cuando Marcos lo decida).
//
// Reglas: el cuerpo lleva el enlace con el token, por eso NUNCA se escribe en
// logs ni en la base de datos; solo vive en memoria hasta que lo recoge el
// proveedor o el proceso se reinicia.
export type MailMessage = {
  kind: "verify" | "reset" | "already_registered";
  to: string;
  subject: string;
  text: string;
};
export interface MailSender {
  readonly provider: string;
  send(message: MailMessage): Promise<void>;
}

const MAX_OUTBOX = 200;
export class OutboxMailSender implements MailSender {
  readonly provider = "outbox";
  private readonly box: MailMessage[] = [];
  async send(message: MailMessage) {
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
}

let current: MailSender | null = null;
/** El proveedor se elige con MAIL_PROVIDER; solo existe `outbox`. */
export function mailer(): MailSender {
  if (current) return current;
  const wanted = (process.env.MAIL_PROVIDER ?? "outbox").trim().toLowerCase();
  if (wanted !== "outbox")
    // Solo el nombre del proveedor, nunca claves.
    console.warn(
      `MAIL_PROVIDER «${wanted.slice(0, 30)}» no existe: se usa outbox (no envía nada).`,
    );
  current = new OutboxMailSender();
  return current;
}
/** Solo para pruebas. */
export function setMailerForTests(sender: MailSender | null) {
  current = sender;
}
