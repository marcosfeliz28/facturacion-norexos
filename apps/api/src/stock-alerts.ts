import {
  Body,
  CanActivate,
  Controller,
  ExecutionContext,
  Get,
  HttpCode,
  HttpException,
  Inject,
  Injectable,
  NotFoundException,
  OnApplicationBootstrap,
  OnModuleDestroy,
  Optional,
  Param,
  Post,
  Req,
  Res,
  UseGuards,
} from "@nestjs/common";
import type { NextFunction, Request, Response } from "express";
import type { Prisma } from "@prisma/client";
import { Database, Public } from "./common";
import { safeAfterCommit } from "./antirrobo";
import { expiredQty } from "./inventory";
import { createMailer, type Mailer } from "./mailer";
import { applyPublicCors } from "./public-catalog";
import { limitKey, toPublicItem, type PublicItem } from "./public-catalog-core";
import { clientIp, ValidatedRateLimitStore } from "./rate-limit";
import { drainStockEntries, onStockEntry } from "./stock-alerts-signal";
import {
  isToken,
  isUuid,
  newToken,
  parseEmail,
  renderConfirmEmail,
  renderRestockEmail,
  stockAlertConfig,
} from "./stock-alerts-core";

// Avisos de reposición («Avísame cuando llegue»). Excepción a la regla 3 de
// seguridad-20, igual que el catálogo público: ver
// docs/tienda/AVISOS_REPOSICION.md. Todo el acceso a las tablas nuevas pasa
// por withTenant (tenantId del servidor + RLS).

export const STOCK_ALERT_MAILER = Symbol("STOCK_ALERT_MAILER");

const positive = (v: string | undefined, fallback: number) => {
  const n = Number(v);
  return Number.isSafeInteger(n) && n > 0 ? n : fallback;
};
export const STOCK_ALERT_IP_PER_MIN = () =>
  positive(process.env.STOCK_ALERT_IP_RATE_LIMIT, 10);
export const STOCK_ALERT_IP_PER_HOUR = () =>
  positive(process.env.STOCK_ALERT_IP_HOURLY_LIMIT, 30);
export const STOCK_ALERT_EMAIL_PER_HOUR = () =>
  positive(process.env.STOCK_ALERT_EMAIL_HOURLY_LIMIT, 3);

const DAY = 86_400_000;
const CONFIRM_VALID_MS = 7 * DAY;
const RESEND_CONFIRM_AFTER_MS = DAY;
const MAX_ATTEMPTS = 5;

// Una línea sin datos: nombre/código del error, nunca `message` (el de Prisma
// copia valores de la consulta, p. ej. el correo) ni el correo.
const warned = new Map<string, number>();
function logFail(label: string, e: unknown) {
  const err = e as { name?: unknown; code?: unknown; status?: unknown } | null;
  const now = Date.now();
  if (now - (warned.get(label) ?? 0) < 60_000) return;
  warned.set(label, now);
  console.warn(
    `[avisos-reposicion] ${label} name=${String(err?.name ?? "?").slice(0, 60)} code=${String(err?.code ?? err?.status ?? "-").slice(0, 30)}`,
  );
}

const VARIANT_SELECT = {
  id: true,
  attributes: true,
  price: true,
  stock: true,
  lots: {
    where: { qty: { gt: 0 } },
    select: { qty: true, expiryDate: true },
  },
  product: {
    select: {
      id: true,
      name: true,
      brand: true,
      description: true,
      imageUrl: true,
      category: { select: { name: true, requiresExpiry: true } },
    },
  },
} as const;

type Published = {
  productId: string;
  variantId: string;
  item: PublicItem;
  label: string;
  inStock: boolean;
};

@Injectable()
export class StockAlertsService {
  private mailerCache?: Mailer;
  private roleOk?: Promise<boolean>;
  constructor(
    @Inject(Database) private readonly db: Database,
    @Optional() @Inject(STOCK_ALERT_MAILER) mailer?: Mailer,
  ) {
    this.mailerCache = mailer;
  }

  get mailer(): Mailer {
    return (this.mailerCache ??= createMailer());
  }
  enabled() {
    return stockAlertConfig().enabled;
  }

  // --- tenant + RLS ---------------------------------------------------
  private async roleUsable() {
    return (this.roleOk ??= (async () => {
      try {
        const rows = await this.db.$queryRaw<{ ok: boolean }[]>`
          SELECT EXISTS (
            SELECT 1 FROM pg_roles r
            WHERE r.rolname = 'nexora_tenant_runtime'
              AND pg_has_role(current_user, r.oid, 'member')
          ) AS ok`;
        return rows[0]?.ok === true;
      } catch {
        return false;
      }
    })());
  }

  /**
   * Toda lectura/escritura de las tablas nuevas corre aquí: fija
   * `app.tenant_id` (del servidor, nunca del cliente) y, si el rol de RLS
   * existe y es utilizable, baja a él (`SET LOCAL ROLE`) para que la política
   * se aplique aunque la conexión sea la del dueño de la tabla.
   */
  private async withTenant<T>(
    fn: (tx: Prisma.TransactionClient, tenantId: string) => Promise<T>,
  ): Promise<T> {
    const { tenantId } = stockAlertConfig();
    const useRole = await this.roleUsable();
    return this.db.$transaction(
      async (tx) => {
        await tx.$queryRaw`SELECT set_config('app.tenant_id', ${tenantId}, true)`;
        if (useRole) await tx.$executeRaw`SET LOCAL ROLE nexora_tenant_runtime`;
        return fn(tx, tenantId);
      },
      { timeout: 15_000, maxWait: 10_000 },
    );
  }

  // --- catálogo -------------------------------------------------------
  private toPublished(row: any): Published | null {
    const { product, ...variant } = row;
    const item = toPublicItem(
      { ...product, variants: [variant] },
      (lots, category) => Number(expiredQty(lots, category)),
    );
    const v = item?.variants[0];
    if (!item || !v) return null;
    return {
      productId: product.id,
      variantId: variant.id,
      item,
      label: v.label,
      inStock: v.availability !== "agotado",
    };
  }
  private catalogWhere() {
    return {
      active: true,
      product: {
        active: true,
        isKit: false,
        unit: { not: "servicio" },
        branchId: process.env.PUBLIC_CATALOG_BRANCH?.trim() || "main",
      },
    };
  }
  private async published(variantId: string) {
    const row = await this.db.variant.findFirst({
      where: { id: variantId, ...this.catalogWhere() },
      select: VARIANT_SELECT,
    });
    return row ? this.toPublished(row) : null;
  }

  private urls(
    token: { confirm?: string; unsubscribe: string },
    slug?: string,
  ) {
    const cfg = stockAlertConfig();
    const base = `${cfg.apiUrl}/api/public/stock-alerts`;
    return {
      confirmUrl: token.confirm ? `${base}/confirm/${token.confirm}` : "",
      unsubscribeUrl: `${base}/unsubscribe/${token.unsubscribe}`,
      productUrl: cfg.storeUrl
        ? slug
          ? `${cfg.storeUrl}/p/${slug}`
          : cfg.storeUrl
        : "",
    };
  }

  // --- solicitud ------------------------------------------------------
  /**
   * Registra la solicitud (correo ya validado y normalizado). Responde igual
   * exista o no: variantes ajenas, en stock o no publicadas se ignoran.
   */
  async request(input: { email: string; variantId: string }): Promise<void> {
    const cfg = stockAlertConfig();
    if (!cfg.enabled) return;
    if (!cfg.apiUrl) {
      logFail("falta STOCK_ALERT_API_URL", { name: "Config" });
      return;
    }
    const found = await this.published(input.variantId);
    if (!found || found.inStock) return;
    const now = new Date();
    await this.withTenant(async (tx, tenantId) => {
      const existing = await tx.stockAlertRequest.findUnique({
        where: {
          tenantId_email_variantId: {
            tenantId,
            email: input.email,
            variantId: found.variantId,
          },
        },
      });
      const notice = async (
        requestId: string,
        cycle: number,
        confirmToken: string,
        unsubscribeToken: string,
      ) => {
        const urls = this.urls({
          confirm: confirmToken,
          unsubscribe: unsubscribeToken,
        });
        const mail = renderConfirmEmail({
          productName: found.item.name,
          variantLabel: found.label,
          confirmUrl: urls.confirmUrl,
          unsubscribeUrl: urls.unsubscribeUrl,
        });
        await tx.stockAlertNotice.createMany({
          data: [
            {
              tenantId,
              requestId,
              kind: "confirm",
              cycle,
              toEmail: input.email,
              subject: mail.subject,
              body: mail.text,
              unsubscribeUrl: urls.unsubscribeUrl,
            },
          ],
          skipDuplicates: true,
        });
      };
      if (!existing) {
        const confirmToken = newToken();
        const unsubscribeToken = newToken();
        const created = await tx.stockAlertRequest.create({
          data: {
            tenantId,
            email: input.email,
            productId: found.productId,
            variantId: found.variantId,
            status: "pendiente",
            consentAt: now,
            confirmToken,
            unsubscribeToken,
            confirmSentAt: now,
          },
        });
        await notice(created.id, created.cycle, confirmToken, unsubscribeToken);
        return;
      }
      if (existing.status === "baja") {
        const confirmToken = newToken();
        const unsubscribeToken = newToken();
        const cycle = existing.cycle + 1;
        await tx.stockAlertRequest.update({
          where: { id: existing.id },
          data: {
            status: "pendiente",
            consentAt: now,
            confirmToken,
            unsubscribeToken,
            cycle,
            confirmSentAt: now,
            confirmedAt: null,
            sentAt: null,
            unsubscribedAt: null,
          },
        });
        await notice(existing.id, cycle, confirmToken, unsubscribeToken);
        return;
      }
      if (
        existing.status === "pendiente" &&
        now.getTime() -
          (existing.confirmSentAt ?? existing.createdAt).getTime() >
          RESEND_CONFIRM_AFTER_MS
      ) {
        const confirmToken = newToken();
        const cycle = existing.cycle + 1;
        await tx.stockAlertRequest.update({
          where: { id: existing.id },
          data: { confirmToken, cycle, confirmSentAt: now },
        });
        await notice(
          existing.id,
          cycle,
          confirmToken,
          existing.unsubscribeToken,
        );
        return;
      }
      if (existing.status === "enviado") {
        // Ya había confirmado antes: se agotó otra vez y lo vuelve a pedir.
        await tx.stockAlertRequest.update({
          where: { id: existing.id },
          data: {
            status: "confirmado",
            cycle: existing.cycle + 1,
            sentAt: null,
            consentAt: now,
          },
        });
      }
      // pendiente reciente o confirmado: nada que hacer (respuesta idéntica).
    });
  }

  // --- confirmar / baja -------------------------------------------------
  async confirm(token: unknown): Promise<"ok" | "invalid"> {
    if (!isToken(token) || !this.enabled()) return "invalid";
    const variantId = await this.withTenant(async (tx, tenantId) => {
      const row = await tx.stockAlertRequest.findFirst({
        where: { tenantId, confirmToken: token },
      });
      if (!row || row.status === "baja") return null;
      if (row.status === "pendiente") {
        const sent = (row.confirmSentAt ?? row.createdAt).getTime();
        if (Date.now() - sent > CONFIRM_VALID_MS) return null;
        await tx.stockAlertRequest.update({
          where: { id: row.id },
          data: { status: "confirmado", confirmedAt: new Date() },
        });
      }
      return row.variantId;
    });
    if (!variantId) return "invalid";
    // Si la mercancía ya llegó mientras tanto, avisa de una vez.
    await safeAfterCommit("aviso de reposición al confirmar", () =>
      this.onRestock([variantId]),
    );
    return "ok";
  }

  /** La baja funciona siempre, aunque la función esté apagada. */
  async unsubscribe(token: unknown): Promise<"ok" | "invalid"> {
    if (!isToken(token)) return "invalid";
    return this.withTenant(async (tx, tenantId) => {
      const row = await tx.stockAlertRequest.findFirst({
        where: { tenantId, unsubscribeToken: token },
      });
      if (!row) return "invalid" as const;
      if (row.status !== "baja")
        await tx.stockAlertRequest.update({
          where: { id: row.id },
          data: { status: "baja", unsubscribedAt: new Date() },
        });
      await tx.stockAlertNotice.updateMany({
        where: { tenantId, requestId: row.id, status: "queued" },
        data: { status: "cancelled" },
      });
      return "ok" as const;
    });
  }

  // --- disparador -------------------------------------------------------
  /**
   * Encola el aviso de reposición para TODOS los confirmados de las variantes
   * dadas (o de todas las que tengan confirmados, sin ids) cuya existencia
   * vendible ya es mayor que 0. Atómico por variante: el UPDATE ... WHERE
   * status='confirmado' reclama cada solicitud una sola vez, y la clave única
   * (solicitud, tipo, ciclo) impide duplicados aunque corran varios a la vez.
   */
  async onRestock(variantIds?: string[]): Promise<number> {
    const cfg = stockAlertConfig();
    if (!cfg.enabled) return 0;
    if (!cfg.apiUrl) {
      logFail("falta STOCK_ALERT_API_URL", { name: "Config" });
      return 0;
    }
    try {
      const ids =
        variantIds ??
        (
          await this.withTenant((tx, tenantId) =>
            tx.stockAlertRequest.findMany({
              where: { tenantId, status: "confirmado" },
              distinct: ["variantId"],
              select: { variantId: true },
              take: 500,
            }),
          )
        ).map((r) => r.variantId);
      const valid = [...new Set(ids)].filter(isUuid);
      if (!valid.length) return 0;
      const rows = await this.db.variant.findMany({
        where: { id: { in: valid }, ...this.catalogWhere() },
        select: VARIANT_SELECT,
      });
      let queued = 0;
      for (const row of rows) {
        const pub = this.toPublished(row);
        if (!pub || !pub.inStock) continue;
        queued += await this.queueFor(pub);
      }
      return queued;
    } catch (e) {
      logFail("onRestock", e);
      return 0;
    }
  }

  private queueFor(pub: Published): Promise<number> {
    return this.withTenant(async (tx, tenantId) => {
      const claimed = await tx.$queryRaw<
        { id: string; email: string; unsubscribeToken: string; cycle: number }[]
      >`UPDATE "StockAlertRequest"
          SET status = 'enviado', "sentAt" = now(), "updatedAt" = now()
        WHERE "tenantId" = ${tenantId}::uuid
          AND "variantId" = ${pub.variantId}::uuid
          AND status = 'confirmado'
        RETURNING id, email, "unsubscribeToken", cycle`;
      if (!claimed.length) return 0;
      const data = claimed.map((c) => {
        const urls = this.urls(
          { unsubscribe: c.unsubscribeToken },
          pub.item.slug,
        );
        const mail = renderRestockEmail({
          productName: pub.item.name,
          variantLabel: pub.label,
          productUrl: urls.productUrl,
          unsubscribeUrl: urls.unsubscribeUrl,
        });
        return {
          tenantId,
          requestId: c.id,
          kind: "restock",
          cycle: c.cycle,
          toEmail: c.email,
          subject: mail.subject,
          body: mail.text,
          unsubscribeUrl: urls.unsubscribeUrl,
        };
      });
      const made = await tx.stockAlertNotice.createMany({
        data,
        skipDuplicates: true,
      });
      return made.count;
    });
  }

  // --- envío ------------------------------------------------------------
  /** Envía lo encolado. Con el proveedor `outbox` no hace nada: todo queda guardado. */
  async deliverQueued(limit = 20): Promise<{ sent: number; failed: number }> {
    const result = { sent: 0, failed: 0 };
    const mailer = this.mailer;
    if (!mailer.delivers || !this.enabled()) return result;
    try {
      const rows = await this.withTenant(async (tx, tenantId) => {
        await tx.$executeRaw`UPDATE "StockAlertNotice" SET status = 'expired'
          WHERE "tenantId" = ${tenantId}::uuid AND status = 'queued'
            AND ((kind = 'confirm' AND "createdAt" < now() - interval '2 days')
              OR (kind = 'restock' AND "createdAt" < now() - interval '7 days'))`;
        // Baja o solicitud que ya no corresponde: no se envía.
        await tx.$executeRaw`UPDATE "StockAlertNotice" n SET status = 'cancelled'
          FROM "StockAlertRequest" r
          WHERE r.id = n."requestId" AND n."tenantId" = ${tenantId}::uuid
            AND n.status = 'queued'
            AND ((n.kind = 'confirm' AND r.status = 'baja')
              OR (n.kind = 'restock' AND r.status <> 'enviado'))`;
        return tx.$queryRaw<
          {
            id: string;
            kind: string;
            toEmail: string;
            subject: string;
            body: string;
            unsubscribeUrl: string | null;
            attempts: number;
          }[]
        >`UPDATE "StockAlertNotice"
            SET attempts = attempts + 1,
                "nextAttemptAt" = now() + (attempts + 1) * interval '5 minutes'
          WHERE id IN (
            SELECT id FROM "StockAlertNotice"
            WHERE "tenantId" = ${tenantId}::uuid AND status = 'queued'
              AND "nextAttemptAt" <= now()
            ORDER BY "createdAt" LIMIT ${limit} FOR UPDATE SKIP LOCKED)
          RETURNING id, kind, "toEmail", subject, body, "unsubscribeUrl", attempts`;
      });
      for (const n of rows) {
        try {
          await mailer.send({
            to: n.toEmail,
            subject: n.subject,
            text: n.body,
            headers: n.unsubscribeUrl
              ? {
                  "List-Unsubscribe": `<${n.unsubscribeUrl}>`,
                  "List-Unsubscribe-Post": "List-Unsubscribe=One-Click",
                }
              : undefined,
          });
          await this.withTenant((tx) =>
            // El cuerpo lleva enlaces con tokens: tras enviarse no se conserva.
            tx.stockAlertNotice.update({
              where: { id: n.id },
              data: {
                status: "sent",
                sentAt: new Date(),
                body: "",
                unsubscribeUrl: null,
              },
            }),
          );
          result.sent++;
        } catch (e) {
          result.failed++;
          const err = e as { status?: unknown; retryable?: unknown };
          const retry = err?.retryable === true && n.attempts < MAX_ATTEMPTS;
          logFail("envío", e);
          await this.withTenant((tx) =>
            tx.stockAlertNotice.update({
              where: { id: n.id },
              data: {
                status: retry ? "queued" : "failed",
                lastError: `MailerError ${String(err?.status ?? "red")}`.slice(
                  0,
                  60,
                ),
              },
            }),
          );
        }
      }
    } catch (e) {
      logFail("deliverQueued", e);
    }
    return result;
  }
}

/** Trabajador: atiende el aviso de entrada de mercancía y envía lo encolado. */
@Injectable()
export class StockAlertsWorker
  implements OnApplicationBootstrap, OnModuleDestroy
{
  private timer?: ReturnType<typeof setInterval>;
  private debounce?: ReturnType<typeof setTimeout>;
  private unlisten?: () => void;
  private running = false;
  constructor(
    @Inject(StockAlertsService) private readonly alerts: StockAlertsService,
  ) {}

  onApplicationBootstrap() {
    if (!this.alerts.enabled()) return;
    // Entrada de mercancía: se espera unos segundos (a que cierre la
    // transacción del POS) y se revisa; el barrido de cada minuto cubre lo demás.
    this.unlisten = onStockEntry(() => {
      this.debounce ??= setTimeout(() => {
        this.debounce = undefined;
        void this.tick();
      }, 3_000);
      this.debounce.unref();
    });
    this.timer = setInterval(() => void this.tick(), 60_000);
    this.timer.unref();
  }
  onModuleDestroy() {
    this.unlisten?.();
    if (this.timer) clearInterval(this.timer);
    if (this.debounce) clearTimeout(this.debounce);
  }
  async tick() {
    if (this.running) return;
    this.running = true;
    try {
      const ids = drainStockEntries();
      await safeAfterCommit("avisos de reposición", async () => {
        if (ids.length) await this.alerts.onRestock(ids);
        await this.alerts.onRestock(); // barrido
        await this.alerts.deliverQueued();
      });
    } finally {
      this.running = false;
    }
  }
}

// --- HTTP -----------------------------------------------------------------
const store = new ValidatedRateLimitStore();
const hourly = new ValidatedRateLimitStore({ windowMs: 3_600_000 });

const tooMany = () =>
  new HttpException("Demasiadas solicitudes. Espera un momento.", 429);

/** Preflight del POST desde el origen de la tienda (lista PUBLIC_CATALOG_ORIGINS). */
export function stockAlertsPreflight(
  req: Request,
  res: Response,
  next: NextFunction,
) {
  if (
    req.method !== "OPTIONS" ||
    !/^\/api\/public\/stock-alerts(\/|$)/.test(req.path)
  )
    return next();
  applyPublicCors(req, res);
  if (res.getHeader("Access-Control-Allow-Origin")) {
    res.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
    res.setHeader("Access-Control-Allow-Headers", "Content-Type");
    res.setHeader("Access-Control-Max-Age", "600");
  }
  res.status(204).end();
}

@Injectable()
export class StockAlertsGuard implements CanActivate {
  canActivate(context: ExecutionContext) {
    const http = context.switchToHttp();
    const req = http.getRequest<Request>();
    applyPublicCors(req, http.getResponse<Response>());
    // Tope general por IP para todas las rutas del módulo.
    if (store.exceeds("stock-alerts", [limitKey(clientIp(req))], 120))
      throw tooMany();
    return true;
  }
}

const page = (title: string, message: string, button?: string) =>
  `<!doctype html><html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>${title}</title><style>body{font-family:system-ui,sans-serif;max-width:32rem;margin:15vh auto;padding:0 1rem;line-height:1.5;color:#1c1b1f}h1{font-size:1.4rem}button{font:inherit;padding:.7rem 1.2rem;border:0;border-radius:8px;background:#15803d;color:#fff;cursor:pointer}</style></head><body><main><h1>${title}</h1><p>${message}</p>${button ? `<form method="post" action=""><button type="submit">${button}</button></form>` : ""}</main></body></html>`;

function sendPage(
  res: Response,
  status: number,
  title: string,
  message: string,
  button?: string,
) {
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("Referrer-Policy", "no-referrer");
  res.setHeader("X-Robots-Tag", "noindex");
  res.setHeader(
    "Content-Security-Policy",
    "default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'self'",
  );
  res.setHeader("Content-Type", "text/html; charset=utf-8");
  return res.status(status).send(page(title, message, button));
}

const BAD_LINK = [
  "Enlace no válido",
  "El enlace no es válido o ya venció. Si quieres el aviso, pídelo de nuevo en la tienda.",
] as const;

@Controller("public/stock-alerts")
@UseGuards(StockAlertsGuard)
export class StockAlertsController {
  constructor(
    @Inject(StockAlertsService) private readonly alerts: StockAlertsService,
  ) {}

  private requireEnabled() {
    // Apagado: la ruta no existe (404), igual que si no estuviera desplegada.
    if (!this.alerts.enabled()) throw new NotFoundException();
  }

  /** La tienda la consulta para decidir si muestra el formulario. */
  @Public()
  @Get("status")
  status(@Res({ passthrough: true }) res: Response) {
    this.requireEnabled();
    res.setHeader("Cache-Control", "public, max-age=60");
    return { enabled: true };
  }

  @Public()
  @Post()
  @HttpCode(202)
  async create(@Body() body: unknown, @Req() req: Request) {
    this.requireEnabled();
    const ip = limitKey(clientIp(req));
    if (
      store.exceeds("stock-alerts-create", [ip], STOCK_ALERT_IP_PER_MIN()) ||
      hourly.exceeds("stock-alerts-create-h", [ip], STOCK_ALERT_IP_PER_HOUR())
    )
      throw tooMany();
    const ok = {
      ok: true,
      message: "Si el correo es válido, te escribiremos para confirmarlo.",
    };
    const data =
      body && typeof body === "object" && !Array.isArray(body)
        ? (body as Record<string, unknown>)
        : {};
    // Campo trampa: las personas no lo ven; un bot que lo llena recibe el
    // mismo éxito y no se guarda nada.
    if (typeof data.website === "string" && data.website.trim() !== "")
      return ok;
    const email = parseEmail(data.email);
    if (!email) throw new HttpException("Escribe un correo válido.", 400);
    if (data.consent !== true)
      throw new HttpException("Acepta recibir el aviso para continuar.", 400);
    if (!isUuid(data.variantId))
      throw new HttpException("Producto no válido.", 400);
    // Tope por correo (no por existencia): pasado, igual 202 y sin hacer nada.
    if (
      hourly.exceeds(
        "stock-alerts-email",
        [email],
        STOCK_ALERT_EMAIL_PER_HOUR(),
      )
    )
      return ok;
    try {
      await this.alerts.request({
        email,
        variantId: data.variantId.toLowerCase(),
      });
    } catch (e) {
      logFail("solicitud", e);
    }
    return ok;
  }

  // Los correos pasan por escáneres de enlaces que abren por GET todo lo que
  // encuentran: por eso un GET NUNCA cambia nada (solo muestra un botón) y la
  // acción es un POST. La baja de un clic de los clientes de correo usa el
  // POST de List-Unsubscribe-Post.
  @Public()
  @Get("confirm/:token")
  confirmPage(@Param("token") token: string, @Res() res: Response) {
    this.requireEnabled();
    if (!isToken(token)) return sendPage(res, 404, ...BAD_LINK);
    return sendPage(
      res,
      200,
      "Confirma tu aviso",
      "Un último paso: confirma que quieres que te escribamos cuando llegue el producto.",
      "Confirmar mi correo",
    );
  }

  @Public()
  @Post("confirm/:token")
  @HttpCode(200)
  async confirm(@Param("token") token: string, @Res() res: Response) {
    this.requireEnabled();
    const r = await this.alerts.confirm(token).catch((e) => {
      logFail("confirmar", e);
      return "invalid" as const;
    });
    return r === "ok"
      ? sendPage(
          res,
          200,
          "Aviso confirmado",
          "Listo: te escribiremos en cuanto llegue. Puedes cerrar esta página.",
        )
      : sendPage(res, 404, ...BAD_LINK);
  }

  @Public()
  @Get("unsubscribe/:token")
  unsubscribePage(@Param("token") token: string, @Res() res: Response) {
    if (!isToken(token)) return sendPage(res, 404, ...BAD_LINK);
    return sendPage(
      res,
      200,
      "Darme de baja",
      "¿Quieres dejar de recibir avisos de este producto?",
      "Darme de baja",
    );
  }

  /** Baja: botón de la página y «un clic» de los clientes de correo (RFC 8058). */
  @Public()
  @Post("unsubscribe/:token")
  @HttpCode(200)
  async unsubscribe(@Param("token") token: string, @Res() res: Response) {
    const r = await this.alerts.unsubscribe(token).catch((e) => {
      logFail("baja", e);
      return "invalid" as const;
    });
    return r === "ok"
      ? sendPage(
          res,
          200,
          "Te diste de baja",
          "No te enviaremos más avisos de este producto.",
        )
      : sendPage(res, 404, ...BAD_LINK);
  }
}
