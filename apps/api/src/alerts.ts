import { tenantLock, tenantUnique } from "./tenant-context";
import { randomUUID } from "node:crypto";
import {
  Body,
  CallHandler,
  Controller,
  ExecutionContext,
  Get,
  Inject,
  Injectable,
  NestInterceptor,
  Param,
  Patch,
  Post,
  Put,
  Query,
  Res,
} from "@nestjs/common";
import type { Response } from "express";
import { safeErrorSummary } from "./safe-log";
import { finalize, type Observable } from "rxjs";
import type { Prisma } from "@prisma/client";
import {
  expiryDays,
  businessDate,
  clearanceScore,
  clearanceDiscountLimit,
  margin,
  money,
  d,
  can,
  z,
} from "@fitstore/shared";
import {
  Actor,
  CurrentUser,
  Database,
  Permit,
  parse,
  uuid,
  audit,
  conflict,
  canViewCashExpected,
} from "./common";
import { currentTenantId } from "./tenant-context";
import { ncfSequenceWarnings, ncfTenantToday } from "./ncf-sequences";

const CASH_DIFFERENCE_PRIVATE_MESSAGE =
  "Se detectó una diferencia en una caja cerrada. Administración debe revisarla.";

// M-1 (auditoría 01): alertas que registran un hecho (una caja que cerró con
// diferencia, un descuento, un vale, una transferencia sin verificar, una
// merma, un reembolso en otra forma de pago, un costo cambiado a mano). La
// evaluación periódica no las da por resueltas aunque el hecho salga de su
// ventana (30 cierres, ventas de hoy): sólo una persona las resuelve, o su
// propio flujo (verificar la transferencia, cobrar la cuenta, resolver el
// conflicto offline).
export const MANUAL_ALERT_TYPES = [
  "offline_conflict",
  "receivable",
  "cash_difference",
  "unusual_discount",
  "cash_voucher",
  "transfer_pending",
  "inventory_loss",
  "supplier_return",
  "transfer_rejected_loss",
  "refund_method_mismatch",
  "cost_change",
  // Cupo de contraseñas de una cuenta agotado (auth.ts, N-01).
  "account_locked",
  // Administración entró desde un equipo no aprobado (auth.ts, 23-oct).
  "login_unapproved_device",
  // Recordatorio semanal de créditos por cobrar (credit-reminder.ts).
  "credit_reminder",
  "sale_void_request",
  // Vencimiento del plan del producto (tenant-lifecycle.ts, PC-23).
  "plan_due",
  // La tasa se aplica automáticamente; un salto superior al 5 % queda para
  // revisión humana y no debe resolverse por la evaluación periódica.
  "usd_rate_change",
  // Venta offline cobrada en dólares con otra tasa (pago en dólares, 25-oct).
  "usd_rate_offline",
  // Cambio en una caja ya cerrada y su «falta lote» (#6, 25-oct).
  "cash_after_close",
  "card_batch_missing",
  // Caja GV abierta pasadas las 10 PM / día con pagos GV sin cierre (gv-vigilante.ts).
  "gv_cash_open_night",
  "gv_day_no_close",
  // Venta sin conexión que entró con productos sin costo (sales.ts, 8-nov).
  "zero_cost_sale",
  // Caja abierta con menos fondo que el último cierre (cash.ts, A3 19-nov).
  "opening_shortfall",
  // Decisión 4 (20-nov): descuento que deja la venta o una línea por debajo
  // del 15 % de margen (o sin costo); la venta se cobra normal (sales.ts).
  "low_margin_discount",
  // Antirrobo (23-nov): devolución en efectivo alta de gerencia (sales.ts).
  "return_cash_high",
  // Antirrobo (23-nov): faltantes acumulados de una persona en 7 días (cash.ts).
  "shortfall_week",
  // Antirrobo (23-nov): gasto alto de quien no es la dueña (admin.ts).
  "expense_high",
  // Antirrobo (23-nov): cierre con tarjeta en cero (cash.ts).
  "card_zero_close",
  // Pagos de una venta reemplazados en una caja abierta y baja el efectivo
  // esperado (POST /sales/:id/payments/replace, 20-nov).
  "cash_payments_replaced",
  // Forma de pago corregida en la caja abierta de otra persona
  // (correct-method, D2 21-dic). Sin cifras: la ve quien tenga alerts:write.
  "cash_open_corrected",
];
// CPC-10 y la tienda: avisos que sólo ve administración («*»).
export const ADMIN_ONLY_ALERT_TYPES = [
  "sale_void_request",
  "ncf_sequence",
  "plan_due",
  "usd_rate_change",
  "usd_rate_offline",
  "cash_after_close",
  "cash_payments_replaced",
  "card_batch_missing",
  "gv_cash_open_night",
  "gv_day_no_close",
  "zero_cost_sale",
  // Antirrobo (23-nov): avisos sobre el trabajo de gerencia; sólo la dueña.
  "return_cash_high",
  "shortfall_week",
  "expense_high",
  "card_zero_close",
];
// N-5 (auditoría 01 v2): los avisos de descuento inusual nacen al registrar la
// venta, con la misma clave y el mismo mensaje que la evaluación periódica,
// para que no dependa de que alguien abra Avisos ese día.
export const unusualDiscountMessage = (number: string) =>
  "La factura " + number + " tiene un descuento inusual. Revisa su aprobación.";
export const discountCountMessage = (count: number) =>
  "Un vendedor registra " +
  count +
  " descuentos hoy. Revisa las aprobaciones en auditoría.";
export async function unusualDiscountAlerts(
  tx: any,
  sale: {
    id: string;
    number: string;
    sellerId: string;
    branchId: string;
    subtotal: unknown;
    discountTotal: unknown;
    createdAt: Date;
  },
) {
  const [settings, rule] = await Promise.all([
    tx.settings.findUnique({ where: { id: sale.branchId } }),
    tx.alertRule.findUnique({ where: { type: "unusual_discount" } }),
  ]);
  if (rule?.active === false || !(Number(sale.discountTotal) > 0)) return;
  const config = settings?.data as any;
  const upsert = (key: string, entityId: string, message: string) =>
    tx.alert.upsert({
      where: { key },
      create: {
        key,
        type: "unusual_discount",
        severity: "medium",
        entityId,
        branchId: sale.branchId,
        message,
      },
      update: {},
    });
  if (
    Number(sale.subtotal) > 0 &&
    (Number(sale.discountTotal) / Number(sale.subtotal)) * 100 >=
      Number(config?.unusualDiscountPercent ?? 25)
  )
    await upsert(
      "discount:" + sale.id,
      sale.id,
      unusualDiscountMessage(sale.number),
    );
  const day = businessDate(sale.createdAt);
  const count = await tx.sale.count({
    where: {
      branchId: sale.branchId,
      sellerId: sale.sellerId,
      status: "completed",
      discountTotal: { gt: 0 },
      createdAt: {
        gte: new Date(day + "T00:00:00-04:00"),
        lte: new Date(day + "T23:59:59.999-04:00"),
      },
    },
  });
  if (count >= Number(config?.unusualDiscountCount ?? 10)) {
    const key = "discount-count:" + sale.sellerId + ":" + day;
    const existing = await tx.alert.findUnique({ where: { key } });
    const message = discountCountMessage(count);
    // Un aviso que una persona ya revisó no se reabre con cada venta nueva;
    // sólo cuando el conteo cambia (igual que la evaluación periódica).
    if (!existing || existing.message !== message)
      await tx.alert.upsert({
        where: { key },
        create: {
          key,
          type: "unusual_discount",
          severity: "medium",
          entityId: sale.sellerId,
          branchId: sale.branchId,
          message,
        },
        update: { message, status: "new" },
      });
  }
}
/** Mensaje de la alerta de diferencia de caja (cierre y evaluación). */
export const cashDifferenceMessage = (s: {
  differenceCash: unknown;
  differenceCard: unknown;
  differenceTransfer: unknown;
}) =>
  `Diferencias de caja: efectivo RD$ ${s.differenceCash ?? 0}, tarjeta RD$ ${s.differenceCard ?? 0}, transferencia RD$ ${s.differenceTransfer ?? 0}`;

export function alertForActor<T extends { type?: string; message?: string }>(
  alert: T,
  actor: Actor,
): T {
  if (alert.type === "cash_difference" && !canViewCashExpected(actor))
    return { ...alert, message: CASH_DIFFERENCE_PRIVATE_MESSAGE };
  // Decisión 4: costo y margen solo para quien ve ganancias (profit:read).
  if (
    alert.type === "low_margin_discount" &&
    !can(actor.permissions, "profit:read")
  ) {
    const head =
      /^Descuento por debajo del margen mínimo \(\d+ %\): factura \S+ de .+?\. /.exec(
        alert.message ?? "",
      )?.[0];
    return {
      ...alert,
      message:
        (head ?? "Descuento por debajo del margen mínimo. ") +
        "El detalle lo ve quien revisa ganancias.",
    };
  }
  return alert;
}

/** Una evaluación se reutiliza este tiempo si ninguna escritura la invalidó. */
export const ALERT_EVALUATION_TTL_MS = 60_000;
/** Filas por sentencia al leer y escribir alertas en lote. */
const ALERT_BATCH = 1000;

type AlertEvent = {
  key: string;
  type: string;
  severity: string;
  entityId: string;
  message: string;
  branchId: string;
};
type StoredAlert = Pick<
  AlertEvent,
  "type" | "severity" | "entityId" | "message"
> & { status: string };
type AlertWrite = { event: AlertEvent; status: string; create: boolean };
type Evaluation = { generation: number; at: number; candidates: any[] };

/**
 * B8 (auditoría 05 v2): el aviso nombra la variante (talla, color…) y su SKU,
 * no sólo el producto: «Camiseta (M / Rojo · SKU CAM-M-R)». Dos variantes del
 * mismo producto dejan de producir dos avisos idénticos.
 */
export function variantLabel(
  name: string,
  variant: { sku?: string | null; attributes?: unknown },
) {
  const attributes =
    variant.attributes && typeof variant.attributes === "object"
      ? Object.values(variant.attributes as Record<string, unknown>)
          .map((value) => String(value ?? "").trim())
          .filter(Boolean)
      : [];
  const detail = [
    attributes.join(" / "),
    variant.sku ? "SKU " + variant.sku : "",
  ]
    .filter(Boolean)
    .join(" · ");
  return detail ? `${name} (${detail})` : name;
}

// Sólo las columnas que usan las reglas: memoria acotada.
const VARIANT_SELECT = {
  id: true,
  productId: true,
  sku: true,
  attributes: true,
  stock: true,
  costAvg: true,
  price: true,
  createdAt: true,
  product: {
    select: {
      name: true,
      minStock: true,
      maxStock: true,
      taxRate: true,
      imageUrl: true,
      category: { select: { name: true } },
    },
  },
  lots: {
    where: { qty: { gt: 0 } },
    select: { id: true, lotNumber: true, expiryDate: true },
  },
} satisfies Prisma.VariantSelect;
/** Variantes por consulta: Prisma carga los lotes con un `IN (ids)` y, pasado
 * 32 767 ids, PostgreSQL rechaza la sentencia (500 con ~33 000 variantes). */
const VARIANT_PAGE = 5000;

const chunks = <T>(items: T[], size = ALERT_BATCH) =>
  Array.from({ length: Math.ceil(items.length / size) }, (_, i) =>
    items.slice(i * size, (i + 1) * size),
  );
// Hora UTC sin zona, como guarda Prisma las columnas timestamp(3).
const sqlTimestamp = (at: Date) =>
  at.toISOString().replace("T", " ").replace("Z", "");

@Injectable()
export class AlertEngine {
  private timer: ReturnType<typeof setInterval> | undefined;
  /** Sube con cada escritura de la API: la evaluación guardada queda vieja. */
  generation = 0;
  private now = () => Date.now();
  private results = new Map<string, Evaluation>();
  private running:
    | (Omit<Evaluation, "candidates"> & {
        branchId: string;
        promise: Promise<any[]>;
      })
    | undefined;
  constructor(@Inject(Database) private db: Database) {}
  onModuleInit() {
    // En el producto no existe una empresa implícita para el trabajo periódico.
    if (process.env.PRODUCT_TENANCY === "required") return;
    this.timer = setInterval(
      () =>
        this.evaluate("main", { fresh: true }).catch((error) =>
          console.error(
            "[alertas] falló la evaluación diaria:",
            safeErrorSummary(error),
          ),
        ),
      24 * 3600000,
    );
    this.timer.unref();
  }
  onModuleDestroy() {
    if (this.timer) clearInterval(this.timer);
  }
  /** Una escritura (venta, ajuste, gasto, ajustes…) cambió los datos. */
  invalidate() {
    this.generation++;
  }
  /**
   * Candidatos de liquidación, con las alertas ya escritas en la tabla Alert.
   * - Las peticiones simultáneas comparten una evaluación y nunca corren dos
   *   a la vez (las que llegan durante una evaluación vieja esperan a que
   *   termine y comparten la siguiente).
   * - Sin escrituras desde la última evaluación y con menos de 60 s, responde
   *   con ella sin recalcular.
   * - Con una escritura pendiente espera una evaluación que la incluya, para
   *   que una venta o un ajuste se vean en el siguiente GET.
   * - Pasados los 60 s sin escrituras (sólo cambió la hora) responde con la
   *   anterior y recalcula en segundo plano.
   * - `fresh` exige una evaluación que empiece después de la llamada.
   */
  async evaluate(
    branchId = "main",
    options: { fresh?: boolean } = {},
  ): Promise<any[]> {
    const key = `${currentTenantId()}:${branchId}`;
    const wanted = this.generation;
    const requestedAt = this.now();
    for (;;) {
      const running = this.running;
      const cached = this.results.get(key);
      if (!options.fresh && cached && cached.generation >= wanted) {
        if (!running && this.now() - cached.at >= ALERT_EVALUATION_TTL_MS)
          this.start(branchId, key).catch((error) => {
            // Reintenta en el próximo período, no en cada petición.
            cached.at = this.now();
            console.error(
              "[alertas] falló la evaluación:",
              safeErrorSummary(error),
            );
          });
        return cached.candidates;
      }
      if (
        running?.branchId === key &&
        running.generation >= wanted &&
        (!options.fresh || running.at >= requestedAt)
      )
        return running.promise;
      if (!running) return this.start(branchId, key);
      await running.promise.catch(() => undefined);
    }
  }
  private start(branchId: string, key: string) {
    const generation = this.generation;
    const at = this.now();
    const promise: Promise<any[]> = this.compute(branchId)
      .then((candidates) => {
        this.results.set(key, { generation, at, candidates });
        return candidates;
      })
      .finally(() => {
        if (this.running?.promise === promise) this.running = undefined;
      });
    this.running = { branchId: key, generation, at, promise };
    return promise;
  }
  private async loadVariants(branchId: string) {
    const all: Prisma.VariantGetPayload<{ select: typeof VARIANT_SELECT }>[] =
      [];
    for (;;) {
      const page = await this.db.variant.findMany({
        where: {
          branchId,
          active: true,
          product: { active: true },
        },
        select: VARIANT_SELECT,
        orderBy: { id: "asc" },
        take: VARIANT_PAGE,
        ...(all.length
          ? { cursor: { id: all[all.length - 1].id }, skip: 1 }
          : {}),
      });
      all.push(...page);
      if (page.length < VARIANT_PAGE) return all;
    }
  }
  private async compute(branchId: string) {
    const today = businessDate();
    const todayStart = new Date(today + "T00:00:00-04:00");
    const todayEnd = new Date(today + "T23:59:59.999-04:00");
    const monthStart = new Date(today.slice(0, 8) + "01T00:00:00-04:00");
    const lastMonthStart = new Date(monthStart);
    lastMonthStart.setUTCMonth(lastMonthStart.getUTCMonth() - 1);
    const baselineStart = new Date(lastMonthStart);
    baselineStart.setUTCMonth(baselineStart.getUTCMonth() - 3);
    const [variants, settings, sales, expenses, rules, cash, discounted] =
      await Promise.all([
        this.loadVariants(branchId),
        this.db.settings.findUnique({ where: tenantUnique("id", branchId) }),
        // Una sola pasada agregada en SQL por variante: última venta y ventas
        // del mes pasado y de los tres anteriores (antes, tres consultas).
        // Fechas como texto UTC: la columna es timestamp sin zona.
        this.db.$queryRaw<
          {
            variantId: string;
            last: Date;
            recent: Prisma.Decimal | null;
            prior: Prisma.Decimal | null;
          }[]
        >`SELECT i."variantId",MAX(s."createdAt") AS last,
            SUM(i."lineTotal") FILTER (WHERE s."createdAt" >= ${sqlTimestamp(lastMonthStart)}::timestamp AND s."createdAt" < ${sqlTimestamp(monthStart)}::timestamp) AS recent,
            SUM(i."lineTotal") FILTER (WHERE s."createdAt" >= ${sqlTimestamp(baselineStart)}::timestamp AND s."createdAt" < ${sqlTimestamp(lastMonthStart)}::timestamp) AS prior
          FROM "SaleItem" i JOIN "Sale" s ON s.id=i."saleId" WHERE s."branchId"=${branchId} AND s.status='completed' GROUP BY i."variantId"`,
        this.db.expense.findMany({
          where: {
            branchId,
            voided: false,
            date: {
              gte: new Date(businessDate().slice(0, 8) + "01T00:00:00-04:00"),
            },
          },
          select: {
            categoryId: true,
            amount: true,
            category: { select: { name: true, monthlyBudget: true } },
          },
        }),
        this.db.alertRule.findMany({ select: { type: true, active: true } }),
        this.db.cashSession.findMany({
          where: { branchId, closedAt: { not: null } },
          take: 30,
          orderBy: { closedAt: "desc" },
        }),
        this.db.sale.findMany({
          where: {
            branchId,
            status: "completed",
            createdAt: { gte: todayStart, lte: todayEnd },
            discountTotal: { gt: 0 },
          },
          select: {
            id: true,
            number: true,
            sellerId: true,
            subtotal: true,
            discountTotal: true,
          },
        }),
      ]);
    const config = settings?.data as any;
    const events: AlertEvent[] = [];
    const candidates: any[] = [];
    // Búsquedas por Map: con miles de variantes `.find` crecía al cuadrado.
    const ruleActive = new Map<string, boolean>();
    for (const r of rules)
      if (!ruleActive.has(r.type)) ruleActive.set(r.type, r.active);
    const salesByVariant = new Map(sales.map((row) => [row.variantId, row]));
    const enabled = (type: string) => ruleActive.get(type) !== false;
    const label = (v: {
      sku: string;
      attributes: unknown;
      product: { name: string };
    }) => variantLabel(v.product.name, v);
    const add = (
      key: string,
      type: string,
      severity: string,
      entityId: string,
      message: string,
    ) => {
      if (enabled(type))
        events.push({ key, type, severity, entityId, message, branchId });
    };
    // PC-13: avisos de los rangos declarados. Con ncfMode «sequences» la venta
    // avanza el próximo número (takeNcf); aquí sólo se lee.
    let keepNcfOpen = false;
    if (process.env.PRODUCT_TENANCY === "required") {
      const [tenant, sequences] = await Promise.all([
        this.db.$queryRaw<{ timeZone: string }[]>`
          SELECT "timeZone" FROM "Tenant" WHERE id = ${currentTenantId()}::uuid`,
        this.db.ncfSequence.findMany({ where: { active: true } }),
      ]);
      // Si no conocemos la zona horaria de esta empresa, no fingimos una
      // fecha fiscal: omitimos el aviso hasta corregir la configuración.
      const todayForTenant = tenant[0]?.timeZone ? ncfTenantToday(tenant[0].timeZone) : null;
      // Sin fecha fiscal no hay eventos: tampoco cerramos los avisos abiertos.
      keepNcfOpen = !todayForTenant;
      if (todayForTenant) {
        for (const sequence of sequences)
          for (const warning of ncfSequenceWarnings(sequence, todayForTenant))
            add(`ncf:${warning.kind}:${sequence.id}:${branchId}`, "ncf_sequence", "high",
              sequence.id, warning.message);
      }
    }
    for (const v of variants) {
      const stock = Number(v.stock),
        cost = Number(v.costAvg),
        last = salesByVariant.get(v.id)?.last ?? v.createdAt;
      const daysIdle = Math.floor((Date.now() - +new Date(last)) / 86400000);
      const lots = v.lots
        .filter((l) => l.expiryDate)
        .sort((a, b) => +a.expiryDate! - +b.expiryDate!);
      const daysToExpiry = lots[0]?.expiryDate
        ? expiryDays(lots[0].expiryDate)
        : null;
      if (stock <= Number(v.product.minStock))
        add(
          "stock:" + v.id,
          stock === 0 ? "out_of_stock" : "low_stock",
          stock === 0 ? "high" : "medium",
          v.id,
          `${label(v)}: ${stock} unidades disponibles.`,
        );
      if (stock > Number(v.product.maxStock))
        add(
          "overstock:" + v.id,
          "overstock",
          "medium",
          v.id,
          `${label(v)}: exceso de inventario.`,
        );
      if (stock > 0 && daysIdle >= (config?.idleDays ?? 60))
        add(
          "idle:" + v.id,
          "no_movement",
          "medium",
          v.id,
          `${label(v)}: ${daysIdle} días sin ventas.`,
        );
      for (const lot of lots) {
        const days = expiryDays(lot.expiryDate!);
        if (days <= (config?.expiryDays ?? 60))
          add(
            "expiry:" + lot.id,
            days < 0 ? "expired" : "expiring",
            days < 30 ? "high" : "medium",
            lot.id,
            `${label(v)} · ${lot.lotNumber}: ${days < 0 ? "vencido" : `vence en ${days} días`}.`,
          );
      }
      // Margen de la dueña: sin restar ITBIS (revisión 25-oct #8).
      const netMargin = margin(v.price, cost);
      if (netMargin < (config?.lowMargin ?? 15))
        add(
          "margin:" + v.id,
          "low_margin",
          "medium",
          v.id,
          `${label(v)}: revisa el margen de venta.`,
        );
      if (
        stock > 0 &&
        (daysIdle >= (config?.idleDays ?? 60) ||
          (daysToExpiry !== null &&
            daysToExpiry >= 0 &&
            daysToExpiry <= (config?.expiryDays ?? 60)))
      )
        candidates.push({
          variantId: v.id,
          productId: v.productId,
          name: v.product.name,
          sku: v.sku,
          imageUrl: v.product.imageUrl,
          category: v.product.category.name,
          stock,
          price: Number(v.price),
          cost,
          daysIdle,
          daysToExpiry,
          lot: lots[0]?.lotNumber,
          capital: money(d(stock).times(cost)),
          margin: netMargin,
          suggestedDiscount: Math.min(
            daysToExpiry !== null && daysToExpiry < 30 ? 25 : 15,
            clearanceDiscountLimit(Number(v.price), cost, Number(v.product.taxRate), config?.taxIncluded !== false),
          ),
          score: clearanceScore(daysIdle, daysToExpiry, stock, cost),
        });
    }
    const byCategory = new Map<string, any>();
    for (const e of expenses) {
      const value = byCategory.get(e.categoryId) || {
        category: e.category,
        total: d(0),
      };
      value.total = value.total.plus(e.amount);
      byCategory.set(e.categoryId, value);
    }
    for (const [id, e] of byCategory) {
      const budget = Number(e.category.monthlyBudget);
      if (budget > 0 && e.total.gte(budget * 0.8))
        add(
          "budget:" + id,
          "expense_budget",
          e.total.gte(budget) ? "high" : "medium",
          id,
          `${e.category.name}: ${money(e.total.div(budget).times(100))}% del presupuesto mensual.`,
        );
    }
    for (const s of cash) {
      // La misma regla y el mismo mensaje que el cierre (cash.ts): así una
      // alerta revisada no se reabre sólo porque cambió el texto.
      const difference = Math.max(
        Math.abs(
          Number(
            s.differenceCash ?? Number(s.countedCash) - Number(s.expectedCash),
          ),
        ),
        Math.abs(Number(s.differenceCard ?? 0)),
        Math.abs(Number(s.differenceTransfer ?? 0)),
      );
      if (difference > (config?.cashDifferenceLimit ?? 100))
        add(
          "cash:" + s.id,
          "cash_difference",
          "high",
          s.id,
          cashDifferenceMessage(s),
        );
    }
    const candidateByVariant = new Map<string, any>();
    for (const c of candidates)
      if (!candidateByVariant.has(c.variantId))
        candidateByVariant.set(c.variantId, c);
    for (const variant of variants) {
      const previous = Number(salesByVariant.get(variant.id)?.prior ?? 0) / 3;
      const latest = Number(salesByVariant.get(variant.id)?.recent ?? 0);
      if (
        previous > 0 &&
        latest <
          previous * (1 - Number(config?.lowSalesDropPercent ?? 50) / 100)
      ) {
        add(
          "low-sales:" + variant.id,
          "low_sales",
          "medium",
          variant.id,
          label(variant) +
            ": ventas del último mes por debajo del promedio de los tres meses anteriores. Candidato a oferta.",
        );
        const existing = candidateByVariant.get(variant.id);
        if (existing) existing.lowSales = true;
        else if (Number(variant.stock) > 0)
          candidates.push({
            variantId: variant.id,
            productId: variant.productId,
            imageUrl: variant.product.imageUrl,
            category: variant.product.category.name,
            margin: margin(variant.price, variant.costAvg),
            name: variant.product.name,
            sku: variant.sku,
            stock: Number(variant.stock),
            capital: money(d(variant.stock).times(variant.costAvg)),
            price: Number(variant.price),
            cost: Number(variant.costAvg),
            daysIdle: 0,
            daysToExpiry: null,
            lowSales: true,
            score: 0,
            suggestedDiscount: clearanceDiscountLimit(
              Number(variant.price),
              Number(variant.costAvg),
              Number(variant.product.taxRate),
              config?.taxIncluded !== false,
            ),
          });
      }
    }
    const counts = new Map<string, number>();
    for (const sale of discounted)
      counts.set(sale.sellerId, (counts.get(sale.sellerId) ?? 0) + 1);
    for (const [sellerId, count] of counts)
      if (count >= Number(config?.unusualDiscountCount ?? 10))
        add(
          "discount-count:" + sellerId + ":" + today,
          "unusual_discount",
          "medium",
          sellerId,
          discountCountMessage(count),
        );
    for (const sale of discounted)
      if (
        Number(sale.subtotal) > 0 &&
        (Number(sale.discountTotal) / Number(sale.subtotal)) * 100 >=
          Number(config?.unusualDiscountPercent ?? 25)
      )
        add(
          "discount:" + sale.id,
          "unusual_discount",
          "medium",
          sale.id,
          unusualDiscountMessage(sale.number),
        );
    for (const v of variants)
      if (Number(v.stock) < 0)
        add(
          "negative:" + v.id,
          "negative_stock",
          "high",
          v.id,
          label(v) + ": stock negativo. Revisa el inventario.",
        );
    // Resolver sólo reglas de estado (stock, vencimiento, margen…). Las de
    // hechos (MANUAL_ALERT_TYPES) permanecen hasta que una persona o su
    // propio flujo las cierre (M-1).
    await this.resolveStale(branchId, events, keepNcfOpen);
    const stored = await this.storedAlerts(events);
    const writes: AlertWrite[] = [];
    for (const event of events) {
      const existing = stored.get(event.key);
      if (
        existing &&
        existing.status !== "resolved" &&
        existing.message === event.message &&
        existing.severity === event.severity &&
        existing.type === event.type &&
        existing.entityId === event.entityId
      )
        continue;
      // Un hecho que una persona ya revisó no se reabre mientras no cambie.
      if (
        existing?.status === "resolved" &&
        MANUAL_ALERT_TYPES.includes(event.type) &&
        existing.message === event.message
      )
        continue;
      const status =
        existing?.status === "resolved" ? "new" : (existing?.status ?? "new");
      writes.push({ event, status, create: !existing });
      // Una clave repetida ve lo que dejó la anterior, como en serie.
      stored.set(event.key, { ...event, status });
    }
    await this.writeAlerts(writes);
    return candidates.sort((a, b) => b.score - a.score);
  }
  /**
   * Resuelve las alertas de estado que ya no se cumplen. Con decenas de miles
   * de eventos un `NOT IN (…)` de Prisma supera los 32 767 parámetros de
   * PostgreSQL (500 en GET /alerts con el inventario importado): las claves
   * viajan como UN arreglo.
   */
  private async resolveStale(
    branchId: string,
    events: AlertEvent[],
    keepNcfOpen = false,
  ) {
    const keys = [...new Set(events.map((e) => e.key))];
    await this.db.$executeRaw`
      UPDATE "Alert" SET "status" = 'resolved',
             "updatedAt" = (now() AT TIME ZONE 'UTC')
       WHERE "branchId" = ${branchId} AND "status" <> 'resolved'
         AND NOT ("type" = ANY(${MANUAL_ALERT_TYPES}::text[]))
         AND NOT (${keepNcfOpen}::boolean AND "type" = 'ncf_sequence')
         AND NOT ("key" = ANY(${keys}::text[]))`;
  }
  /** Estado guardado de las claves evaluadas, en lecturas de 1 000. */
  private async storedAlerts(events: AlertEvent[]) {
    const stored = new Map<string, StoredAlert>();
    const keys = [...new Set(events.map((e) => e.key))];
    for (const chunk of chunks(keys))
      for (const row of await this.db.alert.findMany({
        where: { key: { in: chunk } },
        select: {
          key: true,
          type: true,
          severity: true,
          entityId: true,
          message: true,
          status: true,
        },
      }))
        stored.set(row.key, row);
    return stored;
  }
  /**
   * Crea y actualiza en lote, en una transacción corta y con un candado para
   * que dos procesos no escriban a la vez. Cada alerta conserva una marca de
   * tiempo creciente en el orden de evaluación, como cuando se escribían de una
   * en una: el GET ordena por updatedAt.
   */
  private async writeAlerts(writes: AlertWrite[]) {
    if (!writes.length) return;
    const start = Date.now();
    const rows = writes.map((write, i) => ({
      ...write,
      id: randomUUID(),
      at: new Date(start + i),
    }));
    const creates = rows.filter((row) => row.create);
    const updates = rows.filter((row) => !row.create);
    await this.db.$transaction(
      async (tx) => {
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${tenantLock("fitstore:alert-engine")}))`;
        for (const chunk of chunks(creates)) {
          const { count } = await tx.alert.createMany({
            data: chunk.map(({ event, status, id, at }) => ({
              ...event,
              id,
              status,
              createdAt: at,
              updatedAt: at,
            })),
            skipDuplicates: true,
          });
          if (count === chunk.length) continue;
          // Otra parte de la API creó la clave entre la lectura y esta
          // escritura: como hacía el upsert, se actualiza.
          const ours = new Set<string>(chunk.map((row) => row.id));
          const byKey = new Map(chunk.map((row) => [row.event.key, row]));
          for (const row of await tx.alert.findMany({
            where: { key: { in: [...byKey.keys()] } },
            select: { id: true, key: true },
          }))
            if (!ours.has(row.id)) updates.push(byKey.get(row.key)!);
        }
        for (const chunk of chunks(updates)) {
          const column = (pick: (row: (typeof chunk)[number]) => string) =>
            chunk.map(pick);
          await tx.$executeRaw`
            UPDATE "Alert" AS a
               SET "type" = v."type", "severity" = v."severity",
                   "entityId" = v."entityId", "message" = v."message",
                   "branchId" = v."branchId", "status" = v."status",
                   "updatedAt" = v."at"
              FROM unnest(
                ${column((r) => r.event.key)}::text[],
                ${column((r) => r.event.type)}::text[],
                ${column((r) => r.event.severity)}::text[],
                ${column((r) => r.event.entityId)}::text[],
                ${column((r) => r.event.message)}::text[],
                ${column((r) => r.event.branchId)}::text[],
                ${column((r) => r.status)}::text[],
                ${column((r) => sqlTimestamp(r.at))}::timestamp(3)[]
              ) AS v("key", "type", "severity", "entityId", "message", "branchId", "status", "at")
             WHERE a."key" = v."key"`;
        }
      },
      { maxWait: 10_000, timeout: 60_000 },
    );
  }
}

const SESSION_CONTROLLERS = new Set(["AuthController", "RealtimeController"]);
/**
 * Toda escritura de la API (venta, devolución, ajuste, recepción, gasto,
 * ajustes, reglas, estado de una alerta…) invalida la evaluación guardada, así
 * el siguiente GET /alerts la incluye. Las de sesión y equipos no tocan datos
 * que use el motor; POST /alerts/evaluate ya evalúa.
 */
@Injectable()
export class AlertCacheInterceptor implements NestInterceptor {
  constructor(@Inject(AlertEngine) private engine: AlertEngine) {}
  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    if (context.getType() !== "http") return next.handle();
    const method = String(
      context.switchToHttp().getRequest()?.method ?? "GET",
    ).toUpperCase();
    const controller = context.getClass().name;
    if (
      ["GET", "HEAD", "OPTIONS"].includes(method) ||
      SESSION_CONTROLLERS.has(controller) ||
      (controller === "AlertsController" &&
        context.getHandler().name === "evaluate")
    )
      return next.handle();
    // Al terminar (bien o con error): una escritura parcial también cuenta.
    return next.handle().pipe(finalize(() => this.engine.invalidate()));
  }
}
// Cuerpo de PUT /alert-rules. El tope de 100 reglas da holgura: hay un puñado de tipos.
export const alertRulesBody = z.object({
  rules: z
    .array(
      z.object({
        type: z.string(),
        active: z.boolean(),
        threshold: z.record(z.number()),
      }),
    )
    .max(100),
});

@Controller()
export class AlertsController {
  constructor(
    @Inject(Database) private db: Database,
    @Inject(AlertEngine) private engine: AlertEngine,
  ) {}
  /**
   * Lista paginada: `limit` (1-500, 200 por defecto) y `cursor` (el valor de la
   * cabecera `X-Next-Cursor` de la página anterior). Orden estable: más
   * reciente primero, con el id como desempate. Usa el índice
   * (branchId, status, updatedAt); con decenas de miles de filas no ordena ni
   * lee más de una página.
   */
  @Get("alerts") @Permit("alerts:write") async alerts(
    @CurrentUser() actor: Actor,
    @Query() query: any,
    @Res({ passthrough: true }) res?: Response,
  ) {
    const filter = parse(
      z.object({
        status: z.enum(["new", "seen", "resolved", "all"]).default("all"),
        type: z.string().max(80).optional(),
        entityId: z.string().max(100).optional(),
        limit: z.coerce.number().int().min(1).max(500).default(200),
        cursor: uuid.optional(),
        // IA-04: el asistente solo lee; no recalcula ni escribe alertas.
        soloLectura: z.literal("1").optional(),
      }),
      query,
    );
    if (!filter.soloLectura) await this.engine.evaluate(actor.branchId);
    const rows = await this.db.alert.findMany({
      where: {
        branchId: actor.branchId,
        ...(filter.status !== "all" ? { status: filter.status } : {}),
        ...(filter.type ? { type: filter.type } : {}),
        ...(filter.entityId ? { entityId: filter.entityId } : {}),
        ...(!can(actor.permissions, "*")
          ? { AND: [{ type: { notIn: ADMIN_ONLY_ALERT_TYPES } }] }
          : {}),
      },
      orderBy: [{ updatedAt: "desc" }, { createdAt: "desc" }, { id: "desc" }],
      take: filter.limit + 1,
      ...(filter.cursor ? { cursor: { id: filter.cursor }, skip: 1 } : {}),
    });
    const more = rows.length > filter.limit;
    if (more) rows.pop();
    if (res && more) res.setHeader("X-Next-Cursor", rows[rows.length - 1].id);
    return rows.map((row) => alertForActor(row, actor));
  }
  @Patch("alerts/:id") @Permit("alerts:write") async state(
    @Param("id") id: string,
    @Body() body: unknown,
    @CurrentUser() actor: Actor,
  ) {
    const data = parse(
      z.object({ status: z.enum(["new", "seen", "resolved"]) }),
      body,
    );
    const found = await this.db.alert.findFirstOrThrow({
      where: {
        id: parse(uuid, id),
        branchId: actor.branchId,
        ...(!can(actor.permissions, "*")
          ? { type: { notIn: ADMIN_ONLY_ALERT_TYPES } }
          : {}),
      },
    });
    if (found.type === "sale_void_request")
      conflict(
        "Este aviso se resuelve al aprobar, rechazar o cancelar la solicitud.",
      );
    await audit(this.db, actor, "state", "alert", id, undefined, data);
    return alertForActor(
      await this.db.alert.update({ where: { id }, data }),
      actor,
    );
  }
  @Get("promotions/clearance-candidates")
  @Permit("promotions:write")
  candidates(@CurrentUser() actor: Actor) {
    return this.engine.evaluate(actor.branchId);
  }
  @Get("alert-rules") @Permit("*") rules() {
    return this.db.alertRule.findMany();
  }
  @Put("alert-rules") @Permit("*") async setRules(
    @Body() body: unknown,
    @CurrentUser() actor: Actor,
  ) {
    const data = parse(alertRulesBody, body);
    for (const rule of data.rules)
      await this.db.alertRule.upsert({
        where: tenantUnique("type", rule.type),
        create: rule,
        update: rule,
      });
    await audit(this.db, actor, "rules", "alert-rule", "all", undefined, data);
    return { ok: true };
  }
  @Post("alerts/evaluate") @Permit("alerts:write") evaluate(
    @CurrentUser() actor: Actor,
  ) {
    return this.engine.evaluate(actor.branchId, { fresh: true });
  }
}
