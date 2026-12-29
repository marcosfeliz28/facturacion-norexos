import { currentTenantId, defaultCourier, ownerWord, productMode, tenantUnique } from "./tenant-context";
import { branchDocumentNumber } from "./branches";
import {
  Body,
  Controller,
  Get,
  Header,
  HttpCode,
  Inject,
  Param,
  Post,
  Query,
  Res,
  UploadedFile,
  UseInterceptors,
} from "@nestjs/common";
import { FileInterceptor } from "@nestjs/platform-express";
import { Prisma } from "@prisma/client";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { newObjectKey, parsePaymentObjectReference, paymentObjectReference, tenantObjectStore } from "./tenant-object-store";
import { claimReservedObject, discardReservedObject, reserveTenantObject } from "./tenant-object-deletion";
import { allocateCredit } from "./credit-allocation";
import {
  expired,
  isWalkInCustomer,
  BUSINESS_TIME_ZONE,
  SaleInput,
  saleSchema,
  lineTotals,
  clearanceDiscountLimit,
  paymentTotals,
  usdToDop,
  largeForeignPayment,
  largeForeignMessage,
  money,
  formatMoney,
  formatAmount,
  d,
  can,
  z,
  stockQty,
  derivedStockQty,
  returnShares,
  allocationCost,
  returnedAt,
  replayReturns,
  moneyAmount,
  quantity,
  receivableNeedsApproval,
  RECEIVABLE_SHIFT_LIMIT,
  businessDate,
  daysSince,
  isService,
} from "@fitstore/shared";
import {
  Actor,
  CurrentUser,
  Database,
  Permit,
  RequireTerminal,
  parse,
  uuid,
  reason,
  audit,
  safe,
  bad,
  conflict,
  denied,
  editableSale,
  json,
  safeErrorMessage,
  isUnexpectedError,
  OfflineSaleDiscardedError,
  fieldLabel,
  imageType,
  lockActiveCustomer,
  canViewCustomerPii,
  customerForActor,
  maskTail,
  RECEIVABLE_PAYMENT,
  isReceivableSalePayment,
  assertWholeUnits,
  canViewCashExpected,
} from "./common";
import { lockVariant, takeStock, stockChange, promotionCostFloor, kitCostOf } from "./inventory";
import { takeNcf } from "./ncf-sequences";
import { captureApiException } from "./monitoring";
import { safeErrorSummary } from "./safe-log";
import {
  databaseUnavailable,
  isDatabaseDown,
  isTransientDbError,
  moneyDb,
} from "./database-errors";

const TRANSIENT_SYNC_MESSAGE =
  "El servidor está ocupado. La venta sigue guardada en este equipo y se reintentará sola.";
/**
 * N8 (auditoría 05 v2): lo que la caja intentó vender, guardado con el
 * conflicto. Si se borran los datos del navegador antes de que gerencia la
 * descarte, el servidor sabe qué artículos y pagos eran. Sólo campos
 * conocidos y acotados; nunca referencias de pago ni notas libres.
 */
function offlineSaleEvidence(attempted: any) {
  const number = (value: unknown) =>
    Number.isFinite(Number(value)) ? money(Number(value)) : null;
  return {
    capturedAt:
      typeof attempted?.capturedAt === "string"
        ? attempted.capturedAt.slice(0, 40)
        : null,
    customerId:
      typeof attempted?.customerId === "string"
        ? attempted.customerId.slice(0, 40)
        : null,
    items: (Array.isArray(attempted?.items) ? attempted.items : [])
      .slice(0, 200)
      .map((item: any) => ({
        variantId: String(item?.variantId ?? "").slice(0, 40),
        qty: Number.isFinite(Number(item?.qty)) ? Number(item.qty) : null,
        discountPercent: number(item?.discountPercent),
      })),
    payments: (Array.isArray(attempted?.payments) ? attempted.payments : [])
      .slice(0, 20)
      .map((payment: any) => ({
        method: String(payment?.method ?? "").slice(0, 20),
        amount: number(payment?.amount),
        ...(payment?.currency === "USD" ? { currency: "USD" } : {}),
      })),
  };
}

// D3 (21-dic): comisión de tarjeta vigente cuando se hizo el cobro. No se guarda
// en la venta; sale del primer cambio de Ajustes posterior, que conserva el
// valor anterior. Sin cambios posteriores, rige el de hoy.
async function cardFeePercentAt(tx: any, actor: Actor, at: Date, config: any) {
  const next = await tx.auditLog.findFirst({
    where: {
      action: "settings",
      entity: "settings",
      entityId: actor.branchId,
      branchId: actor.branchId,
      createdAt: { gt: at },
    },
    orderBy: { createdAt: "asc" },
    select: { before: true },
  });
  return Number((next ? next.before : config)?.cardFeePercent ?? 2.5);
}

// D3 (Marcos, 21-dic): la foto de una transferencia que pasa a otro medio sale
// del pago, pero se conserva y solo se ve desde la bitácora. Desde el 26-dic
// también la que se reemplaza por otra foto. Va antes de
// cambiar el pago: así el disparador de la base no manda el archivo a borrar.
async function keepProof(tx: any, actor: Actor, payment: any): Promise<string[]> {
  if (!payment.proofUrl) return [];
  const row = await tx.paymentProofEvidence.create({
    data: {
      tenantId: currentTenantId(),
      branchId: actor.branchId,
      saleId: payment.saleId,
      paymentId: payment.id,
      proofUrl: payment.proofUrl,
    },
    select: { id: true },
  });
  return [row.id];
}
const METHOD_WORD: Record<string, string> = {
  cash: "efectivo",
  card: "tarjeta",
  transfer: "transferencia",
  cod: "contraentrega",
  credit: "crédito",
};

// Foto de evidencia de un cobro: hasta 2 MB.
const PROOF_MAX_BYTES = 2 * 1024 * 1024;
const paymentSummary = (payment: any) => {
  const { proofUrl, ...summary } = payment;
  const match = /^data:([^;,]+);base64,(.*)$/s.exec(proofUrl ?? "");
  const object = parsePaymentObjectReference(proofUrl);
  return {
    ...summary,
    hasProof: !!proofUrl,
    proofContentType: object?.mime ?? match?.[1] ?? null,
    proofBytes: object?.bytes ?? (match?.[2]
      ? Math.floor((match[2].length * 3) / 4) -
        (match[2].endsWith("==") ? 2 : match[2].endsWith("=") ? 1 : 0)
      : 0),
  };
};

// B-01 (caja ciega): bandera APAGADA por defecto (decisión de la dueña). Con
// NEXORA_VENTAS_CAJA_CIEGA=1, quien no ve el esperado de caja y tiene caja
// abierta no recibe importes de las ventas de esa caja: con la apertura podría
// reconstruir el efectivo. receipt.pdf también va sin importes en ese alcance.
export const blindSalesEnabled = () =>
  process.env.NEXORA_VENTAS_CAJA_CIEGA === "1";
type BlindScope = { id: string; openedAt: Date } | null;
export async function blindSalesScope(
  db: any,
  actor: Actor,
): Promise<BlindScope> {
  if (!blindSalesEnabled() || canViewCashExpected(actor)) return null;
  return db.cashSession.findFirst({
    where: { branchId: actor.branchId, userId: actor.id, closedAt: null },
    select: { id: true, openedAt: true },
  });
}
export const inBlindScope = (scope: BlindScope, sale: any) =>
  !!scope &&
  (sale.cashSessionId
    ? sale.cashSessionId === scope.id
    : new Date(sale.createdAt) >= scope.openedAt);
const nulled = (row: any, keys: string[]) =>
  Object.fromEntries(
    Object.entries(row).map(([k, v]) => [k, keys.includes(k) ? null : v]),
  );
export const hideSaleAmounts = (dto: any) => ({
  ...nulled(dto, [
    "subtotal",
    "discountTotal",
    "taxTotal",
    "total",
    "creditBalance",
  ]),
  items: dto.items.map((i: any) =>
    nulled(i, ["unitPrice", "discount", "tax", "lineTotal", "unitCost"]),
  ),
  payments: [],
  returns: dto.returns.map((r: any) =>
    nulled(r, ["total", "taxTotal", "refundAmount", "refundMethod"]),
  ),
  hiddenUntilClose: true,
});

// `/sales` alimenta el historial operativo, no es una representación directa
// de Prisma. Mantener una lista blanca evita que una columna nueva de costos o
// un objeto JSON sensible aparezca automáticamente en la respuesta.
export function saleHistoryDto(sale: any, actor: Actor) {
  const showProfit = can(actor.permissions, "profit:read");
  const item = (row: any) => ({
    id: row.id,
    variantId: row.variantId,
    lotId: row.lotId,
    qty: row.qty,
    returnedQty: row.returnedQty,
    unitPrice: row.unitPrice,
    discount: row.discount,
    tax: row.tax,
    lineTotal: row.lineTotal,
    promotionName: row.promotionName ?? null,
    ...(showProfit ? { unitCost: row.unitCost } : {}),
    variant: row.variant
      ? {
          id: row.variant.id,
          productId: row.variant.productId,
          sku: row.variant.sku,
          barcode: row.variant.barcode,
          attributes: row.variant.attributes,
          product: row.variant.product
            ? { id: row.variant.product.id, name: row.variant.product.name }
            : null,
        }
      : null,
  });
  const payment = (row: any) => {
    const summary = paymentSummary(row);
    return {
      id: summary.id,
      createdAt: summary.createdAt,
      method: summary.method,
      amount: summary.amount,
      tendered: summary.tendered,
      change: summary.change,
      bank: summary.bank,
      reference: summary.reference,
      cardBrand: summary.cardBrand,
      cardLast4: summary.cardLast4,
      approvalCode: summary.approvalCode,
      cardType: summary.cardType,
      currency: summary.currency,
      amountUsd: summary.amountUsd,
      usdRate: summary.usdRate,
      status: summary.status,
      entryType: summary.entryType,
      hasProof: summary.hasProof,
      proofContentType: summary.proofContentType,
      proofBytes: summary.proofBytes,
      ...(showProfit ? { feeAmount: summary.feeAmount } : {}),
    };
  };
  const returned = (row: any) => ({
    id: row.id,
    number: row.number,
    reason: row.reason,
    total: row.total,
    taxTotal: row.taxTotal,
    refundAmount: row.refundAmount,
    refundMethod: row.refundMethod,
    createdAt: row.createdAt,
    ...(showProfit
      ? {
          costTotal: row.costTotal,
          wasteQty: row.wasteQty,
          wasteCostTotal: row.wasteCostTotal,
          items: row.items,
        }
      : {}),
  });
  return {
    id: sale.id,
    number: sale.number,
    status: sale.status,
    customerId: sale.customerId,
    customerName: sale.customer?.name ?? null,
    sellerId: sale.sellerId,
    cashSessionId: sale.cashSessionId,
    subtotal: sale.subtotal,
    discountTotal: sale.discountTotal,
    discountReason: sale.discountReason,
    discountRule: sale.discountRule,
    discountApprovedBy: sale.discountApprovedBy,
    discountApprovedName: sale.discountApprovedName,
    discountApprovedRole: sale.discountApprovedRole,
    taxTotal: sale.taxTotal,
    total: sale.total,
    ...(can(actor.permissions, "sale:manage")
      ? {
          courierFee: sale.courierFee,
          // Ventas viejas sin envío guardan «Addison» (valor por defecto de la
          // columna hasta el 25-oct, #10): sin envío no se muestra.
          courierName: Number(sale.courierFee) > 0 ? sale.courierName : null,
          courierPaidAt: sale.courierPaidAt,
        }
      : {}),
    creditBalance: sale.creditBalance,
    creditDueDate: sale.creditDueDate,
    ncf: sale.ncf,
    ncfType: sale.ncfType,
    // SEC-05: el historial de la caja no vuelve a mostrar el RNC del
    // receptor fiscal; gerencia lo ve completo para emitir el comprobante.
    recipientLegalId: canViewCustomerPii(actor)
      ? sale.recipientLegalId
      : maskTail(sale.recipientLegalId),
    fiscalStatus: sale.fiscalStatus,
    notes: sale.notes,
    voidedReason: sale.voidedReason,
    voidedBy: sale.voidedBy,
    createdAt: sale.createdAt,
    updatedAt: sale.updatedAt,
    items: (sale.items ?? []).map(item),
    payments: (sale.payments ?? []).map(payment),
    returns: (sale.returns ?? []).map(returned),
    voidRequest: sale.voidRequests?.[0]
      ? {
          id: sale.voidRequests[0].id,
          status: sale.voidRequests[0].status,
          requestedAt: sale.voidRequests[0].requestedAt,
          resolutionNote: sale.voidRequests[0].resolutionNote,
        }
      : null,
    ...(showProfit ? { costTotal: sale.costTotal } : {}),
  };
}
import PDFDocument from "pdfkit";
import type { Response } from "express";

// Frontera HISTÓRICA fija (no «ahora»): las ventas offline capturadas antes de
// este instante pudieron quedar en la cola del navegador antes de que el motivo
// del descuento fuera obligatorio. Con el plazo offline de 48 h deja de aplicar
// sola; es un parámetro de normalizeLegacyOfflineDiscount para poder probarla
// sin depender del reloj.
export const LEGACY_OFFLINE_DISCOUNT_CUTOFF = Date.parse(
  "2026-10-09T04:00:00.000Z",
);
export function normalizeLegacyOfflineDiscount(
  input: SaleInput,
  offline: boolean,
  requestsDiscount: boolean,
  cutoff = LEGACY_OFFLINE_DISCOUNT_CUTOFF,
) {
  const capturedAt = input.capturedAt ? Date.parse(input.capturedAt) : NaN;
  if (
    !requestsDiscount ||
    input.discountReason ||
    !offline ||
    !Number.isFinite(capturedAt) ||
    capturedAt > cutoff
  )
    return input;
  return {
    ...input,
    discountReason: "Venta offline heredada (sin motivo registrado)",
  };
}

// M-3: la alerta de una transferencia sin verificar se cierra al verificarla
// o rechazarla.
async function resolveTransferAlert(tx: any, paymentId: string) {
  await tx.alert.updateMany({
    where: { key: "transfer:" + paymentId, status: { not: "resolved" } },
    data: { status: "resolved" },
  });
}

// Deuda abierta de un cliente en la sucursal: saldo por cobrar de sus ventas
// completadas (crédito, contraentrega o transferencia rechazada).
export async function customerOpenDebt(
  db: any,
  branchId: string,
  customerId: string,
) {
  const debt = await db.sale.aggregate({
    where: {
      customerId,
      branchId,
      status: "completed",
      creditBalance: { gt: 0 },
    },
    _sum: { creditBalance: true },
  });
  return money(debt._sum.creditBalance ?? 0);
}

// N-2: lo que esta persona ya dejó por cobrar (crédito y contraentrega) en el
// turno de esta caja o en el día de negocio, de cualquier cliente. Se cuenta
// lo originado, no el saldo: un abono no libera el tope.
export async function sellerShiftReceivable(
  db: any,
  actor: Actor,
  cashSessionId: string,
) {
  const dayStart = new Date(businessDate() + "T00:00:00-04:00");
  const total = await db.payment.aggregate({
    where: {
      method: { in: ["credit", "cod"] },
      entryType: "sale",
      sale: {
        branchId: actor.branchId,
        sellerId: actor.id,
        status: "completed",
        OR: [{ cashSessionId }, { createdAt: { gte: dayStart } }],
      },
    },
    _sum: { amount: true },
  });
  return money(total._sum.amount ?? 0);
}

// Estado del crédito: cuando el saldo llega a cero por cobros, queda cerrado
// con quién y cuándo (bitácora «credit_closed»).
async function settleCredit(tx: any, actor: Actor, saleId: string) {
  const sale = await tx.sale.findUniqueOrThrow({
    where: { id: saleId },
    select: { number: true, creditBalance: true, creditClosedAt: true },
  });
  if (d(sale.creditBalance).gt(0) || sale.creditClosedAt) return;
  await tx.sale.update({
    where: { id: saleId },
    data: { creditClosedAt: new Date(), creditClosedById: actor.id },
  });
  await audit(tx, actor, "credit_closed", "sale", saleId, undefined, {
    number: sale.number,
    closedBy: actor.id,
  });
}

// Una venta pendiente se mantiene como una sola cuenta por cobrar hasta que
// un administrador confirma todos sus abonos.
async function refreshReceivableAlert(
  tx: any,
  saleId: string,
  branchId: string,
) {
  const sale = await tx.sale.findFirst({
    where: { id: saleId, branchId },
    select: {
      id: true,
      number: true,
      status: true,
      customerId: true,
      creditBalance: true,
    },
  });
  if (!sale) return;
  const key = "receivable:" + sale.id;
  const balance = Number(sale.creditBalance);
  if (sale.status !== "completed" || balance <= 0) {
    await tx.alert.updateMany({
      where: { key, status: { not: "resolved" } },
      data: { status: "resolved" },
    });
    return;
  }
  const customer = sale.customerId
    ? await tx.customer.findUnique({
        where: { id: sale.customerId },
        select: { name: true },
      })
    : null;
  const message =
    `Crédito / contraentrega ${sale.number} · ` +
    `${customer?.name ?? "cliente sin identificar"} · ` +
    `saldo pendiente RD$ ${balance.toFixed(2)}.`;
  await tx.alert.upsert({
    where: { key },
    create: {
      key,
      type: "receivable",
      severity: "high",
      entityId: sale.id,
      message,
      branchId,
    },
    update: { message, severity: "high", status: "new" },
  });
}

// Una caja abierta pertenece a un usuario y a un equipo. El dinero (ventas,
// abonos, movimientos) sólo se registra desde el equipo donde está la caja;
// cerrar y arquear se permite desde cualquier equipo del dueño, y un gerente
// puede actuar sobre la caja de otro usuario desde su propio equipo.
// Efectivo neto cobrado al vender (los abonos van aparte).
function cashCollected(
  payments: { method: string; entryType: string; amount: unknown }[],
) {
  return money(
    payments
      .filter((p) => p.method === "cash" && p.entryType !== "installment")
      .reduce((sum, p) => sum.plus(p.amount as any), d(0)),
  );
}
// Un cobro cuenta en el esperado de su caja con el mismo filtro que
// cashExpected (cash.ts): sin rechazadas y los abonos sólo si están «ok».
function countsInDrawer(p: { status: string; entryType: string }) {
  return (
    p.status !== "rejected" && (p.entryType !== "installment" || p.status === "ok")
  );
}
// Cajas que toca una anulación: las de sus cobros y la de la venta, por id.
function voidSessionIds(
  rows: { cashSessionId: string | null }[],
  saleSession: string | null,
) {
  return [
    ...new Set(
      [...rows.map((p) => p.cashSessionId), saleSession].filter(
        (v): v is string => !!v,
      ),
    ),
  ].sort();
}
// Efectivo en dólares (dueña, 25-oct): la tasa la pone Configuración, no la
// caja. En línea la caja debe cobrar con esa misma tasa; una venta offline
// cobrada antes de que la tasa cambiara conserva la suya si está a ±2 % (el
// vuelto ya se dio con ella). El equivalente en pesos se recalcula al centavo.
export function usdCashPayments<
  T extends {
    method: string;
    amount: number;
    currency?: string;
    amountUsd?: number;
    usdRate?: number;
  },
>(payments: T[], configuredRate: unknown, offline = false): T[] {
  return payments.map((p) => {
    if (p.currency !== "USD") return p;
    if (p.method !== "cash")
      bad(
        "Un pago en dólares sólo puede ser en efectivo: cambia el método a efectivo o cobra en pesos.",
      );
    if (!(Number(configuredRate) > 0))
      bad(
        "No hay tasa del dólar en Configuración: no se puede cobrar en dólares. Pide a la administración que registre la tasa del día.",
      );
    const current = d(Number(configuredRate)).toDecimalPlaces(4).toNumber();
    let rate = current;
    if (p.usdRate !== undefined && Math.abs(p.usdRate - current) > 0.00005) {
      if (!offline || Math.abs(p.usdRate - current) / current > 0.02)
        bad(
          `La tasa del dólar cambió: ahora es RD$ ${current} por US$ 1. Revisa el cobro en dólares.`,
        );
      rate = d(p.usdRate).toDecimalPlaces(4).toNumber();
    }
    const amount = usdToDop(p.amountUsd!, rate);
    if (Math.abs(amount - p.amount) > 0.01)
      bad(
        `US$ ${p.amountUsd} a RD$ ${rate} son RD$ ${amount}: revisa el cobro en dólares.`,
      );
    return { ...p, amount, usdRate: rate };
  });
}
// Pagos nuevos de POST /sales/:id/payments/replace (caso FS-0000999). `amount`
// es lo aplicado a la venta en pesos; en dólares, lo entregado en pesos sale de
// US$ × tasa y el vuelto es la diferencia. Sólo el efectivo da vuelto y la
// suma de lo aplicado debe ser exactamente el total de la venta.
export const replacementPayment = z.object({
  method: z.enum(["cash", "card", "transfer"]),
  amount: moneyAmount(),
  currency: z.enum(["DOP", "USD"]).default("DOP"),
  amountUsd: moneyAmount(1000000).optional(),
  usdRate: z.number().positive().max(10000).optional(),
  tendered: moneyAmount().optional(),
  change: moneyAmount(100000000, true).optional(),
  cashSessionId: uuid.optional(),
  bank: z.string().trim().max(100).optional(),
  reference: z.string().trim().max(100).optional(),
  approvalCode: z.string().trim().max(100).optional(),
  cardLast4: z
    .string()
    .regex(/^\d{4}$/)
    .optional(),
  cardBrand: z.string().trim().max(40).optional(),
  cardType: z.enum(["credit", "debit"]).optional(),
});
export function normalizeReplacementPayments(
  total: number,
  payments: z.infer<typeof replacementPayment>[],
  allowedRates: number[],
) {
  const rows = payments.map((p, i) => {
    const n = `Pago ${i + 1}: `;
    if (p.currency === "USD") {
      if (p.method !== "cash")
        bad(n + "un pago en dólares sólo puede ser en efectivo.");
      if (p.amountUsd === undefined || p.usdRate === undefined)
        bad(n + "el pago en dólares necesita los US$ recibidos y la tasa.");
      const rate = d(p.usdRate).toDecimalPlaces(4).toNumber();
      if (!allowedRates.some((r) => Math.abs(r - rate) < 0.00005))
        bad(
          `${n}la tasa RD$ ${rate} no es la de la venta ni la de Configuración (` +
            (allowedRates.map((r) => "RD$ " + r).join(", ") || "sin tasa") +
            ").",
        );
      const tendered = usdToDop(p.amountUsd, rate);
      if (p.tendered !== undefined && Math.abs(p.tendered - tendered) > 0.001)
        bad(
          `${n}US$ ${p.amountUsd} a RD$ ${rate} son RD$ ${formatAmount(tendered)}, no RD$ ${formatAmount(p.tendered)}.`,
        );
      if (p.amount > tendered)
        bad(
          `${n}lo aplicado (RD$ ${formatAmount(p.amount)}) supera lo recibido en dólares (RD$ ${formatAmount(tendered)}).`,
        );
      const change = money(d(tendered).minus(p.amount));
      if (p.change !== undefined && Math.abs(p.change - change) > 0.001)
        bad(`${n}el vuelto es RD$ ${formatAmount(change)}.`);
      return { ...p, amountUsd: p.amountUsd, usdRate: rate, tendered, change };
    }
    if (p.amountUsd !== undefined || p.usdRate !== undefined)
      bad(n + "un pago en pesos no lleva US$ ni tasa.");
    if (p.method !== "cash") {
      if (
        (p.tendered !== undefined && p.tendered !== p.amount) ||
        (p.change !== undefined && p.change !== 0)
      )
        bad(n + "los pagos distintos de efectivo no dan vuelto.");
      if (p.method === "card" && !p.approvalCode && !p.reference)
        bad(n + "indica la aprobación o referencia de la tarjeta.");
      if (p.method === "transfer" && (!p.bank || !p.reference))
        bad(n + "indica banco y referencia de la transferencia.");
      return { ...p, tendered: p.amount, change: 0 };
    }
    const tendered = p.tendered ?? p.amount;
    if (tendered < p.amount)
      bad(n + "lo entregado no puede ser menor que lo aplicado.");
    const change = money(d(tendered).minus(p.amount));
    if (p.change !== undefined && Math.abs(p.change - change) > 0.001)
      bad(`${n}el vuelto es RD$ ${formatAmount(change)}.`);
    return { ...p, tendered, change };
  });
  const sum = money(rows.reduce((a, r) => a.plus(r.amount), d(0)));
  if (Math.abs(sum - total) > 0.001)
    bad(
      `Los pagos aplican RD$ ${formatAmount(sum)} y la venta es de RD$ ${formatAmount(total)}: deben coincidir al centavo.`,
    );
  return rows;
}
// Tope preventivo del cobro en dólares: APAGADO hasta que la caja tenga el
// botón de confirmación y el PIN (Dot). Única lectura del ajuste.
export const largeForeignGuardEnabled = () =>
  process.env.LARGE_FOREIGN_GUARD === "on";
// Decisión 38: una caja es de un usuario; nadie opera con la de otra persona.
const OTHER_CASH =
  "Esta caja es de otra persona. Cada usuario vende y mueve dinero sólo en su propia caja; abre la tuya.";
export async function cashLock(
  tx: any,
  actor: Actor,
  id: string,
  manager = false,
  capturedAt?: Date,
  options: { closing?: boolean } = {},
) {
  await tx.$queryRaw`SELECT id FROM "CashSession" WHERE id = ${id}::uuid FOR UPDATE`;
  const session = await tx.cashSession.findFirstOrThrow({
    where: { id, branchId: actor.branchId },
  });
  // D-B6 (auditoría 06 v2): una venta o movimiento en una caja recién cerrada
  // devolvía 404 «El registro no existe.»; ahora se dice qué pasó. Sólo la
  // dueña o gerencia llegan a saberlo (antes de este punto el 404 de otra
  // sucursal o de un id inexistente no cambia). Las ventas offline sí pueden
  // entrar a una caja cerrada si se cobraron antes del cierre (abajo).
  if (!capturedAt && session.closedAt) {
    if (
      session.userId !== actor.id &&
      !(manager && can(actor.permissions, "sale:manage"))
    )
      denied(OTHER_CASH);
    conflict("La caja ya está cerrada. Abre una caja para seguir vendiendo.");
  }
  const own = session.userId === actor.id;
  if (!own && !(manager && can(actor.permissions, "sale:manage")))
    denied(OTHER_CASH);
  if (
    capturedAt &&
    (capturedAt < session.openedAt ||
      capturedAt > new Date() ||
      (session.closedAt && capturedAt > session.closedAt))
  )
    bad("La venta offline no corresponde al horario de esta caja.");
  // Las ventas offline se sincronizan desde la cola del equipo que las capturó.
  if (
    own &&
    !capturedAt &&
    !options.closing &&
    actor.terminalId &&
    session.registerId !== actor.terminalId
  ) {
    conflict(
      `Tu caja está abierta en el equipo «${await terminalName(tx, session.registerId)}». ` +
        "Ciérrala en ese equipo o trasládala a este desde Caja.",
    );
  }
  return session;
}
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
// Las cajas anteriores a los equipos guardan un nombre libre en registerId.
export async function terminalName(tx: any, registerId: string) {
  if (!UUID.test(registerId)) return registerId;
  const terminal = await tx.terminal.findUnique({ where: { id: registerId } });
  return terminal?.name ?? "otro equipo";
}
// Lo mismo que terminalName para muchas cajas, con una sola consulta.
export async function terminalNames(tx: any, registerIds: string[]) {
  const ids = [...new Set(registerIds.filter((id) => UUID.test(id)))];
  const terminals: { id: string; name: string }[] = ids.length
    ? await tx.terminal.findMany({
        where: { id: { in: ids } },
        select: { id: true, name: true },
      })
    : [];
  const names = new Map(terminals.map((t) => [t.id, t.name]));
  return (registerId: string) =>
    UUID.test(registerId)
      ? (names.get(registerId) ?? "otro equipo")
      : registerId;
}
function promotionDiscount(promo: any, variant: any, qty: number) {
  const scope = promo.scope as any;
  if (scope.variantId && scope.variantId !== variant.id) return 0;
  if (scope.productId && scope.productId !== variant.productId) return 0;
  if (scope.categoryId && scope.categoryId !== variant.product.categoryId)
    return 0;
  if (scope.brand && scope.brand !== variant.product.brand) return 0;
  if (scope.lotId) return 0; // Las ofertas por lote sólo se autorizan después de asignar FEFO.
  if (promo.type === "percent") return Number(promo.value);
  if (promo.type === "amount")
    return Math.min(100, (Number(promo.value) / Number(variant.price)) * 100);
  if (promo.type === "special_price")
    return Math.max(0, (1 - Number(promo.value) / Number(variant.price)) * 100);
  if (promo.type === "nxm") {
    const buy = scope.buy || 2,
      pay = scope.pay || 1;
    return ((Math.floor(qty / buy) * (buy - pay)) / qty) * 100;
  }
  if (promo.type === "second_half")
    return ((Math.floor(qty / 2) * 0.5) / qty) * 100;
  return 0;
}

export function cappedPromotionDiscount(promo: any, variant: any, qty: number, taxIncluded: boolean, kitCost?: number) {
  const requested = promotionDiscount(promo, variant, qty);
  return Math.min(requested, clearanceDiscountLimit(
    Number(variant.price), Math.max(promotionCostFloor(variant), kitCost ?? 0),
    Number(variant.product.taxRate), taxIncluded, qty,
  ));
}

import {
  cardVoidedAfterClose,
  cashExpected,
  closedCashChanged,
  refreshClosedCash,
} from "./cash";
import { unusualDiscountAlerts } from "./alerts";
import {
  antirroboLimit,
  returnCashAlerts,
  safeAfterCommit,
  type ReturnCashAlertInput,
} from "./antirrobo";
import { notify } from "./notifications";
import { managerPinApproval } from "./security";
import { drawSaleReceipt } from "./receipt-pdf";
import {
  moveSaleIncentives,
  recordSaleIncentives,
  reverseIncentives,
  syncCreditIncentives,
} from "./incentives";

// Plazo de las transacciones que mueven dinero (venta y devolución). Con el
// valor por defecto de Prisma (5 s) una devolución bajo carga fallaba con
// P2028 mientras la venta, con 20 s, terminaba (prueba de carga R5).
export const MONEY_TRANSACTION = { timeout: 20000 };
export const NO_COST_MESSAGE =
  "Este producto no tiene costo: pídele a la administración que lo complete";
// Decisión 4 (dueña, 20-nov; traída de la tienda el 21-nov): margen mínimo de
// una venta con descuento de quien no es gerencia. Regla de la dueña:
// (precio − costo) ÷ precio, sin restar ITBIS (precio = lo cobrado de la
// línea, con ITBIS), con el costo promedio. No bloquea ni pide PIN: la venta
// se cobra y queda un aviso.
export const LOW_MARGIN_MIN = 15;
type MarginLine = {
  name: string;
  qty: number;
  unitPrice: number;
  charged: number;
  cost: number;
  missingCost: boolean;
  discounted: boolean;
};
export function lowMarginDiscount(lines: MarginLine[]) {
  const pct = (charged: number, cost: number) =>
    charged > 0
      ? d(charged)
          .minus(cost)
          .div(charged)
          .times(100)
          .toDecimalPlaces(2)
          .toNumber()
      : null;
  const rows = lines.map((l) => ({ ...l, margin: pct(l.charged, l.cost) }));
  const low = rows.filter(
    (l) =>
      l.discounted &&
      (l.missingCost || l.margin === null || l.margin < LOW_MARGIN_MIN),
  );
  const charged = lines.reduce((a, l) => a.plus(l.charged), d(0)).toNumber();
  const cost = lines.reduce((a, l) => a.plus(l.cost), d(0)).toNumber();
  const margin = pct(charged, cost);
  const saleLow =
    rows.some((l) => l.discounted) &&
    (rows.some((l) => l.missingCost) ||
      margin === null ||
      margin < LOW_MARGIN_MIN);
  return {
    // Líneas a mostrar: las bajas; si solo la venta queda baja, las que
    // llevan descuento.
    low: low.length ? low : saleLow ? rows.filter((l) => l.discounted) : [],
    saleLow,
    margin,
    flagged: saleLow || low.length > 0,
  };
}
@Controller()
export class SalesController {
  constructor(@Inject(Database) private db: Database) {}
  private async approve(actor: Actor, input: SaleInput) {
    const setting = await this.db.settings.findUnique({
      where: tenantUnique("id", actor.branchId),
    });
    const limit = Number((setting?.data as any)?.sellerDiscountLimit ?? 10);

    const variants = await this.db.variant.findMany({
      where: {
        id: { in: input.items.map((i) => i.variantId) },
        branchId: actor.branchId,
      },
      select: { id: true, price: true },
    });
    const exceeds = input.items.some(
      (i) =>
        100 -
          ((100 -
            Math.max(
              i.discountPercent,
              ((i.discountAmount ?? 0) /
                Math.max(
                  0.01,
                  i.qty *
                    Number(
                      variants.find((v) => v.id === i.variantId)?.price ?? 0,
                    ),
                )) *
                100,
            )) *
            (100 - input.globalDiscount)) /
            100 >
        limit,
    );
    // Crédito y contraentrega (D-01): la misma regla que aplica la caja. La
    // contraentrega de quien no gestiona ventas pide PIN sobre el umbral, o
    // siempre si las ventas a crédito no están habilitadas; un límite de
    // cliente 0 no la exime (ver receivableNeedsApproval). M-2: para quien no
    // gestiona ventas cuenta además la deuda abierta del cliente.
    const manages = can(actor.permissions, "sale:manage");
    const receivable = input.payments.some(
      (p) => p.method === "credit" || p.method === "cod",
    );
    const openDebt =
      receivable && !manages && input.customerId
        ? await customerOpenDebt(this.db, actor.branchId, input.customerId)
        : 0;
    const shiftReceivable =
      receivable && !manages
        ? await sellerShiftReceivable(this.db, actor, input.cashSessionId)
        : 0;
    const needsCreditApproval = receivableNeedsApproval(
      input.payments,
      setting?.data as any,
      manages,
      openDebt,
      shiftReceivable,
    );
    const becauseOfShift =
      needsCreditApproval &&
      !receivableNeedsApproval(
        input.payments,
        setting?.data as any,
        manages,
        openDebt,
      );
    const becauseOfDebt =
      needsCreditApproval &&
      !becauseOfShift &&
      !receivableNeedsApproval(input.payments, setting?.data as any, manages);
    const needsNoteApproval = input.payments.some(
      (p) => p.method === "credit_note" && !p.creditNoteCode,
    );
    if (
      (!exceeds || can(actor.permissions, "*")) &&
      !needsCreditApproval &&
      !needsNoteApproval
    )
      return null;
    if (!input.managerPin)
      bad(
        becauseOfShift
          ? `Lo que dejas por cobrar en este turno más esta venta supera ${formatMoney(Number((setting?.data as any)?.receivableShiftLimit ?? RECEIVABLE_SHIFT_LIMIT))}: esta operación requiere el PIN de un gerente.`
          : becauseOfDebt
            ? `La deuda pendiente de este cliente más esta venta supera ${formatMoney(Number((setting?.data as any)?.creditApprovalThreshold ?? 1000))}: esta operación requiere el PIN de un gerente.`
            : "Esta operación requiere el PIN de un gerente.",
      );
    return managerPinApproval(this.db, actor, input.managerPin);
  }
  async complete(
    actor: Actor,
    input: SaleInput,
    offline = false,
    // #4/#6: la revisión de una venta sin conexión entregada la registra por
    // aquí. `closedCashReason` justifica que entre en una caja ya cerrada;
    // `inTransaction` corre al inicio de la misma transacción.
    review: {
      closedCashReason?: string;
      inTransaction?: (tx: Prisma.TransactionClient) => Promise<void>;
    } = {},
  ) {
    // El envío solo se anota si el dinero llega por banco o verifón; en
    // efectivo o contraentrega el mensajero se cobra de ahí (orden 3af).
    if (
      input.courierFee &&
      !input.payments.some(
        (p) => p.method === "transfer" || p.method === "card",
      )
    )
      bad(
        "El envío solo se anota cuando el cliente paga por transferencia o tarjeta.",
      );
    const requestsDiscount =
      input.globalDiscount > 0 ||
      input.items.some(
        (item) => item.discountPercent > 0 || (item.discountAmount ?? 0) > 0,
      );
    const {
      managerPin: ignored,
      confirmLargeForeign: ignoredConfirm,
      ...fingerprint
    } = input;
    void ignored;
    void ignoredConfirm;
    const originalRequestHash = createHash("sha256")
      .update(JSON.stringify(fingerprint))
      .digest("hex");
    const normalizedInput = normalizeLegacyOfflineDiscount(
      input,
      offline,
      requestsDiscount,
    );
    const {
      managerPin: normalizedPin,
      confirmLargeForeign: normalizedConfirm,
      ...normalizedFingerprint
    } = normalizedInput;
    void normalizedPin;
    void normalizedConfirm;
    const requestHash = createHash("sha256")
      .update(JSON.stringify(normalizedFingerprint))
      .digest("hex");
    const completed = await this.db.sale.findUnique({
      where: tenantUnique("offlineUuid", input.offlineUuid),
      include: { items: true, payments: true },
    });
    if (completed) {
      if (
        completed.sellerId !== actor.id ||
        completed.branchId !== actor.branchId
      )
        denied();
      // Una venta heredada pudo quedar en IndexedDB antes de que el motivo
      // fuese obligatorio. Su UUID sigue siendo la autoridad idempotente.
      if (
        completed.requestHash &&
        completed.requestHash !== originalRequestHash &&
        completed.requestHash !== requestHash
      )
        bad("El UUID ya corresponde a otra venta.");
      return safe(completed, actor);
    }
    if (requestsDiscount && !normalizedInput.discountReason)
      bad("Indica el motivo del descuento.");
    input = normalizedInput;
    // La revisión de gerencia («entregada», `closedCashReason`) registra una
    // venta que ya se cobró: no la frenan el interruptor de ventas sin
    // conexión ni el plazo de 48 h; todo lo demás se valida igual.
    const reviewed = !!review.closedCashReason;
    // Una venta sin conexión ya se entregó: no se rechaza por decimales.
    if (!offline) await assertWholeUnits(this.db, actor.branchId, input.items);
    if (offline && !reviewed) {
      const settings = await this.db.settings.findUnique({
        where: tenantUnique("id", actor.branchId),
        select: { data: true },
      });
      if ((settings?.data as any)?.allowOfflineSales !== true)
        bad(
          "Las ventas sin conexión están desactivadas para esta tienda. Pide a un administrador que revise el conflicto.",
        );
    }
    const approvedBy = await this.approve(actor, input);
    // Tope preventivo del cobro en dólares (caso FS-0000999); quién lo aprobó.
    const manages = can(actor.permissions, "sale:manage");
    let largeForeignBy: string | null = null;
    const result = await moneyDb(this.db).$transaction(
      async (tx) => {
        await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtext(${input.offlineUuid}))::text AS locked`;
        await review.inTransaction?.(tx);
        const existing = await tx.sale.findUnique({
          where: tenantUnique("offlineUuid", input.offlineUuid),
          include: { items: true, payments: true },
        });
        if (existing) {
          if (
            existing.sellerId !== actor.id ||
            existing.branchId !== actor.branchId
          )
            denied();
          if (existing.requestHash && existing.requestHash !== requestHash)
            bad("El UUID ya corresponde a otra venta.");
          return existing;
        }
        // N-M1: una venta que gerencia descartó no vuelve a registrarse aunque
        // la caja la reenvíe (respuesta perdida, copia aún en su cola). Se
        // consulta dentro del candado del UUID, el mismo que toma el descarte.
        if (
          await tx.auditLog.findFirst({
            where: {
              action: "offline_sale_discarded",
              entity: "offline_sale",
              entityId: input.offlineUuid,
              branchId: actor.branchId,
            },
            select: { id: true },
          })
        )
          throw new OfflineSaleDiscardedError();
        if (offline && !reviewed) {
          const settings = await tx.settings.findUnique({
            where: tenantUnique("id", actor.branchId),
            select: { data: true },
          });
          if ((settings?.data as any)?.allowOfflineSales !== true)
            bad(
              "Las ventas sin conexión están desactivadas para esta tienda. Pide a un administrador que revise el conflicto.",
            );
        }
        // N-2: ventas por cobrar de la misma persona se atienden una tras otra
        // para que el tope del turno se compruebe sobre lo ya confirmado. Es el
        // primer bloqueo después del de la operación, así no entra en ciclos.
        if (
          !can(actor.permissions, "sale:manage") &&
          input.payments.some(
            (p) => p.method === "credit" || p.method === "cod",
          )
        )
          await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtext(${"receivable-shift:" + actor.id}))::text AS locked`;
        const capturedAt =
          offline && input.capturedAt ? new Date(input.capturedAt) : undefined;
        if (
          capturedAt &&
          !reviewed &&
          Date.now() - capturedAt.getTime() > 48 * 3600000
        )
          bad("La venta offline supera el plazo máximo de 48 horas.");
        const cashSession = await cashLock(
          tx,
          actor,
          input.cashSessionId,
          false,
          capturedAt,
        );
        // Decisión 38: el vendedor de la venta es el dueño de la caja donde se
        // cobra. cashLock ya exige que la caja sea de quien vende; esto lo
        // deja como invariante explícito por si esa regla cambia.
        if (cashSession.userId !== actor.id) denied(OTHER_CASH);
        // #6: una caja cerrada no cambia sin justificación. La venta queda en
        // conflicto y gerencia la registra desde la revisión, con su motivo.
        if (cashSession.closedAt && !review.closedCashReason)
          bad(
            "La caja de esta venta ya cerró: gerencia debe revisarla y registrarla con una justificación.",
          );
        const settings = await tx.settings.findUnique({
          where: tenantUnique("id", actor.branchId),
        });
        const config = settings?.data as any;
        // Producto: con «Pedir cliente» apagado, una venta sin cliente es de
        // «Consumidor final» (la tienda siempre exige cliente).
        if (
          !input.customerId &&
          productMode() &&
          config?.requireCustomer === false
        ) {
          const walkIn = await tx.customer.findFirst({
            where: {
              branchId: actor.branchId,
              active: true,
              anonymizedAt: null,
              name: { equals: "Consumidor final", mode: "insensitive" },
            },
            orderBy: { createdAt: "asc" },
            select: { id: true },
          });
          if (walkIn) input = { ...input, customerId: walkIn.id };
        }
        const customer = input.customerId
          ? await lockActiveCustomer(tx, actor, input.customerId)
          : null;
        input = {
          ...input,
          payments: usdCashPayments(input.payments, config?.usdRate, offline),
        };
        if (!customer) bad("Selecciona o crea un cliente antes de vender.");
        const components = await tx.kitComponent.findMany({
          where: { kitVariantId: { in: input.items.map((i) => i.variantId) } },
        });
        const ids = [
          ...new Set([
            ...input.items.map((i) => i.variantId),
            ...components.map((c) => c.componentVariantId),
          ]),
        ].sort();
        const variants = new Map<string, any>();
        for (const id of ids)
          variants.set(id, await lockVariant(tx, id, actor));
        const promos = await tx.promotion.findMany({
          where: {
            branchId: actor.branchId,
            active: true,
            startsAt: { lte: new Date() },
            endsAt: { gte: new Date() },
          },
        });
        const lines = input.items.map((item) => {
          const variant = variants.get(item.variantId)!;
          const gross = Number(variant.price) * item.qty;
          if ((item.discountAmount ?? 0) > gross)
            bad("El descuento por monto supera el importe de la línea.");
          const lineDiscount = Math.max(
            item.discountPercent,
            gross ? ((item.discountAmount ?? 0) / gross) * 100 : 0,
          );
          const manual =
            100 - ((100 - lineDiscount) * (100 - input.globalDiscount)) / 100;
          let promo = 0,
            promotionName: string | null = null;
          // G1: el costo real de un combo es la suma de sus componentes.
          const kitCost = kitCostOf(
            components
              .filter((c) => c.kitVariantId === variant.id)
              .map((c) => ({ qty: c.qty, costAvg: variants.get(c.componentVariantId)!.costAvg })),
          );
          for (const p of promos) {
            // El cliente no decide el piso con isClearance: todas las
            // promociones quedan limitadas, incluso las creadas antes de N-12.
            const off = cappedPromotionDiscount(p, variant, item.qty, config?.taxIncluded !== false, kitCost);
            if (off > promo) [promo, promotionName] = [off, p.name];
          }
          // G15: se nombra sólo si la promoción es lo que se aplicó (supera
          // al descuento manual de la línea).
          if (!(promo > manual)) promotionName = null;
          const totals = lineTotals(
            item.qty,
            Number(variant.price),
            Math.max(manual, promo),
            Number(variant.product.taxRate),
            config?.taxIncluded !== false,
          );
          const kit = components.filter((c) => c.kitVariantId === variant.id);
          // Combos (R6-01): se venden por unidades enteras y cada consumo
          // derivado debe ser exacto antes de cobrar; nunca se redondea.
          if (kit.length && !Number.isInteger(item.qty))
            bad(
              "Los combos se venden por unidades enteras: " +
                variant.product.name +
                ".",
            );
          const consumption = kit.map((c) => {
            const qty = derivedStockQty(c.qty, item.qty);
            if (qty === null)
              bad(
                "El consumo de un componente de " +
                  variant.product.name +
                  " no es una cantidad válida (mínimo 0.001 y 3 decimales).",
              );
            return { component: c, qty };
          });
          const cost = kit.length
            ? kit.reduce(
                (a, c) =>
                  a.plus(
                    d(variants.get(c.componentVariantId)!.costAvg).times(c.qty),
                  ),
                d(0),
              )
            : d(variant.costAvg);
          return {
            item,
            variant,
            totals,
            kit,
            consumption,
            cost,
            promotionName,
          };
        });
        // Venta sin costo (dueña, 8-nov): un costo 0 inflaba la ganancia del
        // tablero. Los servicios no llevan inventario ni costo. Una venta sin
        // conexión ya se cobró: entra y queda marcada para corregir su costo.
        const noCost = [
          ...new Set(
            lines.flatMap(({ variant, kit }) =>
              (kit.length
                ? kit.map((c) => variants.get(c.componentVariantId)!)
                : [variant]
              )
                .filter(
                  (v) => !isService(v.product) && !d(v.costAvg ?? 0).gt(0),
                )
                .map((v) => v.product.name as string),
            ),
          ),
        ];
        // Bandera de Configuración, apagada hasta que se carguen los costos.
        const blockNoCost =
          noCost.length > 0 && config?.blockZeroCostSales === true;
        if (blockNoCost && !offline)
          bad(`${NO_COST_MESSAGE}. Producto: ${noCost.join(", ")}.`);
        const total = money(
          lines.reduce((a, l) => a.plus(l.totals.total), d(0)),
        );
        if (
          input.expectedTotal !== undefined &&
          Math.abs(input.expectedTotal - total) > 0.01
        )
          bad(
            "Los precios o promociones cambiaron. Revisa el total antes de cobrar.",
          );
        // No hay regla de cortesías: una venta sin cobro (descuento del 100 %
        // o precio 0) sacaba mercancía y daba «cambio» de la caja.
        if (!(total > 0))
          bad(
            "El total de la venta es RD$ 0. Revisa los precios y descuentos: no se registran ventas sin cobro.",
          );
        let payment: ReturnType<typeof paymentTotals>;
        try {
          payment = paymentTotals(total, input.payments);
        } catch (e: any) {
          bad(e.message);
        }
        if (payment.pending > 0) bad("Falta completar el pago de la factura.");
        // Apagado salvo LARGE_FOREIGN_GUARD=on. Frena también la venta sin
        // conexión que sincroniza la cajera (queda en conflicto para
        // revisión); solo la revisión de gerencia de una venta ya entregada
        // no se frena. El PIN se comprueba solo si el tope aplica.
        const largeForeign =
          reviewed || !largeForeignGuardEnabled()
            ? null
            : largeForeignPayment(total, input.payments);
        if (largeForeign) {
          if (
            input.confirmLargeForeign !== true ||
            (!manages && !input.managerPin)
          )
            conflict(largeForeignMessage(largeForeign, !manages));
          if (!manages)
            largeForeignBy =
              approvedBy ??
              (await managerPinApproval(this.db, actor, input.managerPin!));
        }
        for (const p of input.payments) {
          if (p.creditNoteId && p.method !== "credit_note")
            bad("La nota de crédito sólo se usa con su método de pago.");
          if (p.method === "card" && (!p.approvalCode || !p.cardLast4))
            bad("Indica los últimos 4 dígitos y la aprobación de tarjeta.");
          if (p.method === "transfer" && (!p.reference || !p.bank))
            bad("Indica banco y referencia de transferencia.");
        }
        const credit = money(
          input.payments
            .filter((p) => p.method === "credit")
            .reduce((sum, p) => sum + p.amount, 0),
        );
        // Crédito y contraentrega son una misma cuenta por cobrar: la
        // mercancía sale ahora y la administración registra los abonos.
        const cod = money(
          input.payments
            .filter((p) => p.method === "cod")
            .reduce((sum, p) => sum + p.amount, 0),
        );
        if ((credit || cod) && !customer)
          bad("El crédito / contraentrega requiere seleccionar un cliente.");
        if ((credit || cod) && isWalkInCustomer(customer?.name))
          bad(
            "«Consumidor final» no puede quedar debiendo: elige o crea al cliente real para el crédito / contraentrega.",
          );
        if ((credit || cod) && customer) {
          // Toda mercancía despachada pendiente de cobro cuenta en la deuda
          // (también una transferencia rechazada que pasó a cobrar, M-3).
          const debt = await customerOpenDebt(tx, actor.branchId, customer.id);
          // Límite 0 = sin límite para el crédito (regla existente). La
          // contraentrega no queda abierta por eso: su aprobación por umbral
          // se aplica siempre en approve() (D-01).
          if (
            Number(customer.creditLimit) > 0 &&
            d(debt).plus(credit).plus(cod).gt(customer.creditLimit)
          )
            bad("La venta supera el límite de crédito del cliente.");
          // M-2: approve() miró la deuda antes de bloquear al cliente; con el
          // bloqueo se vuelve a mirar para que dos ventas simultáneas no
          // pasen ambas por debajo del umbral sin PIN.
          if (
            !approvedBy &&
            receivableNeedsApproval(
              input.payments,
              config,
              can(actor.permissions, "sale:manage"),
              debt,
              can(actor.permissions, "sale:manage")
                ? 0
                : await sellerShiftReceivable(tx, actor, input.cashSessionId),
            )
          )
            bad(
              "La deuda del cliente o lo dejado por cobrar en el turno cambió: esta operación requiere el PIN de un gerente.",
            );
        }
        if (credit && config?.allowCreditSales !== true)
          bad("Las ventas a crédito están desactivadas en Ajustes.");
        if (credit && (!input.customerId || !input.creditDueDate))
          bad("La venta a crédito requiere cliente y fecha de vencimiento.");
        if (input.creditDueDate && expired(input.creditDueDate))
          bad("La fecha del crédito no puede estar en el pasado.");
        const sequences = config?.ncfMode === "sequences";
        if (input.ncfType && config?.ncfMode !== "prepared" && !sequences)
          bad("Activa la preparación de NCF en Ajustes.");
        // NCF tradicional: B02 salvo que pidan crédito fiscal (B01) u otro tipo
        // ya modelado. e-CF (E31/E32) sigue pausado por la dueña.
        const ncfType = sequences ? (input.ncfType ?? "B02") : input.ncfType;
        if (sequences && ncfType?.startsWith("E"))
          bad(
            "La factura electrónica (e-CF) no está habilitada. Usa B01 o B02.",
          );
        // El RNC/cédula guardado del cliente sirve para el B01.
        const customerLegalId = customer.legalId?.replace(/\D/g, "");
        const recipientLegalId =
          input.recipientLegalId ??
          (sequences &&
          ncfType === "B01" &&
          /^(\d{9}|\d{11})$/.test(customerLegalId ?? "")
            ? customerLegalId
            : undefined);
        if (["B01", "E31"].includes(ncfType ?? "") && !recipientLegalId)
          bad("Indica el RNC o cédula del cliente.");
        if (
          sequences &&
          ncfType === "B01" &&
          !/^(\d{9}|\d{11})$/.test(recipientLegalId ?? "")
        )
          bad("El RNC del cliente lleva 9 dígitos y la cédula 11.");
        // Sin el RNC de la empresa el comprobante no es válido ante la DGII.
        if (
          sequences &&
          !/^(\d{9}|\d{11})$/.test(
            String(config?.legalId ?? "").replace(/\D/g, ""),
          )
        )
          bad(
            "Configura el RNC de la empresa en Ajustes antes de emitir comprobantes fiscales.",
          );
        for (const p of input.payments
          .filter((p) => p.method === "credit_note")
          .sort((a, b) =>
            (a.creditNoteId ?? "").localeCompare(b.creditNoteId ?? ""),
          )) {
          if (!p.creditNoteId) bad("Selecciona una nota de crédito.");
          await tx.$queryRaw`SELECT id FROM "CreditNote" WHERE id=${p.creditNoteId}::uuid FOR UPDATE`;
          const note = await tx.creditNote.findUnique({
            where: { id: p.creditNoteId },
          });
          const returned =
            note &&
            (await tx.saleReturn.findFirst({
              where: { id: note.returnId, branchId: actor.branchId },
            }));
          if (
            !note ||
            !returned ||
            (note.customerId && note.customerId !== input.customerId)
          )
            bad("La nota de crédito no corresponde a este cliente o sucursal.");
          const codeMatches =
            !!p.creditNoteCode && p.creditNoteCode === note.redemptionCode;
          if (!note.customerId && !codeMatches)
            bad("Las notas sin cliente requieren su código impreso.");
          if (p.creditNoteCode && !codeMatches)
            bad("Código de nota de crédito incorrecto.");
          if (!codeMatches && !approvedBy)
            bad(
              "La nota de crédito requiere su código o aprobación de gerente.",
            );
          if (d(note.balance).lt(p.amount))
            bad("Saldo insuficiente en la nota de crédito.");
          await tx.creditNote.update({
            where: { id: note.id },
            data: { balance: { decrement: p.amount } },
          });
        }
        const counter = await tx.counter.upsert({
          where: tenantUnique("key", "sale:" + actor.branchId),
          create: { key: "sale:" + actor.branchId, value: 1 },
          update: { value: { increment: 1 } },
        });
        const discountAuthorizer =
          requestsDiscount && approvedBy
            ? await tx.user.findUnique({
                where: { id: approvedBy },
                include: { role: true },
              })
            : null;
        const discountRule = approvedBy
          ? "manager_pin"
          : can(actor.permissions, "sale:manage")
            ? "administrator"
            : "cashier_limit";
        // Al final de las validaciones: el candado del rango se toma lo más
        // tarde posible. Las ventas offline lo reciben aquí, al sincronizar.
        const ncf = sequences ? await takeNcf(tx, ncfType!) : null;
        const sale = await tx.sale.create({
          data: {
            number: branchDocumentNumber("FS", actor.branchId, counter.value, 7),
            ...(ncf ? { ncf, fiscalStatus: "issued" } : {}),
            offlineUuid: input.offlineUuid,
            requestHash,
            customerId: input.customerId,
            sellerId: actor.id,
            cashSessionId: input.cashSessionId,
            ...(input.courierFee
              ? {
                  courierFee: money(input.courierFee),
                  courierName: input.courierName ?? defaultCourier(),
                }
              : {}),
            subtotal: money(
              lines.reduce((a, l) => a.plus(l.totals.subtotal), d(0)),
            ),
            discountTotal: money(
              lines.reduce((a, l) => a.plus(l.totals.discount), d(0)),
            ),
            discountReason: requestsDiscount ? input.discountReason : null,
            discountRule: requestsDiscount ? discountRule : null,
            discountApprovedBy: requestsDiscount
              ? (approvedBy ?? actor.id)
              : null,
            discountApprovedName: requestsDiscount
              ? (discountAuthorizer?.name ?? actor.name)
              : null,
            discountApprovedRole: requestsDiscount
              ? (discountAuthorizer?.role.name ?? actor.role)
              : null,
            taxTotal: money(lines.reduce((a, l) => a.plus(l.totals.tax), d(0))),
            taxIncluded: config?.taxIncluded !== false,
            total,
            creditBalance: money(d(credit).plus(cod)),
            // Sólo estadística (dueña, 19-oct); nulo si no queda saldo por cobrar.
            receivableKind:
              (credit || cod) && input.receivableKind
                ? input.receivableKind
                : null,
            // El incentivo de la parte a crédito se acredita al cobrarla.
            incentiveOnCollection: d(credit).plus(cod).gt(0),
            // También la contraentrega: la caja vende ambas con `cod`.
            creditDueDate:
              (credit || cod) && input.creditDueDate
                ? new Date(input.creditDueDate)
                : null,
            ncfType,
            recipientLegalId,
            costTotal: money(
              lines.reduce((a, l) => a.plus(l.cost.times(l.item.qty)), d(0)),
            ),
            notes: input.notes || "",
            wholesale: input.wholesale === true,
            ...(capturedAt ? { createdAt: capturedAt } : {}),
            branchId: actor.branchId,
          },
        });
        // Costo registrado = suma del costo redondeado de cada línea guardada
        // (lotes y combos incluidos): así cada devolución, que redondea por
        // línea, deja el costo de la venta exactamente en cero.
        let booked = d(0);
        for (const {
          item,
          variant,
          totals,
          kit,
          consumption,
          cost,
          promotionName,
        } of lines) {
          if (kit.length) {
            const allocations: any[] = [];
            for (const { component, qty } of consumption) {
              const v = variants.get(component.componentVariantId);
              const parts = await takeStock(tx, actor, v, qty, "sale", sale.id);
              allocations.push(
                ...parts.map((p) => ({
                  ...p,
                  variantId: v.id,
                  unitCost: Number(v.costAvg),
                  // Cantidad exacta (ronda 7): su valor es el costo real.
                  exact: true,
                })),
              );
            }
            await tx.saleItem.create({
              data: {
                saleId: sale.id,
                variantId: variant.id,
                qty: item.qty,
                unitPrice: variant.price,
                unitCost: money(cost),
                discount: totals.discount,
                tax: totals.tax,
                lineTotal: totals.total,
                stockAllocations: allocations,
                promotionName,
              },
            });
            booked = booked.plus(
              money(
                allocationCost({
                  qty: item.qty,
                  unitCost: money(cost),
                  variantId: variant.id,
                  stockAllocations: allocations,
                }),
              ),
            );
          } else {
            const parts = await takeStock(
              tx,
              actor,
              variant,
              item.qty,
              "sale",
              sale.id,
            );
            let allocatedDiscount = d(0),
              allocatedTax = d(0),
              allocatedTotal = d(0);
            for (const [index, part] of parts.entries()) {
              const last = index === parts.length - 1;
              const fraction = d(part.qty).div(item.qty);
              const discount = last
                ? money(d(totals.discount).minus(allocatedDiscount))
                : money(d(totals.discount).times(fraction));
              const tax = last
                ? money(d(totals.tax).minus(allocatedTax))
                : money(d(totals.tax).times(fraction));
              const lineTotal = last
                ? money(d(totals.total).minus(allocatedTotal))
                : money(d(totals.total).times(fraction));
              allocatedDiscount = allocatedDiscount.plus(discount);
              allocatedTax = allocatedTax.plus(tax);
              allocatedTotal = allocatedTotal.plus(lineTotal);
              await tx.saleItem.create({
                data: {
                  saleId: sale.id,
                  variantId: variant.id,
                  lotId: part.lotId,
                  qty: part.qty,
                  unitPrice: variant.price,
                  unitCost: variant.costAvg,
                  discount,
                  tax,
                  lineTotal,
                  promotionName,
                  stockAllocations: json([
                    {
                      ...part,
                      variantId: variant.id,
                      unitCost: Number(variant.costAvg),
                    },
                  ]),
                },
              });
              booked = booked.plus(money(d(variant.costAvg).times(part.qty)));
            }
          }
        }
        if (!booked.eq(sale.costTotal))
          await tx.sale.update({
            where: { id: sale.id },
            data: { costTotal: money(booked) },
          });
        // Decisión 4 (20-nov): descuento de quien no es gerencia que deja la
        // venta o una línea por debajo del 15 % (o sin costo): aviso a la
        // dueña y gerencia, y bitácora. No cambia precios ni frena el cobro.
        // Una línea cuyo descuento aplicado es una promoción no cuenta.
        if (requestsDiscount && !can(actor.permissions, "sale:manage")) {
          const check = lowMarginDiscount(
            lines.map(({ item, variant, totals, kit, cost, promotionName }) => ({
              name: variant.product.name as string,
              qty: Number(item.qty),
              unitPrice: Number(variant.price),
              charged: Number(totals.total),
              cost: Number(money(cost.times(item.qty))),
              missingCost: (kit.length
                ? kit.map((c) => variants.get(c.componentVariantId)!)
                : [variant]
              ).some((v) => !isService(v.product) && !d(v.costAvg ?? 0).gt(0)),
              discounted:
                !promotionName &&
                (item.discountPercent > 0 ||
                  (item.discountAmount ?? 0) > 0 ||
                  input.globalDiscount > 0),
            })),
          );
          if (check.flagged) {
            const detail = check.low
              .map(
                (l) =>
                  `${l.name}: precio ${formatMoney(l.unitPrice)}, cobrado ${formatMoney(l.charged)} por ${l.qty}, costo ${l.missingCost ? "sin costo" : formatMoney(l.cost)}, margen ${l.missingCost || l.margin === null ? "sin calcular" : l.margin + " %"}`,
              )
              .join("; ");
            const message =
              `Descuento por debajo del margen mínimo (${LOW_MARGIN_MIN} %): factura ${sale.number} de ${actor.name}. ` +
              (detail ? detail + ". " : "") +
              `Margen de la venta: ${check.margin === null ? "sin calcular" : check.margin + " %"}` +
              (input.discountReason
                ? ` · Motivo: ${input.discountReason}`
                : "") +
              ".";
            await tx.alert.upsert({
              where: tenantUnique("key", "low-margin:" + sale.id),
              create: {
                key: "low-margin:" + sale.id,
                type: "low_margin_discount",
                severity: "high",
                entityId: sale.id,
                branchId: actor.branchId,
                message: message.slice(0, 2000),
              },
              update: {},
            });
            await audit(
              tx,
              actor,
              "sale_low_margin_discount",
              "sale",
              sale.id,
              undefined,
              {
                number: sale.number,
                sellerId: actor.id,
                sellerName: actor.name,
                minMargin: LOW_MARGIN_MIN,
                saleMargin: check.margin,
                lines: check.low,
                discountReason: input.discountReason ?? null,
              },
            );
          }
        }
        if (blockNoCost) {
          await tx.alert.create({
            data: {
              key: "zero-cost-sale:" + sale.id,
              type: "zero_cost_sale",
              severity: "high",
              entityId: sale.id,
              branchId: actor.branchId,
              message: `La factura ${sale.number} (sin conexión) entró con productos sin costo: ${noCost.join(", ")}. Corrige el costo en la factura para que la ganancia sea real.`,
            },
          });
          await audit(
            tx,
            actor,
            "sale_zero_cost_accepted",
            "sale",
            sale.id,
            undefined,
            {
              number: sale.number,
              products: noCost,
            },
          );
        }
        if (capturedAt && capturedAt < new Date())
          await audit(
            tx,
            actor,
            "offline_backdated",
            "sale",
            sale.id,
            undefined,
            {
              capturedAt: capturedAt.toISOString(),
              receivedAt: new Date().toISOString(),
              cashSessionId: cashSession.id,
            },
          );
        // Venta offline cobrada con otra tasa del dólar (±2 %): se acepta,
        // pero queda en la bitácora y en un aviso que sólo ve la dueña.
        const currentRate = Number(config?.usdRate)
          ? d(Number(config.usdRate)).toDecimalPlaces(4).toNumber()
          : null;
        const drifted = input.payments.filter(
          (p) => p.currency === "USD" && p.usdRate !== currentRate,
        );
        if (drifted.length) {
          const rates = drifted.map((p) => ({
            amountUsd: p.amountUsd,
            usdRate: p.usdRate,
            amount: p.amount,
          }));
          await audit(tx, actor, "usd_rate_offline", "sale", sale.id, null, {
            currentRate,
            payments: rates,
            capturedAt: capturedAt?.toISOString() ?? null,
          });
          const message =
            `La venta ${sale.number} (sin conexión) se cobró en dólares a ` +
            rates.map((r) => `RD$ ${r.usdRate}`).join(", ") +
            ` por US$ 1; la tasa actual es RD$ ${currentRate}.`;
          await tx.alert.upsert({
            where: tenantUnique("key", "usd_rate_offline:" + sale.id),
            create: {
              key: "usd_rate_offline:" + sale.id,
              type: "usd_rate_offline",
              severity: "high",
              entityId: sale.id,
              message,
              branchId: actor.branchId,
            },
            update: { message, status: "new" },
          });
        }
        if (largeForeign)
          await audit(
            tx,
            actor,
            "large_foreign_confirmed",
            "sale",
            sale.id,
            undefined,
            { ...largeForeign, approvedBy: largeForeignBy ?? actor.id },
          );
        if ((credit || cod) && approvedBy)
          await audit(
            tx,
            actor,
            "credit_approved",
            "sale",
            sale.id,
            undefined,
            { approvedBy, amount: credit, cod },
          );
        let change = d(payment.change);
        for (const p of input.payments) {
          const paymentChange =
            p.method === "cash"
              ? money(d(p.amount).lt(change) ? p.amount : change)
              : 0;
          change = change.minus(paymentChange);
          const { creditNoteCode: ignoredCode, ...paymentData } = p;
          void ignoredCode;
          if (p.method === "credit_note")
            await audit(
              tx,
              actor,
              "credit_note_used",
              "credit_note",
              p.creditNoteId!,
              undefined,
              {
                saleId: sale.id,
                amount: p.amount,
                approvedBy,
                authorization: p.creditNoteCode ? "code" : "manager",
              },
            );
          const createdPayment = await tx.payment.create({
            data: {
              ...paymentData,
              saleId: sale.id,
              cashSessionId: cashSession.id,
              tendered: p.amount,
              amount: money(d(p.amount).minus(paymentChange)),
              change: paymentChange,
              feeAmount:
                p.method === "card"
                  ? money(
                      d(p.amount)
                        .times(config?.cardFeePercent ?? 2.5)
                        .div(100),
                    )
                  : 0,
              status:
                p.method === "transfer"
                  ? "pending_verification"
                  : p.method === "credit" || p.method === "cod"
                    ? "pending"
                    : "ok",
            },
          });
          // M-3 (auditoría 01): la mercancía sale contra una transferencia que
          // nadie comprobó. Alerta alta hasta que la administración la
          // verifique o la rechace (sólo esos flujos la resuelven).
          if (p.method === "transfer")
            await tx.alert.upsert({
              where: tenantUnique("key", "transfer:" + createdPayment.id),
              create: {
                key: "transfer:" + createdPayment.id,
                type: "transfer_pending",
                severity: "high",
                entityId: sale.id,
                branchId: actor.branchId,
                message:
                  `Transferencia de ${sale.number} por RD$ ${formatAmount(Number(createdPayment.amount))} sin verificar · ` +
                  `${p.bank ?? ""} · ref. ${p.reference ?? ""}`,
              },
              update: {},
            });
        }
        if (cashSession.closedAt) {
          const differences = await refreshClosedCash(tx, cashSession);
          await audit(
            tx,
            actor,
            "offline_after_close",
            "cash",
            cashSession.id,
            cashSession,
            {
              saleId: sale.id,
              ...differences,
              reason: review.closedCashReason,
            },
          );
          await closedCashChanged(tx, actor, cashSession, {
            ref: sale.id,
            what: `se registró la venta sin conexión ${sale.number} por RD$ ${formatAmount(Number(sale.total))}`,
            reason: review.closedCashReason!,
            differences,
          });
        }
        await recordSaleIncentives(tx, actor, sale.id);
        await audit(tx, actor, "complete", "sale", sale.id, undefined, {
          number: sale.number,
          total,
          approvedBy,
        });
        if (credit || cod)
          await refreshReceivableAlert(tx, sale.id, actor.branchId);
        if (Number(sale.discountTotal) > 0) {
          await unusualDiscountAlerts(tx, sale);
          await audit(
            tx,
            actor,
            "discount_approved",
            "sale",
            sale.id,
            undefined,
            {
              actor: { id: actor.id, name: actor.name, role: actor.role },
              rule: discountRule,
              authorizer: discountAuthorizer
                ? {
                    id: discountAuthorizer.id,
                    name: discountAuthorizer.name,
                    role: discountAuthorizer.role.name,
                  }
                : { id: actor.id, name: actor.name, role: actor.role },
              reason: input.discountReason,
              discount: sale.discountTotal,
            },
          );
        }
        return tx.sale.findUniqueOrThrow({
          where: { id: sale.id },
          include: { items: true, payments: true },
        });
      },
      { timeout: MONEY_TRANSACTION.timeout },
    );
    notify(this.db, "sale", result.id);
    // Aviso sin bloquear (la regla del 15 % no está decidida): no revela el
    // costo, sólo que lo cobrado no lo cubre.
    return safe(
      d(result.total).lt(result.costTotal)
        ? { ...result, belowCost: true }
        : result,
      actor,
    );
  }
  @Post("sales") @Permit("sale:write") @RequireTerminal() sale(
    @Body() body: unknown,
    @CurrentUser() actor: Actor,
  ) {
    return this.complete(actor, parse(saleSchema, body));
  }
  @Post("sales/sync")
  @RequireTerminal()
  @Permit("sale:write")
  async sync(@Body() body: unknown, @CurrentUser() actor: Actor) {
    // Cada venta se valida por separado: una con datos inválidos queda como
    // conflicto, con su alerta, y no impide sincronizar las demás ventas que
    // la caja ya entregó (R9-dinero-5-pos).
    const input = parse(
      z.object({
        sales: z.array(z.object({ offlineUuid: uuid }).passthrough()).max(100),
      }),
      body,
    );
    const results = [];
    // N-M3: la base no respondió; las ventas que faltan se devuelven como
    // reintentables sin intentarlas (cada intento esperaría el tiempo del pool).
    let databaseDown = false;
    for (const sale of input.sales)
      try {
        if (databaseDown) throw databaseUnavailable();
        const valid = saleSchema.safeParse(sale);
        if (!valid.success)
          bad(
            "Revisa los campos: " +
              valid.error.issues
                .slice(0, 5)
                .map((i) => fieldLabel(i.path) + " " + i.message)
                .join("; ") +
              ".",
          );
        const completed = await this.complete(actor, valid.data, true);
        await this.db.alert.updateMany({
          where: {
            key: "offline:" + sale.offlineUuid,
            status: { not: "resolved" },
          },
          data: { status: "resolved" },
        });
        results.push({
          offlineUuid: sale.offlineUuid,
          status: "synced",
          sale: completed,
        });
      } catch (e: any) {
        const message = safeErrorMessage(e);
        if (e instanceof OfflineSaleDiscardedError) {
          // Ya descartada por gerencia: rechazo idempotente, sin reabrir la
          // alerta ni registrar otro conflicto.
          results.push({
            offlineUuid: sale.offlineUuid,
            status: "conflict",
            discarded: true,
            message,
          });
          continue;
        }
        // N-M3: un error transitorio (503 DB_UNAVAILABLE, interbloqueo,
        // P2028/P2024…) NO es un conflicto offline: sin alerta, sin bitácora
        // de conflicto y sin pedir revisión. La cola local conserva la venta
        // «pendiente» y la reenvía con el mismo UUID (idempotente).
        if (isTransientDbError(e)) {
          if (isDatabaseDown(e)) databaseDown = true;
          results.push({
            offlineUuid: sale.offlineUuid,
            status: "retry",
            message: TRANSIENT_SYNC_MESSAGE,
          });
          continue;
        }
        // Un error de programación o de infraestructura también se devuelve
        // como conflicto (el contrato no cambia: la venta sigue en la cola y
        // gerencia la revisa), pero ahora deja rastro: el stack va a la consola
        // y a Sentry. Sin esto sólo se veía una alerta con un mensaje genérico.
        if (isUnexpectedError(e)) {
          // Al registro sólo va el resumen seguro (B7): el error completo
          // puede traer datos de la venta y del cliente. Sentry recibe el
          // error con su propio filtro (captureApiException).
          console.error(
            "[ventas/sync] Error inesperado al sincronizar la venta offline " +
              sale.offlineUuid +
              ": " +
              safeErrorSummary(e),
          );
          captureApiException(e, "sales");
        }
        results.push({
          offlineUuid: sale.offlineUuid,
          status: "conflict",
          message,
        });
        await this.db.$transaction(async (tx) => {
          await tx.alert.upsert({
            where: tenantUnique("key", "offline:" + sale.offlineUuid),
            create: {
              key: "offline:" + sale.offlineUuid,
              type: "offline_conflict",
              severity: "high",
              entityId: sale.offlineUuid,
              message: "Venta offline pendiente: " + message,
              branchId: actor.branchId,
            },
            update: {
              message: "Venta offline pendiente: " + message,
              status: "new",
            },
          });
          const ownership = await tx.auditLog.findFirst({
            where: {
              action: "offline_sale_conflict",
              entity: "offline_sale",
              entityId: sale.offlineUuid,
              userId: actor.id,
              branchId: actor.branchId,
            },
          });
          if (!ownership) {
            const attempted = sale as any;
            const paymentTotal = money(
              (Array.isArray(attempted.payments)
                ? attempted.payments
                : []
              ).reduce(
                (sum: number, payment: any) =>
                  sum +
                  (Number.isFinite(Number(payment?.amount))
                    ? Number(payment.amount)
                    : 0),
                0,
              ),
            );
            const attemptedExpectedTotal = Number.isFinite(
              Number(attempted.expectedTotal),
            )
              ? money(Number(attempted.expectedTotal))
              : paymentTotal;
            await audit(
              tx,
              actor,
              "offline_sale_conflict",
              "offline_sale",
              sale.offlineUuid,
              undefined,
              {
                paymentTotal,
                attemptedExpectedTotal,
                // N8: qué se vendió, por si se borran los datos del navegador
                // antes de que gerencia la descarte.
                detail: offlineSaleEvidence(attempted),
                // #4: la venta tal como la validó el servidor, sin el PIN.
                // Con ella la revisión registra la venta real si se entregó.
                sale: (() => {
                  const valid = saleSchema.safeParse(attempted);
                  if (!valid.success) return null;
                  const { managerPin: ignoredPin, ...stored } = valid.data;
                  void ignoredPin;
                  // N8: nunca la referencia ni el banco del pago. Una venta
                  // con transferencia no se registra desde la revisión.
                  return {
                    ...stored,
                    payments: stored.payments.map(
                      ({ reference, bank, ...payment }: any) => {
                        void reference;
                        void bank;
                        return payment;
                      },
                    ),
                  };
                })(),
                // Sólo una caja propia de esta sucursal se guarda como evidencia.
                cashSessionId:
                  typeof attempted.cashSessionId === "string" &&
                  z.string().uuid().safeParse(attempted.cashSessionId)
                    .success &&
                  (await tx.cashSession.findFirst({
                    where: {
                      id: attempted.cashSessionId,
                      branchId: actor.branchId,
                      userId: actor.id,
                    },
                    select: { id: true },
                  }))
                    ? attempted.cashSessionId
                    : null,
              },
            );
          }
        });
      }
    return { results };
  }
  @Get("sales")
  @Permit("sale:write")
  async list(
    @CurrentUser() actor: Actor,
    @Query() query: Record<string, string>,
  ) {
    const filters = parse(
      z.object({
        q: z.string().trim().max(80).optional(),
        date: z
          .string()
          .regex(/^\d{4}-\d{2}-\d{2}$/)
          .optional(),
      }),
      query,
    );
    let createdAt: { gte: Date; lte: Date } | undefined;
    if (filters.date) {
      // República Dominicana no cambia de horario: estos límites representan
      // exactamente el día que el administrador eligió en la tienda.
      const gte = new Date(filters.date + "T00:00:00-04:00");
      const lte = new Date(filters.date + "T23:59:59.999-04:00");
      if (
        !Number.isFinite(+gte) ||
        !Number.isFinite(+lte) ||
        gte.toLocaleDateString("en-CA", {
          timeZone: BUSINESS_TIME_ZONE,
        }) !== filters.date
      )
        bad("Fecha inválida.");
      createdAt = { gte, lte };
    }
    const rows = await this.db.sale.findMany({
      where: {
        branchId: actor.branchId,
        ...(can(actor.permissions, "sale:manage")
          ? {}
          : { sellerId: actor.id }),
        ...(filters.q
          ? { number: { contains: filters.q, mode: "insensitive" as const } }
          : {}),
        ...(createdAt ? { createdAt } : {}),
      },
      include: {
        items: { include: { variant: { include: { product: true } } } },
        payments: true,
        returns: true,
        customer: { select: { name: true } },
        voidRequests: { orderBy: { requestedAt: "desc" }, take: 1 },
      },
      orderBy: { createdAt: "desc" },
      // La búsqueda por número o fecha alcanza todo el historial sin enviar
      // cada artículo de todas las ventas en una sola respuesta.
      take: filters.q || filters.date ? 500 : 100,
    });
    const blind = await blindSalesScope(this.db, actor);
    return rows.map((sale) => {
      const dto = saleHistoryDto(sale, actor);
      return inBlindScope(blind, sale) ? hideSaleAmounts(dto) : dto;
    });
  }
  private async voidRequestDto(id: string, actor: Actor) {
    const row = await this.db.saleVoidRequest.findFirstOrThrow({
      where: {
        id,
        branchId: actor.branchId,
        ...(can(actor.permissions, "*") ? {} : { requestedById: actor.id }),
      },
      include: {
        requester: { select: { id: true, name: true } },
        reviewer: { select: { id: true, name: true } },
        sale: {
          include: {
            customer: { select: { name: true } },
            items: { include: { variant: { include: { product: true } } } },
            payments: {
              select: {
                method: true,
                amount: true,
                status: true,
                entryType: true,
              },
            },
            returns: { select: { id: true } },
          },
        },
      },
    });
    return this.voidRequestView(
      row,
      inBlindScope(await blindSalesScope(this.db, actor), row.sale),
    );
  }

  private voidRequestView(row: any, hide = false) {
    const sale = row.sale;
    const approvalBlocker =
      sale.status !== "completed"
        ? "La venta ya está anulada."
        : sale.returns.length
          ? "La venta tiene devoluciones. Usa una devolución o revisión manual."
          : sale.payments.some(
                (p: any) =>
                  p.entryType === "installment" && p.status !== "rejected",
              )
            ? "La venta tiene abonos. Usa una devolución."
            : sale.items.some(
                  (i: any) =>
                    !Array.isArray(i.stockAllocations) ||
                    !i.stockAllocations.length,
                )
              ? "La venta no conserva el detalle de inventario necesario para anularla."
              : null;
    return {
      id: row.id,
      operationId: row.operationId,
      status: row.status,
      reasonCode: row.reasonCode,
      reason: row.reason,
      resolutionNote: row.resolutionNote,
      requestedAt: row.requestedAt,
      reviewedAt: row.reviewedAt,
      cancelledAt: row.cancelledAt,
      requester: row.requester,
      reviewer: row.reviewer,
      approvalBlocker,
      sale: {
        id: sale.id,
        number: sale.number,
        status: sale.status,
        total: hide ? null : sale.total,
        ...(hide ? { hiddenUntilClose: true } : {}),
        createdAt: sale.createdAt,
        customer: sale.customer?.name ?? null,
        items: sale.items.map((i: any) => ({
          name: i.variant.product.name,
          sku: i.variant.sku,
          qty: i.qty,
          lineTotal: hide ? null : i.lineTotal,
        })),
        payments: hide
          ? []
          : sale.payments.map((p: any) => ({
              method: p.method,
              amount: p.amount,
              status: p.status,
              entryType: p.entryType,
            })),
      },
    };
  }

  @Get("void-requests")
  @Permit("sale:write")
  async voidRequests(
    @Query("status") status: string,
    @CurrentUser() actor: Actor,
  ) {
    const filter =
      status === "all" || !status
        ? {}
        : {
            status: parse(
              z.enum(["pending", "approved", "rejected", "cancelled"]),
              status,
            ),
          };
    const rows = await this.db.saleVoidRequest.findMany({
      where: {
        branchId: actor.branchId,
        ...filter,
        ...(can(actor.permissions, "*") ? {} : { requestedById: actor.id }),
      },
      include: {
        requester: { select: { id: true, name: true } },
        reviewer: { select: { id: true, name: true } },
        sale: {
          include: {
            customer: { select: { name: true } },
            items: { include: { variant: { include: { product: true } } } },
            payments: {
              select: {
                method: true,
                amount: true,
                status: true,
                entryType: true,
              },
            },
            returns: { select: { id: true } },
          },
        },
      },
      orderBy: { requestedAt: "desc" },
      take: 100,
    });
    const blind = await blindSalesScope(this.db, actor);
    return rows.map((row) =>
      this.voidRequestView(row, inBlindScope(blind, row.sale)),
    );
  }

  @Post("sales/:id/void-requests")
  @RequireTerminal()
  @Permit("sale:write")
  async requestVoid(
    @Param("id") id: string,
    @Body() body: unknown,
    @CurrentUser() actor: Actor,
  ) {
    if (can(actor.permissions, "*"))
      denied("Administración puede anular directamente desde la venta.");
    const saleId = parse(uuid, id);
    const data = parse(
      z.object({
        operationId: uuid,
        reasonCode: z.enum([
          "customer_request",
          "duplicate",
          "payment_error",
          "item_error",
          "other",
        ]),
        reason: z.string().trim().min(8).max(500),
      }),
      body,
    );
    const result = await moneyDb(this.db).$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${"sale-void:" + saleId}))`;
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${"sale-void-operation:" + data.operationId}))`;
      const previous = await tx.saleVoidRequest.findUnique({
        where: tenantUnique("operationId", data.operationId),
      });
      if (previous) {
        if (
          previous.saleId === saleId &&
          previous.requestedById === actor.id &&
          previous.branchId === actor.branchId
        )
          return previous;
        conflict(
          "Este identificador de operación ya se usó en otra solicitud.",
        );
      }
      const sale = await tx.sale.findFirstOrThrow({
        where: {
          id: saleId,
          branchId: actor.branchId,
          sellerId: actor.id,
          status: "completed",
          cashSession: { userId: actor.id },
        },
      });
      if (
        await tx.saleVoidRequest.findFirst({
          where: { saleId, status: "pending" },
        })
      )
        conflict("Ya hay una solicitud pendiente para esta venta.");
      const row = await tx.saleVoidRequest.create({
        data: {
          saleId,
          branchId: actor.branchId,
          requestedById: actor.id,
          operationId: data.operationId,
          reasonCode: data.reasonCode,
          reason: data.reason,
        },
      });
      await tx.alert.create({
        data: {
          key: "sale-void-request:" + row.id,
          type: "sale_void_request",
          severity: "high",
          entityId: row.id,
          branchId: actor.branchId,
          message: `Solicitud de anulación de la factura ${sale.number}. Revisión pendiente.`,
        },
      });
      await audit(tx, actor, "request", "sale_void_request", row.id, null, {
        saleId,
        status: "pending",
        reasonCode: data.reasonCode,
        reason: data.reason,
      });
      return row;
    }, MONEY_TRANSACTION);
    notify(this.db, "void_request", result.id);
    return this.voidRequestDto(result.id, actor);
  }

  @Post("void-requests/:id/cancel")
  @HttpCode(200)
  @Permit("sale:write")
  async cancelVoidRequest(
    @Param("id") id: string,
    @CurrentUser() actor: Actor,
  ) {
    const requestId = parse(uuid, id);
    await moneyDb(this.db).$transaction(async (tx) => {
      const found = await tx.saleVoidRequest.findFirstOrThrow({
        where: {
          id: requestId,
          branchId: actor.branchId,
          requestedById: actor.id,
        },
      });
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${"sale-void:" + found.saleId}))`;
      const row = await tx.saleVoidRequest.findUniqueOrThrow({
        where: { id: requestId },
      });
      if (row.status === "cancelled") return;
      if (row.status !== "pending")
        conflict("La solicitud ya no está pendiente.");
      await tx.saleVoidRequest.update({
        where: { id: requestId },
        data: {
          status: "cancelled",
          cancelledAt: new Date(),
        },
      });
      await tx.alert.updateMany({
        where: {
          key: "sale-void-request:" + requestId,
          branchId: actor.branchId,
        },
        data: { status: "resolved" },
      });
      await audit(
        tx,
        actor,
        "cancel",
        "sale_void_request",
        requestId,
        { status: "pending" },
        { status: "cancelled" },
      );
    }, MONEY_TRANSACTION);
    return this.voidRequestDto(requestId, actor);
  }

  @Post("void-requests/:id/reject")
  @HttpCode(200)
  @Permit("*")
  async rejectVoidRequest(
    @Param("id") id: string,
    @Body() body: unknown,
    @CurrentUser() actor: Actor,
  ) {
    const requestId = parse(uuid, id);
    const { note } = parse(
      z.object({ note: z.string().trim().min(8).max(500) }),
      body,
    );
    await moneyDb(this.db).$transaction(async (tx) => {
      const found = await tx.saleVoidRequest.findFirstOrThrow({
        where: {
          id: requestId,
          branchId: actor.branchId,
        },
      });
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${"sale-void:" + found.saleId}))`;
      const row = await tx.saleVoidRequest.findUniqueOrThrow({
        where: { id: requestId },
      });
      if (row.status !== "pending")
        conflict("La solicitud ya no está pendiente.");
      if (row.requestedById === actor.id)
        denied("No puedes revisar tu propia solicitud.");
      await tx.saleVoidRequest.update({
        where: { id: requestId },
        data: {
          status: "rejected",
          reviewedById: actor.id,
          reviewedAt: new Date(),
          resolutionNote: note,
        },
      });
      await tx.alert.updateMany({
        where: {
          key: "sale-void-request:" + requestId,
          branchId: actor.branchId,
        },
        data: { status: "resolved" },
      });
      await audit(
        tx,
        actor,
        "reject",
        "sale_void_request",
        requestId,
        { status: "pending" },
        { status: "rejected", note },
      );
    }, MONEY_TRANSACTION);
    return this.voidRequestDto(requestId, actor);
  }

  @Post("void-requests/:id/approve")
  @HttpCode(200)
  @RequireTerminal()
  @Permit("*")
  async approveVoidRequest(
    @Param("id") id: string,
    @CurrentUser() actor: Actor,
  ) {
    const requestId = parse(uuid, id);
    const saleId = await moneyDb(this.db).$transaction(async (tx) => {
      const found = await tx.saleVoidRequest.findFirstOrThrow({
        where: {
          id: requestId,
          branchId: actor.branchId,
        },
      });
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${"sale-void:" + found.saleId}))`;
      const row = await tx.saleVoidRequest.findUniqueOrThrow({
        where: { id: requestId },
      });
      if (row.status !== "pending")
        conflict("La solicitud ya no está pendiente.");
      if (row.requestedById === actor.id)
        denied("No puedes aprobar tu propia solicitud de anulación.");
      await this.voidSaleTx(tx, row.saleId, "Solicitud: " + row.reason, actor);
      return row.saleId;
    }, MONEY_TRANSACTION);
    notify(this.db, "sale_voided", saleId);
    return this.voidRequestDto(requestId, actor);
  }

  // Orden de la dueña (15-oct y 18-oct): marcar o desmarcar «al por mayor»
  // después de la venta, hasta 7 días. El incentivo se ajusta con una entrada
  // (lo ya acreditado no se borra) y lo que falte por cobrar usa la marca.
  @Post("sales/:id/mark-wholesale")
  @RequireTerminal()
  @Permit("*")
  async markWholesale(
    @Param("id") id: string,
    @Body() body: unknown,
    @CurrentUser() actor: Actor,
  ) {
    const saleId = parse(uuid, id);
    const data = parse(
      z.object({ reason, wholesale: z.boolean().default(true) }),
      body ?? {},
    );
    return moneyDb(this.db).$transaction(async (tx) => {
      const sale = await editableSale(tx, saleId, actor);
      if (sale.wholesale === data.wholesale)
        return { number: sale.number, wholesale: sale.wholesale };
      await tx.sale.update({
        where: { id: saleId },
        data: { wholesale: data.wholesale },
      });
      await tx.incentiveEntry.updateMany({
        where: { saleId, kind: "sale" },
        data: { wholesale: data.wholesale },
      });
      await syncCreditIncentives(
        tx,
        actor,
        saleId,
        "collection",
        randomUUID(),
        undefined,
        true,
      );
      await audit(
        tx,
        actor,
        data.wholesale ? "wholesale_marked_later" : "wholesale_unmarked",
        "sale",
        saleId,
        { wholesale: sale.wholesale },
        { number: sale.number, wholesale: data.wholesale, reason: data.reason },
      );
      return { number: sale.number, wholesale: data.wholesale };
    }, MONEY_TRANSACTION);
  }

  // Orden de la dueña (18-oct): corregir la vendedora de una factura, hasta 7
  // días. No mueve dinero; el incentivo pasa entero a la nueva vendedora.
  @Post("sales/:id/seller")
  @RequireTerminal()
  @Permit("*")
  async changeSeller(
    @Param("id") id: string,
    @Body() body: unknown,
    @CurrentUser() actor: Actor,
  ) {
    const saleId = parse(uuid, id);
    const data = parse(z.object({ sellerId: uuid, reason }), body);
    return moneyDb(this.db).$transaction(async (tx) => {
      const sale = await editableSale(tx, saleId, actor);
      if (sale.sellerId === data.sellerId)
        return { number: sale.number, sellerId: sale.sellerId };
      const seller = await tx.user.findFirst({
        where: { id: data.sellerId, branchId: actor.branchId, active: true },
        include: { role: true },
      });
      if (!seller || !can(seller.role.permissions, "sale:write"))
        bad("Elige una vendedora activa de esta sucursal.");
      await tx.sale.update({
        where: { id: saleId },
        data: { sellerId: seller.id },
      });
      await moveSaleIncentives(tx, saleId, actor.branchId, seller.id);
      await audit(
        tx,
        actor,
        "sale_seller_changed",
        "sale",
        saleId,
        { sellerId: sale.sellerId },
        {
          number: sale.number,
          sellerId: seller.id,
          sellerName: seller.name,
          reason: data.reason,
        },
      );
      return {
        number: sale.number,
        sellerId: seller.id,
        sellerName: seller.name,
      };
    }, MONEY_TRANSACTION);
  }

  // Recálculo de costos (dueña, 8-nov), solo lectura: ventas vigentes con
  // líneas a costo 0 de variantes que ya tienen costo, con el costo actual de
  // la variante como propuesta. Margen = (total − costo) / total, sin restar
  // ITBIS. Aplicar es aparte (POST sales/:id/items/:itemId/cost, con PIN).
  @Get("reports/cost-recalc")
  @Permit("profit:read")
  async costRecalc(
    @Query() query: Record<string, string>,
    @CurrentUser() actor: Actor,
  ) {
    if (actor.role === "seller") denied();
    // Fecha real (2026-13-45 no): un Date inválido llegaba a Prisma como 500.
    const day = z
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}$/)
      .refine((v) => {
        const t = new Date(v + "T12:00:00Z");
        return !isNaN(t.getTime()) && t.toISOString().slice(0, 10) === v;
      }, "fecha no válida");
    const q = parse(
      z.object({
        variantId: uuid.optional(),
        from: day.optional(),
        to: day.optional(),
      }),
      query,
    );
    // Santo Domingo no cambia de hora: UTC−4 todo el año.
    const at = (day: string, time: string) => new Date(`${day}T${time}-04:00`);
    const items = await this.db.saleItem.findMany({
      where: {
        unitCost: { lte: 0 },
        ...(q.variantId ? { variantId: q.variantId } : {}),
        variant: { costAvg: { gt: 0 }, product: { unit: { not: "servicio" } } },
        sale: {
          branchId: actor.branchId,
          status: "completed",
          createdAt: {
            ...(q.from ? { gte: at(q.from, "00:00:00") } : {}),
            ...(q.to ? { lte: at(q.to, "23:59:59.999") } : {}),
          },
        },
      },
      include: {
        sale: { include: { _count: { select: { returns: true } } } },
        variant: { include: { product: { select: { name: true } } } },
      },
      orderBy: [{ sale: { createdAt: "asc" } }, { id: "asc" }],
    });
    const margin = (total: number, cost: number) =>
      total > 0 ? money(d(total).minus(cost).div(total).times(100)) : null;
    const sales = new Map<string, any>();
    for (const i of items) {
      const allocations = Array.isArray(i.stockAllocations)
        ? (i.stockAllocations as any[])
        : [];
      const applicable =
        d(i.returnedQty).lte(0) &&
        allocations.length <= 1 &&
        !allocations.some((a) => a?.variantId && a.variantId !== i.variantId);
      const proposed = d(i.variant.costAvg);
      const delta = applicable
        ? d(money(proposed.times(i.qty))).minus(
            money(d(i.unitCost).times(i.qty)),
          )
        : d(0);
      const row = sales.get(i.saleId) ?? {
        saleId: i.saleId,
        number: i.sale.number,
        createdAt: i.sale.createdAt,
        total: Number(i.sale.total),
        costTotal: Number(i.sale.costTotal),
        // La utilidad de la fila no descuenta devoluciones: se avisa aquí.
        hasReturns: i.sale._count.returns > 0,
        delta: d(0),
        lines: [] as any[],
      };
      row.delta = row.delta.plus(delta);
      row.lines.push({
        itemId: i.id,
        variantId: i.variantId,
        sku: i.variant.sku,
        name: i.variant.product.name,
        qty: Number(i.qty),
        unitCost: Number(i.unitCost),
        proposedUnitCost: Number(proposed),
        costChange: Number(money(delta)),
        // Combos y líneas con devolución no se corrigen con la vía auditada.
        applicable,
      });
      sales.set(i.saleId, row);
    }
    const rows = [...sales.values()].map(({ delta, ...r }) => {
      const after = money(d(r.costTotal).plus(delta));
      return {
        ...r,
        costTotalAfter: after,
        profit: Number(money(d(r.total).minus(r.costTotal))),
        profitAfter: Number(money(d(r.total).minus(after))),
        margin: margin(r.total, r.costTotal),
        marginAfter: margin(r.total, after),
      };
    });
    const sum = (key: string) =>
      money(rows.reduce((a, r: any) => a.plus(r[key]), d(0)));
    const total = sum("total"),
      costTotal = sum("costTotal"),
      costTotalAfter = sum("costTotalAfter");
    return {
      sales: rows,
      totals: {
        invoices: rows.length,
        total,
        costTotal,
        costTotalAfter,
        profit: Number(money(d(total).minus(costTotal))),
        profitAfter: Number(money(d(total).minus(costTotalAfter))),
        margin: margin(total, costTotal),
        marginAfter: margin(total, costTotalAfter),
      },
    };
  }

  // Corrección del costo de una línea ya vendida (dueña, 8-nov): solo
  // administración con PIN de gerencia y motivo. Cambia el costo (y con él la
  // ganancia de los reportes); nunca totales, pagos ni el efectivo de la caja.
  @Post("sales/:id/items/:itemId/cost")
  @HttpCode(200)
  @RequireTerminal()
  @Permit("*")
  async correctItemCost(
    @Param("id") id: string,
    @Param("itemId") itemIdParam: string,
    @Body() body: unknown,
    @CurrentUser() actor: Actor,
  ) {
    const saleId = parse(uuid, id);
    const itemId = parse(uuid, itemIdParam);
    const data = parse(
      z.object({
        unitCost: moneyAmount(1000000),
        // El costo que el administrador vio: si cambió, no se reescribe.
        expectedUnitCost: z.number().nonnegative().max(1000000),
        operationId: uuid,
        confirmAbovePrice: z.boolean().optional(),
        reason: z.string().trim().min(8).max(500),
        managerPin: z.string().regex(/^\d{4,6}$/),
      }),
      body,
    );
    const approvedBy = await managerPinApproval(
      this.db,
      actor,
      data.managerPin,
    );
    return moneyDb(this.db).$transaction(async (tx) => {
      await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtext(${"item-cost:" + data.operationId}))::text AS locked`;
      // Reintento de la misma operación: devuelve lo ya hecho, sin repetir.
      const done = await tx.auditLog.findFirst({
        where: {
          action: "sale_item_cost_corrected",
          branchId: actor.branchId,
          after: { path: ["operationId"], equals: data.operationId },
        },
      });
      if (done) {
        const prior = done.after as any;
        if (done.entityId !== saleId || prior.itemId !== itemId)
          conflict("Este identificador de operación ya se usó en otra línea.");
        return {
          number: prior.number,
          itemId,
          unitCostBefore: Number((done.before as any)?.unitCost ?? 0),
          unitCost: Number(prior.unitCost),
          costTotal: Number(prior.costTotal),
          profitChange: Number(prior.profitChange),
        };
      }
      await tx.$queryRaw`SELECT id FROM "Sale" WHERE id=${saleId}::uuid AND "branchId"=${actor.branchId} FOR UPDATE`;
      const sale = await tx.sale.findFirst({
        where: { id: saleId, branchId: actor.branchId },
        include: { items: true },
      });
      if (!sale) bad("Venta no encontrada.");
      if (sale.status !== "completed")
        bad("Solo se corrige el costo de una venta vigente.");
      const item = sale.items.find((i) => i.id === itemId);
      if (!item) bad("Línea no encontrada en esta venta.");
      const allocations = Array.isArray(item.stockAllocations)
        ? (item.stockAllocations as any[])
        : [];
      // shortcut: un combo reparte su costo entre componentes; se corrige el
      // costo del componente y se vuelve a facturar si hace falta.
      if (
        allocations.length > 1 ||
        allocations.some((a) => a?.variantId && a.variantId !== item.variantId)
      )
        bad("El costo de un combo no se corrige desde aquí.");
      // Una devolución ya guardó su propio costo; cambiar la venta lo descuadra.
      if (d(item.returnedQty).gt(0))
        bad(
          "Esta línea tiene devoluciones: su costo no se corrige desde aquí.",
        );
      const before = d(item.unitCost);
      const after = d(data.unitCost);
      // No se reescribe a gusto una línea ya costeada (regla de la dueña).
      if (!before.eq(money(data.expectedUnitCost)))
        conflict(
          "El costo de esta línea cambió desde que lo viste. Vuelve a abrir la factura.",
        );
      if (before.eq(after)) bad("El costo nuevo es igual al actual.");
      const price = d(item.unitPrice);
      if (price.gt(0) && after.gt(price.times(5)))
        bad("El costo es más de 5 veces el precio de venta: revisa el número.");
      if (after.gt(price) && data.confirmAbovePrice !== true)
        bad(
          "El costo es mayor que el precio de venta. Confírmalo para guardarlo.",
        );
      const delta = d(money(after.times(item.qty))).minus(
        money(before.times(item.qty)),
      );
      const costTotal = money(d(sale.costTotal).plus(delta));
      await tx.saleItem.update({
        where: { id: item.id },
        data: {
          unitCost: money(after),
          stockAllocations: json(
            allocations.map((a) => ({ ...a, unitCost: Number(money(after)) })),
          ),
        },
      });
      await tx.sale.update({ where: { id: sale.id }, data: { costTotal } });
      // El kárdex de la salida queda con el mismo costo que la factura, salvo
      // que otra línea (o un combo) de la venta saque la misma variante: sus
      // movimientos no se distinguen y se dejan como están.
      const shared = sale.items.some(
        (o) =>
          o.id !== item.id &&
          ((o.variantId === item.variantId && o.lotId === item.lotId) ||
            (Array.isArray(o.stockAllocations) &&
              (o.stockAllocations as any[]).some(
                (a) => a?.variantId === item.variantId,
              ))),
      );
      if (!shared)
        await tx.inventoryMovement.updateMany({
          where: {
            refId: sale.id,
            type: "sale",
            variantId: item.variantId,
            lotId: item.lotId,
          },
          data: { unitCost: money(after) },
        });
      // Los servicios llevan costo 0 a propósito: no mantienen el aviso abierto.
      const pending = await tx.saleItem.count({
        where: {
          saleId: sale.id,
          unitCost: { lte: 0 },
          variant: { product: { unit: { not: "servicio" } } },
        },
      });
      if (!pending)
        await tx.alert.updateMany({
          where: { key: "zero-cost-sale:" + sale.id },
          data: { status: "resolved" },
        });
      await audit(
        tx,
        actor,
        "sale_item_cost_corrected",
        "sale",
        sale.id,
        { itemId: item.id, unitCost: before, costTotal: sale.costTotal },
        {
          number: sale.number,
          itemId: item.id,
          variantId: item.variantId,
          qty: item.qty,
          unitCost: money(after),
          costTotal,
          profitChange: money(delta.negated()),
          approvedBy,
          reason: data.reason,
          operationId: data.operationId,
        },
      );
      return {
        number: sale.number,
        itemId: item.id,
        unitCostBefore: Number(before),
        unitCost: Number(money(after)),
        costTotal: Number(costTotal),
        profitChange: Number(money(delta.negated())),
      };
    }, MONEY_TRANSACTION);
  }

  // Orden de la dueña (23-oct): corregir el método de un pago mal marcado al
  // cobrar (p. ej. efectivo que era contraentrega), aunque la caja ya cerró.
  // Mismo monto, misma venta, sin tocar inventario ni vendedora; la caja de
  // ese pago recalcula lo esperado y su diferencia.
  @Post("sales/:id/payments/:paymentId/correct-method")
  @RequireTerminal()
  @Permit("*")
  async correctPaymentMethod(
    @Param("id") id: string,
    @Param("paymentId") paymentIdParam: string,
    @Body() body: unknown,
    @CurrentUser() actor: Actor,
  ) {
    const saleId = parse(uuid, id);
    const paymentId = parse(uuid, paymentIdParam);
    const data = parse(
      z.object({
        method: z.enum(["cash", "card", "transfer", "cod", "credit"]),
        bank: z.string().trim().max(80).optional(),
        reference: z.string().trim().max(120).optional(),
        receivableKind: z.enum(["credit", "cod"]).optional(),
        // D9: si el cobro no está en ninguna caja y pasa a efectivo, se dice
        // qué caja recibió el efectivo o que lo recibió la dueña.
        cashSessionId: uuid.optional(),
        ownerConfirmed: z.boolean().optional(),
        reason,
      }),
      body,
    );
    if (data.method === "transfer" && (!data.bank || !data.reference))
      bad("Escribe el banco y la referencia de la transferencia.");
    const receivable = (m: string) => m === "cod" || m === "credit";
    const result = await moneyDb(this.db).$transaction(async (tx) => {
      // Orden fijo de bloqueos: cajas (por id) antes que venta. También la del
      // pago: si ya cerró, su cuadre se recalcula abajo (H07, choque con verificar).
      const peek = await tx.payment.findFirst({
        where: { id: paymentId, saleId, sale: { branchId: actor.branchId } },
        select: { cashSessionId: true },
      });
      const cashIds = [
        peek?.cashSessionId,
        data.method === "cash" ? data.cashSessionId : null,
      ].filter((v): v is string => !!v);
      for (const cashId of [...new Set(cashIds)].sort())
        await tx.$queryRaw`SELECT id FROM "CashSession" WHERE id=${cashId}::uuid FOR UPDATE`;
      const sale = await editableSale(tx, saleId, actor);
      // Antes de leerlo: una subida de foto a la vez no puede cambiar el pago
      // entre esta lectura y su evidencia (N1-029).
      await tx.$queryRaw`SELECT id FROM "Payment" WHERE id=${paymentId}::uuid AND "saleId"=${saleId}::uuid FOR UPDATE`;
      const payments = await tx.payment.findMany({ where: { saleId } });
      const payment = payments.find((p) => p.id === paymentId);
      if (
        !payment ||
        (payment.entryType !== "sale" && payment.entryType !== "installment")
      )
        bad("Pago no encontrado en esta venta.");
      if (payment.cashSessionId !== peek?.cashSessionId)
        conflict("El pago cambió de caja. Actualiza la venta y vuelve a intentarlo.");
      // 29-oct: también un COBRO (abono o contraentrega cobrada) mal marcado,
      // p. ej. efectivo que fue transferencia (FS-328). Un cobro solo se mueve
      // entre efectivo, tarjeta y transferencia: nunca pasa a crédito ni a
      // contraentrega, que son deuda.
      const collection = payment.entryType === "installment";
      if (payment.method === data.method)
        return { number: sale.number, method: payment.method };
      if (
        !["cash", "card", "transfer", "cod", "credit"].includes(payment.method)
      )
        bad("Este pago no se puede corregir.");
      if (payment.currency === "USD")
        bad(
          "Este pago se recibió en dólares; no se puede cambiar de método. Si fue un error, anula la venta o haz una devolución.",
        );
      if (payment.status === "rejected")
        bad("Este pago fue rechazado; no se puede corregir.");
      if (collection) {
        if (
          !["cash", "card"].includes(payment.method) ||
          !["cash", "card", "transfer"].includes(data.method)
        )
          bad(
            "Un cobro solo se corrige entre efectivo, tarjeta y transferencia, y solo si hoy está en efectivo o tarjeta. Una transferencia se rechaza o se corrige con su banco y referencia.",
          );
        if (payment.status !== "ok")
          bad("Este cobro no está aplicado; no se puede corregir.");
      } else {
        if (
          payments.some(
            (p) => p.entryType === "installment" && p.status !== "rejected",
          )
        )
          bad("La venta ya tiene cobros registrados; no se puede corregir.");
        if (await tx.saleReturn.count({ where: { saleId } }))
          bad("La venta tiene devoluciones; no se puede corregir.");
      }
      // D9 (auditoría 19-nov): efectivo sin caja no lo controla ningún cuadre.
      let cashTarget: { id: string; userId: string } | null = null;
      let ownerCash = false;
      if (data.method === "cash" && !payment.cashSessionId) {
        if (data.cashSessionId) {
          cashTarget = await tx.cashSession.findFirst({
            where: { id: data.cashSessionId, branchId: actor.branchId },
            select: { id: true, userId: true },
          });
          if (!cashTarget) bad("Esa caja no existe en esta sucursal.");
        } else if (data.ownerConfirmed === true) ownerCash = true;
        else
          bad(
            "Este cobro no está en ninguna caja. Indica la caja que recibió el efectivo o márcalo como efectivo que recibió la dueña.",
          );
      }
      const sessionId = payment.cashSessionId ?? cashTarget?.id ?? null;
      const settings = await tx.settings.findUnique({
        where: tenantUnique("id", actor.branchId),
      });
      const config = settings?.data as any;
      const amount = d(payment.amount);
      // Un cobro en efectivo/tarjeta ya descontó la deuda; una transferencia
      // solo la descuenta al verificarse. Al pasar a transferencia la deuda
      // vuelve hasta que se verifique (si no, se descontaría dos veces).
      const balanceChange = collection
        ? d(data.method === "transfer" ? amount : 0)
        : d(receivable(data.method) ? amount : 0).minus(
            receivable(payment.method) ? amount : 0,
          );
      const balance = money(d(sale.creditBalance).plus(balanceChange));
      // D3: el comprobante es de la transferencia; no sigue al pago corregido.
      const proofEvidenceIds =
        payment.method === "transfer" ? await keepProof(tx, actor, payment) : [];
      await tx.payment.update({
        where: { id: payment.id },
        data: {
          ...(proofEvidenceIds.length ? { proofUrl: null } : {}),
          method: data.method,
          tendered: payment.amount,
          change: 0,
          bank: data.method === "transfer" ? data.bank : null,
          reference: ownerCash
            ? (
                OWNER_CASH_MARK + (data.reference ? " · " + data.reference : "")
              ).slice(0, 100)
            : data.reference || null,
          ...(cashTarget
            ? { cashSessionId: cashTarget.id, receivedById: cashTarget.userId }
            : {}),
          ...(ownerCash ? { receivedById: actor.id } : {}),
          feeAmount:
            data.method === "card"
              ? money(
                  amount
                    .times(
                      await cardFeePercentAt(tx, actor, payment.createdAt, config),
                    )
                    .div(100),
                )
              : 0,
          status:
            data.method === "transfer"
              ? "pending_verification"
              : receivable(data.method)
                ? "pending"
                : "ok",
        },
      });
      await tx.sale.update({
        where: { id: saleId },
        data: {
          creditBalance: balance,
          // Si el saldo vuelve a ser deuda, la cuenta deja de estar cerrada.
          ...(collection && Number(balance) > 0
            ? { creditClosedAt: null, creditClosedById: null }
            : {}),
          // Revisión 25-oct #9: con saldo pendiente el incentivo llega al
          // cobrar, como en una venta a crédito o contraentrega. No se apaga:
          // así devoluciones y anulaciones descuentan lo acreditado de verdad.
          incentiveOnCollection:
            sale.incentiveOnCollection || Number(balance) > 0,
          receivableKind:
            Number(balance) > 0
              ? (data.receivableKind ??
                (receivable(data.method) ? data.method : sale.receivableKind) ??
                null)
              : null,
        },
      });
      if (payment.method === "transfer")
        await resolveTransferAlert(tx, payment.id);
      if (data.method === "transfer")
        await tx.alert.upsert({
          where: tenantUnique("key", "transfer:" + payment.id),
          create: {
            key: "transfer:" + payment.id,
            type: "transfer_pending",
            severity: "high",
            entityId: saleId,
            branchId: actor.branchId,
            message:
              `Transferencia de ${sale.number} por RD$ ${formatAmount(Number(payment.amount))} sin verificar · ` +
              `${data.bank} · ref. ${data.reference}`,
          },
          update: {},
        });
      await refreshReceivableAlert(tx, saleId, actor.branchId);
      // El incentivo sigue al saldo (lo ya acreditado se ajusta con una
      // entrada), igual que al marcar «al por mayor».
      if (!balanceChange.isZero())
        await syncCreditIncentives(
          tx,
          actor,
          saleId,
          "collection",
          randomUUID(),
          undefined,
          true,
        );
      let differences: unknown = null;
      if (sessionId) {
        const session = await tx.cashSession.findUniqueOrThrow({
          where: { id: sessionId },
        });
        if (session.closedAt) {
          differences = await refreshClosedCash(tx, session);
          await closedCashChanged(tx, actor, session, {
            ref: "method:" + payment.id,
            what: `en la venta ${sale.number}, un pago de RD$ ${formatAmount(Number(payment.amount))} pasó de ${payment.method} a ${data.method}`,
            reason: data.reason,
            differences,
          });
        } else if (session.userId !== actor.id) {
          // D2 (Marcos, 21-dic): todo cambio de medio en la caja abierta de otra
          // persona avisa. Sin cifras (caja ciega); el detalle, en la bitácora.
          const cashier = await tx.user.findUnique({
            where: { id: session.userId },
            select: { name: true },
          });
          const message =
            `Caja abierta de ${cashier?.name ?? "otra persona"}: ${actor.name} pasó un pago de la venta ${sale.number} ` +
            `de ${METHOD_WORD[payment.method]} a ${METHOD_WORD[data.method]}. Revísalo antes del cierre; el detalle está en la bitácora.`;
          const key = "cash-open-corrected:" + payment.id;
          await tx.alert.upsert({
            where: tenantUnique("key", key),
            create: {
              key,
              type: "cash_open_corrected",
              severity: "high",
              entityId: session.id,
              branchId: actor.branchId,
              message,
            },
            update: { message, status: "new" },
          });
        }
      }
      await audit(
        tx,
        actor,
        "payment_method_corrected",
        "sale",
        saleId,
        {
          paymentId: payment.id,
          method: payment.method,
          status: payment.status,
          bank: payment.bank,
          reference: payment.reference,
          cashSessionId: payment.cashSessionId,
          receivedById: payment.receivedById,
          ...(proofEvidenceIds.length ? { proofEvidenceIds } : {}),
          creditBalance: sale.creditBalance,
        },
        {
          number: sale.number,
          paymentId: payment.id,
          entryType: payment.entryType,
          method: data.method,
          amount: payment.amount,
          creditBalance: balance,
          cashSessionId: sessionId,
          ...(ownerCash ? { ownerCash: true } : {}),
          differences,
          reason: data.reason,
        },
      );
      return {
        number: sale.number,
        method: data.method,
        creditBalance: Number(balance),
        cashSessionId: sessionId,
        differences,
      };
    }, MONEY_TRANSACTION);
    return result;
  }

  // 20-nov (caso FS-0000999, caja ya cerrada): se tecleó US$ 2,360
  // en vez de US$ 40 y la tarjeta no quedó en la factura. Reemplaza TODOS los
  // pagos de una venta completada por un conjunto validado (suma de lo
  // aplicado = total). Solo administración, con motivo; si toca una caja
  // cerrada exige `ownerConfirmed` y recalcula su cierre con aviso y
  // bitácora (antes/después). No toca artículos, inventario ni incentivos.
  @Post("sales/:id/payments/replace")
  @RequireTerminal()
  @Permit("*")
  async replacePayments(
    @Param("id") id: string,
    @Body() body: unknown,
    @CurrentUser() actor: Actor,
  ) {
    const saleId = parse(uuid, id);
    const data = parse(
      z.object({
        payments: z.array(replacementPayment).min(1).max(10),
        reason,
        ownerConfirmed: z.boolean().optional(),
        // Las transferencias tienen su flujo (corregir, verificar, rechazar).
        allowTransfer: z.boolean().optional(),
        operationId: uuid.optional(),
      }),
      body,
    );
    return moneyDb(this.db).$transaction(async (tx) => {
      if (data.operationId) {
        await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtext(${"op:" + data.operationId}))::text AS locked`;
        const done = await tx.auditLog.findFirst({
          where: {
            action: "sale_payments_replaced",
            after: { path: ["operationId"], equals: data.operationId },
          },
          select: { entityId: true },
        });
        if (done)
          conflict(
            done.entityId === saleId
              ? "Esta corrección ya se aplicó (misma clave de operación). Actualiza la venta."
              : "La clave de la operación ya corresponde a otra venta.",
          );
      }
      // Orden fijo de bloqueos: cajas (por id) antes que venta, como al
      // corregir el método o mover de caja.
      const peek = await tx.sale.findFirst({
        where: { id: saleId, branchId: actor.branchId },
        select: {
          cashSessionId: true,
          payments: { select: { cashSessionId: true } },
        },
      });
      if (!peek) bad("Venta no encontrada.");
      // Las cajas de la venta: las de sus pagos y la de la venta. Los pagos
      // nuevos solo pueden ir a una de ellas.
      const sessionIds = (
        rows: { cashSessionId: string | null }[],
        saleSession: string | null,
      ) =>
        [
          ...new Set(
            [...rows.map((p) => p.cashSessionId), saleSession].filter(
              (v): v is string => !!v,
            ),
          ),
        ].sort();
      const ids = sessionIds(peek.payments, peek.cashSessionId);
      for (const p of data.payments)
        if (p.cashSessionId && !ids.includes(p.cashSessionId))
          bad(
            "Los pagos nuevos solo pueden ir a una caja de esta venta (la de la venta o la de sus pagos).",
          );
      for (const sessionId of ids)
        await tx.$queryRaw`SELECT id FROM "CashSession" WHERE id=${sessionId}::uuid FOR UPDATE`;
      const sale = await editableSale(tx, saleId, actor);
      await tx.$queryRaw`SELECT id FROM "Payment" WHERE "saleId"=${saleId}::uuid FOR UPDATE`;
      const old = await tx.payment.findMany({
        where: { saleId },
        orderBy: { createdAt: "asc" },
      });
      // Con la venta y sus pagos ya bloqueados: si cambiaron sus cajas (otra
      // operación entre la lectura y el bloqueo), no se sigue.
      if (sessionIds(old, sale.cashSessionId).join() !== ids.join())
        conflict("Los pagos de la venta cambiaron. Actualiza la venta.");
      if (old.some((p) => p.entryType !== "sale"))
        bad(
          "La venta tiene cobros (abonos o contraentrega cobrada); sus pagos no se reemplazan por aquí.",
        );
      if (old.some((p) => !["cash", "card", "transfer"].includes(p.method)))
        bad(
          "La venta tiene crédito, contraentrega o nota de crédito; sus pagos no se reemplazan por aquí.",
        );
      if (old.some((p) => p.status === "rejected"))
        bad("La venta tiene un pago rechazado; no se reemplazan sus pagos.");
      if (Number(sale.creditBalance) !== 0)
        bad("La venta tiene saldo por cobrar; no se reemplazan sus pagos.");
      if (await tx.saleReturn.count({ where: { saleId } }))
        bad("La venta tiene devoluciones; no se reemplazan sus pagos.");
      if (
        !data.allowTransfer &&
        [...old, ...data.payments].some((p) => p.method === "transfer")
      )
        bad(
          "Las transferencias tienen su flujo propio (corregir, verificar o rechazar). Para incluirlas aquí envía allowTransfer: true.",
        );
      const settings = await tx.settings.findUnique({
        where: tenantUnique("id", actor.branchId),
      });
      const config = settings?.data as any;
      // Tasas válidas: las de los pagos en US$ de la venta y la de hoy.
      const rates = [
        ...old.filter((p) => p.usdRate).map((p) => Number(p.usdRate)),
        ...(Number(config?.usdRate) > 0
          ? [d(Number(config.usdRate)).toDecimalPlaces(4).toNumber()]
          : []),
      ];
      const rows = normalizeReplacementPayments(
        Number(sale.total),
        data.payments,
        [...new Set(rates)],
      );
      const sessions = await tx.cashSession.findMany({
        where: { id: { in: ids } },
      });
      if (ids.length !== sessions.length) bad("Esa caja no existe.");
      for (const s of sessions) {
        if (s.branchId !== actor.branchId)
          bad("Esa caja no existe en esta sucursal.");
        if (!s.closedAt && s.userId !== actor.id)
          bad(
            "Una caja de esta venta está abierta y es de otra persona: espera a que la cierre.",
          );
      }
      const closed = sessions.filter((s) => s.closedAt);
      if (closed.length && data.ownerConfirmed !== true)
        bad(
          "La venta toca una caja cerrada: confirma con la dueña y envía ownerConfirmed: true.",
        );
      for (const r of rows)
        if (r.method === "cash" && !(r.cashSessionId ?? sale.cashSessionId))
          bad("El efectivo debe quedar en una caja: indica cashSessionId.");
      const shape = (p: any) =>
        [
          p.method,
          p.currency ?? "DOP",
          money(p.amount),
          money(p.tendered),
          money(p.change),
          p.amountUsd == null ? "" : money(p.amountUsd),
          p.cashSessionId ?? sale.cashSessionId ?? "",
        ].join("|");
      if (old.map(shape).sort().join() === rows.map(shape).sort().join())
        bad("Los pagos ya son esos; no hay nada que cambiar.");
      const snapshot = (s: any) => ({
        expectedCash: s.expectedCash,
        countedCash: s.countedCash,
        differenceCash: s.differenceCash,
        expectedCard: s.expectedCard,
        countedCard: s.countedCard,
        cardVoidedAfterClose: cardVoidedAfterClose(s) || null,
        differenceCard: s.differenceCard,
        expectedTransfer: s.expectedTransfer,
        differenceTransfer: s.differenceTransfer,
        expectedUsd: (s.closeDetails as any)?.expectedUsd ?? null,
        countedUsd: (s.closeDetails as any)?.countedUsd ?? null,
        differenceUsd: (s.closeDetails as any)?.differenceUsd ?? null,
      });
      const before = closed.map((s) => ({ id: s.id, ...snapshot(s) }));
      const open = sessions.filter((s) => !s.closedAt);
      const openBefore = new Map<string, number>();
      for (const s of open)
        openBefore.set(s.id, (await cashExpected(tx, s)).cash);
      const fee = await cardFeePercentAt(tx, actor, sale.createdAt, config);
      // D3: cada pago nuevo reutiliza el que mejor le corresponde (el mismo, uno
      // del mismo método o el primero libre), no el de su posición en la lista:
      // así conserva a quien lo recibió y su comprobante.
      const free = [...old];
      const take = (match: (p: any) => boolean) => {
        const at = free.findIndex(match);
        return at < 0 ? undefined : free.splice(at, 1)[0];
      };
      const reused = rows.map((r) =>
        take(
          (p) =>
            shape(p) === shape(r) &&
            (p.reference ?? "") === (r.reference ?? ""),
        ),
      );
      for (const match of [
        (r: any) => (p: any) => p.method === r.method,
        () => () => true,
      ])
        for (const [i, r] of rows.entries()) reused[i] ??= take(match(r));
      // La foto de cada transferencia que deja de serlo, y la de los pagos que
      // sobran, pasa a evidencia (D3).
      const proofEvidenceIds: string[] = [];
      for (const p of old)
        if (
          free.includes(p) ||
          (p.method === "transfer" &&
            rows[reused.indexOf(p)].method !== "transfer")
        )
          proofEvidenceIds.push(...(await keepProof(tx, actor, p)));
      const created: any[] = [];
      for (const [i, r] of rows.entries()) {
        const fields = {
          method: r.method,
          currency: r.currency,
          amountUsd: r.currency === "USD" ? r.amountUsd : null,
          usdRate: r.currency === "USD" ? r.usdRate : null,
          amount: r.amount,
          tendered: r.tendered,
          change: r.change,
          cashSessionId: r.cashSessionId ?? sale.cashSessionId ?? null,
          bank: r.method === "transfer" ? r.bank : null,
          reference: r.reference || null,
          approvalCode: r.method === "card" ? r.approvalCode || null : null,
          cardLast4: r.method === "card" ? r.cardLast4 || null : null,
          cardBrand: r.method === "card" ? r.cardBrand || null : null,
          cardType: r.method === "card" ? r.cardType || null : null,
          feeAmount:
            r.method === "card" ? money(d(r.amount).times(fee).div(100)) : 0,
          status: r.method === "transfer" ? "pending_verification" : "ok",
        };
        // Se reutilizan los pagos existentes; los que sobran se borran
        // (quedan en la bitácora) y los que faltan se crean.
        const prior = reused[i];
        const row = prior
          ? await tx.payment.update({
              where: { id: prior.id },
              data: {
                ...fields,
                ...(prior.method === "transfer" && r.method !== "transfer"
                  ? { proofUrl: null }
                  : {}),
                ...(fields.cashSessionId !== prior.cashSessionId
                  ? {
                      receivedById:
                        sessions.find((s) => s.id === fields.cashSessionId)
                          ?.userId ?? null,
                    }
                  : {}),
              },
            })
          : // Con la fecha de la venta: los informes por día la ponen allí.
            await tx.payment.create({
              data: { ...fields, saleId, createdAt: sale.createdAt },
            });
        created.push(row);
        if (r.method === "transfer")
          await tx.alert.upsert({
            where: tenantUnique("key", "transfer:" + row.id),
            create: {
              key: "transfer:" + row.id,
              type: "transfer_pending",
              severity: "high",
              entityId: saleId,
              branchId: actor.branchId,
              message:
                `Transferencia de ${sale.number} por RD$ ${formatAmount(r.amount)} sin verificar · ` +
                `${r.bank} · ref. ${r.reference}`,
            },
            update: {},
          });
      }
      for (const p of free)
        await tx.payment.delete({ where: { id: p.id } });
      for (const p of old)
        if (
          p.method === "transfer" &&
          rows[reused.indexOf(p)]?.method !== "transfer"
        )
          await resolveTransferAlert(tx, p.id);
      const describe = (list: any[]) =>
        list
          .map((p) =>
            p.currency === "USD"
              ? `efectivo US$ ${formatAmount(Number(p.amountUsd))} (RD$ ${formatAmount(Number(p.amount))})`
              : `${p.method} RD$ ${formatAmount(Number(p.amount))}`,
          )
          .join(" + ");
      const after: any[] = [];
      for (const s of closed) {
        const fresh = await tx.cashSession.findUniqueOrThrow({
          where: { id: s.id },
        });
        const differences = await refreshClosedCash(tx, fresh);
        await closedCashChanged(tx, actor, fresh, {
          ref: "replace:" + saleId,
          what: `en la venta ${sale.number} los pagos ${describe(old)} pasaron a ${describe(created)}`,
          reason: data.reason,
          differences,
        });
        after.push({
          id: s.id,
          ...snapshot(
            await tx.cashSession.findUniqueOrThrow({ where: { id: s.id } }),
          ),
        });
      }
      // Caja abierta: si baja el efectivo esperado queda un aviso para la
      // dueña, además de la bitácora.
      const openCash: any[] = [];
      for (const s of open) {
        const was = openBefore.get(s.id)!;
        const now = (await cashExpected(tx, s)).cash;
        openCash.push({ id: s.id, expectedCashBefore: was, expectedCash: now });
        if (now < was) {
          const message =
            `Caja abierta de ${actor.name}: en la venta ${sale.number} los pagos ${describe(old)} pasaron a ${describe(created)}; ` +
            `el efectivo esperado bajó de RD$ ${formatAmount(was)} a RD$ ${formatAmount(now)}. Justificación: ${data.reason}.`;
          await tx.alert.upsert({
            where: tenantUnique("key", `cash-payments-replaced:${s.id}:${saleId}`),
            create: {
              key: `cash-payments-replaced:${s.id}:${saleId}`,
              type: "cash_payments_replaced",
              severity: "high",
              entityId: s.id,
              branchId: s.branchId,
              message,
            },
            update: { message, status: "new" },
          });
        }
      }
      const result = {
        ok: true,
        number: sale.number,
        total: Number(sale.total),
        openCashSessions: openCash,
        payments: json(created.map(paymentSummary)),
        cashSessions: json(
          closed.map((s, i) => ({
            id: s.id,
            before: before[i],
            after: after[i],
          })),
        ),
      };
      await audit(
        tx,
        actor,
        "sale_payments_replaced",
        "sale",
        saleId,
        {
          payments: json(old),
          cashSessions: json(before),
          ...(proofEvidenceIds.length ? { proofEvidenceIds } : {}),
        },
        {
          operationId: data.operationId ?? null,
          number: sale.number,
          total: sale.total,
          payments: json(created),
          cashSessions: json(after),
          openCashSessions: openCash,
          ownerConfirmed: data.ownerConfirmed === true,
          reason: data.reason,
        },
      );
      return result;
    }, MONEY_TRANSACTION);
  }

  @Post("sales/:id/void")
  // D-11 (auditoría 01): como la devolución, desde un equipo registrado: la
  // anulación puede sacar efectivo de la caja abierta de quien anula (D-02).
  @RequireTerminal()
  @Permit("*")
  async voidSale(
    @Param("id") id: string,
    @Body() body: unknown,
    @CurrentUser() actor: Actor,
  ) {
    // La anulación es una decisión administrativa y puede hacerse sobre una
    // factura de cualquier día. No depende de que la caja original siga
    // abierta; el motivo, el usuario y cada movimiento quedan auditados.
    // Si esa caja ya cerró y la venta se cobró en efectivo, el reembolso sale
    // de la caja abierta de quien anula (D-02, docs/DECISIONES.md, punto 9).
    const data = parse(z.object({ reason }), body);
    const voided = await moneyDb(this.db).$transaction(
      (tx) => this.voidSaleTx(tx, parse(uuid, id), data.reason, actor),
      MONEY_TRANSACTION,
    );
    notify(this.db, "sale_voided", id);
    return voided;
  }

  private async voidSaleTx(
    tx: Prisma.TransactionClient,
    id: string,
    reasonText: string,
    actor: Actor,
  ) {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${"sale-void:" + id}))`;
    const pending = await tx.saleVoidRequest.findFirst({
      where: { saleId: id, branchId: actor.branchId, status: "pending" },
    });
    if (pending?.requestedById === actor.id)
      denied("No puedes aprobar tu propia solicitud de anulación.");
    // A1 (auditoría de dinero): cada cobro se revierte en la caja donde de
    // verdad quedó registrado (Payment.cashSessionId), que puede no ser la de
    // la venta si se movió con move-cash-session. Se bloquean todas esas cajas
    // y la de la venta, en orden de id y antes que la venta, igual que al
    // corregir el método o mover un cobro de caja.
    const saleRef = await tx.sale.findFirstOrThrow({
      where: { id: parse(uuid, id), branchId: actor.branchId },
      select: { cashSessionId: true, payments: { select: { cashSessionId: true } } },
    });
    const lockedIds = voidSessionIds(saleRef.payments, saleRef.cashSessionId);
    const sessions = new Map<string, any>();
    for (const sessionId of lockedIds) {
      await tx.$queryRaw`SELECT id FROM "CashSession" WHERE id=${sessionId}::uuid FOR UPDATE`;
      sessions.set(
        sessionId,
        await tx.cashSession.findUnique({ where: { id: sessionId } }),
      );
    }
    const originalCash: any = saleRef.cashSessionId
      ? (sessions.get(saleRef.cashSessionId) ?? null)
      : null;
    // Con las cajas ya bloqueadas nadie puede mover ni corregir estos cobros;
    // si cambiaron entre la primera lectura y el bloqueo, no se sigue.
    const lockedPayments = await tx.payment.findMany({ where: { saleId: id } });
    if (
      voidSessionIds(lockedPayments, saleRef.cashSessionId).join() !==
      lockedIds.join()
    )
      conflict("Los cobros de la venta cambiaron de caja. Actualiza la venta y vuelve a anular.");
    const inClosedCash = (p: { cashSessionId: string | null }) =>
      !!p.cashSessionId && !!sessions.get(p.cashSessionId)?.closedAt;
    // D-02: el efectivo que quedó en una caja ya cerrada sale de la caja
    // abierta de quien anula. Se bloquea antes que la venta, en el mismo
    // orden que una devolución (caja que reembolsa y luego venta).
    // Pago en dólares: anularla con su caja cerrada recalcularía ese cierre
    // como si los US$ nunca hubieran entrado. Se devuelve con una devolución.
    if (lockedPayments.some((p) => p.currency === "USD" && inClosedCash(p)))
      bad(
        "Esta venta se cobró en dólares y su caja ya cerró: no se puede anular. Haz una devolución.",
      );
    let refundCash: any = null;
    if (
      cashCollected(
        lockedPayments.filter((p) => inClosedCash(p) && countsInDrawer(p)),
      ) > 0
    ) {
      const own = await tx.cashSession.findFirst({
        where: {
          branchId: actor.branchId,
          userId: actor.id,
          closedAt: null,
        },
        select: { id: true },
      });
      if (!own)
        bad(
          "La caja de esta venta ya cerró. Abre tu caja para entregar el reembolso en efectivo y vuelve a anular.",
        );
      refundCash = await cashLock(tx, actor, own!.id);
    }
    await tx.$queryRaw`SELECT id FROM "Sale" WHERE id = ${parse(uuid, id)}::uuid FOR UPDATE`;
    const sale = await tx.sale.findFirstOrThrow({
      where: { id, branchId: actor.branchId },
      include: { items: true, payments: true, returns: true },
    });
    if (sale.status !== "completed" || sale.returns.length)
      bad("La venta ya está anulada o tiene devoluciones.");
    // Efectivo a compensar por cada caja cerrada que lo recibió.
    const closedCashBySession = new Map<string, number>();
    for (const sessionId of lockedIds) {
      if (!sessions.get(sessionId)?.closedAt) continue;
      const amount = cashCollected(
        sale.payments.filter(
          (p) => p.cashSessionId === sessionId && countsInDrawer(p),
        ),
      );
      if (amount > 0) closedCashBySession.set(sessionId, amount);
    }
    const refundAmount = refundCash
      ? money(
          [...closedCashBySession.values()].reduce(
            (sum, v) => sum.plus(v),
            d(0),
          ),
        )
      : 0;
    if (
      refundCash &&
      d(refundAmount).gt((await cashExpected(tx, refundCash)).cash)
    )
      bad("No hay suficiente efectivo en tu caja para este reembolso.");
    if (
      sale.payments.some(
        (p) => p.entryType === "installment" && p.status !== "rejected",
      )
    )
      bad("La venta tiene abonos. Usa una devolución.");
    if (
      sale.items.some(
        (item) =>
          !Array.isArray(item.stockAllocations) ||
          item.stockAllocations.length === 0,
      )
    )
      bad(
        "Esta venta antigua no conserva el detalle necesario para reponer el inventario automáticamente. Usa una devolución o revisión manual.",
      );
    const allocations = sale.items.flatMap((i) => i.stockAllocations as any[]);
    const variants = new Map<string, any>();
    for (const variantId of [
      ...new Set(allocations.map((a) => a.variantId as string)),
    ].sort())
      variants.set(variantId, await lockVariant(tx, variantId, actor));
    // D-M1 (auditoría 06): las notas de crédito se bloquean DESPUÉS de las
    // variantes y en orden de id, como en la venta. Antes la anulación
    // tomaba la nota y luego las variantes, la venta al revés, y una venta
    // pagada con la misma nota interbloqueaba con la anulación (HTTP 500).
    const noteIds = [
      ...new Set(
        sale.payments.flatMap((p) => (p.creditNoteId ? [p.creditNoteId] : [])),
      ),
    ].sort();
    for (const noteId of noteIds) {
      await tx.$queryRaw`SELECT id FROM "CreditNote" WHERE id=${noteId}::uuid FOR UPDATE`;
      const restored = sale.payments
        .filter((p) => p.creditNoteId === noteId)
        .reduce((sum, p) => sum + Number(p.amount), 0);
      await tx.creditNote.updateMany({
        where: { id: noteId },
        data: { balance: { increment: restored } },
      });
    }
    for (const allocation of allocations) {
      const variant = variants.get(allocation.variantId);
      if (allocation.lotId)
        await tx.lot.update({
          where: { id: allocation.lotId },
          data: { qty: { increment: allocation.qty } },
        });
      // Lo anulado vuelve a su costo, igual que en una devolución: si entre
      // la venta y la anulación se recibió mercancía a otro costo, el
      // promedio debe ponderar ambas (R9-dinero-4).
      const newCost = weightedReturn(
        variant,
        allocation.qty,
        allocation.unitCost,
      );
      await tx.variant.update({
        where: { id: variant.id },
        data: { costAvg: newCost },
      });
      variant.costAvg = newCost;
      await stockChange(
        tx,
        actor,
        variant,
        allocation.qty,
        "void",
        reasonText,
        id,
        allocation.lotId,
        allocation.unitCost,
      );
    }
    await tx.sale.update({
      where: { id },
      data: {
        status: "voided",
        creditBalance: 0,
        voidedReason: reasonText,
        voidedBy: actor.id,
      },
    });
    // T2: una transferencia por verificar de una venta anulada no se puede
    // verificar ni rechazar (la venta ya no está completada): se cierra aquí.
    const stuck = sale.payments.filter(
      (p) => p.method === "transfer" && p.status === "pending_verification",
    );
    for (const p of stuck) {
      await tx.payment.update({ where: { id: p.id }, data: { status: "rejected" } });
      await resolveTransferAlert(tx, p.id);
    }
    await refreshReceivableAlert(tx, id, actor.branchId);
    await reverseIncentives(tx, actor, "void", id, id);
    if (refundCash && refundAmount > 0) {
      // D-02: el cierre aprobado no se reescribe. Cada caja cerrada que
      // recibió efectivo de esta venta lo entregó: la entrada compensa la
      // venta que ya no cuenta y su esperado sigue igual. La caja abierta de
      // quien anula registra una sola salida por el total reembolsado. Ambos
      // movimientos nombran la venta original. A1: la entrada va a la caja
      // donde quedó el cobro, no a la de la venta (pudo moverse de caja).
      for (const [sessionId, amount] of closedCashBySession)
        await tx.cashMovement.create({
          data: {
            sessionId,
            type: "in",
            amount,
            reason: `Venta ${sale.number} anulada después del cierre: su efectivo entró en este turno y se reembolsó desde otra caja.`,
            userId: actor.id,
          },
        });
      await tx.cashMovement.create({
        data: {
          sessionId: refundCash.id,
          type: "out",
          amount: refundAmount,
          reason: `Reembolso de la venta ${sale.number} anulada (su caja ya cerró).`,
          userId: actor.id,
        },
      });
    }
    // La venta anulada ya no cuenta en el esperado de las cajas abiertas que
    // tenían sus cobros (la de la venta o a la que se movió el cobro): allí
    // la reversión es la salida natural del reembolso. Si el efectivo ya
    // salió (retiro, vale), quedaría negativo. Las cajas están bloqueadas:
    // ningún retiro se cuela entre medias. Sin cifras en el mensaje (arqueo
    // ciego).
    // Se comprueba después de la salida del reembolso, por si la caja de quien
    // anula también tenía un cobro de esta venta.
    for (const session of [
      ...sessions.values(),
      ...(refundCash && !sessions.has(refundCash.id) ? [refundCash] : []),
    ])
      if (
        session &&
        !session.closedAt &&
        d((await cashExpected(tx, session)).cash).lt(0)
      )
        bad(
          "No se puede anular: la caja ya entregó ese efectivo. Pide a un gerente que lo reponga en la caja (entrada) y vuelve a anular, o anula después del cierre.",
        );
    // Cajas cerradas afectadas: la de la venta y las que tenían sus cobros.
    let cashDifferences: Record<string, number> | undefined;
    const closedDifferences: Record<string, Record<string, number>> = {};
    for (const sessionId of lockedIds) {
      const closed = sessions.get(sessionId);
      if (!closed?.closedAt) continue;
      // M1 (auditoría de dinero): la tarjeta no sale de ninguna gaveta y no
      // hay movimiento de tarjeta con que compensarla. Lo contado en el
      // verifón incluía este cobro; al dejar de contar la venta en el
      // esperado, la diferencia lo descuenta (closeDifferences), así la que
      // dejó la cajera al cerrar no cambia (no aparece un sobrante que nunca
      // existió). D1 (21-dic): lo contado no se reescribe; cada anulación
      // queda aparte en closeDetails.
      const card = money(
        sale.payments
          .filter(
            (p) =>
              p.cashSessionId === sessionId &&
              p.method === "card" &&
              p.currency !== "USD" &&
              countsInDrawer(p),
          )
          .reduce((sum, p) => sum.plus(p.amount as any), d(0)),
      );
      if (card > 0) {
        const details = (closed.closeDetails as any) ?? {};
        await tx.cashSession.update({
          where: { id: sessionId },
          data: {
            closeDetails: {
              ...details,
              cardVoidedAfterClose: [
                ...(Array.isArray(details.cardVoidedAfterClose)
                  ? details.cardVoidedAfterClose
                  : []),
                { saleId: id, number: sale.number, amount: card },
              ],
            },
          },
        });
      }
      const fresh = await tx.cashSession.findUniqueOrThrow({
        where: { id: sessionId },
      });
      const differences = await refreshClosedCash(tx, fresh);
      closedDifferences[sessionId] = differences;
      if (sessionId === originalCash?.id) cashDifferences = differences;
      const refunded = closedCashBySession.get(sessionId) ?? 0;
      await audit(
        tx,
        actor,
        "void_after_close",
        "cash",
        sessionId,
        closed,
        {
          saleId: id,
          ...differences,
          ...(refundCash && refunded > 0
            ? { refundCashSessionId: refundCash.id, refundAmount: refunded }
            : {}),
          ...(card > 0 ? { cardVoided: card } : {}),
          reason: reasonText,
        },
      );
      await closedCashChanged(tx, actor, fresh, {
        ref: "void:" + id,
        what: `se anuló la venta ${sale.number} por RD$ ${formatAmount(Number(sale.total))}`,
        reason: reasonText,
        differences,
      });
    }
    await audit(tx, actor, "void", "sale", id, sale, {
      status: "voided",
      reason: reasonText,
      cashSessionId: sale.cashSessionId,
      afterCashClose: Boolean(originalCash?.closedAt),
      ...(stuck.length ? { closedTransfers: stuck.map((p) => p.id) } : {}),
      ...(cashDifferences ? { cashDifferences } : {}),
      ...(Object.keys(closedDifferences).some((k) => k !== originalCash?.id)
        ? { closedCashDifferences: closedDifferences }
        : {}),
    });
    if (pending) {
      await tx.saleVoidRequest.update({
        where: { id: pending.id },
        data: {
          status: "approved",
          reviewedById: actor.id,
          reviewedAt: new Date(),
        },
      });
      await tx.alert.updateMany({
        where: {
          key: "sale-void-request:" + pending.id,
          branchId: actor.branchId,
        },
        data: { status: "resolved" },
      });
      await audit(
        tx,
        actor,
        "approve",
        "sale_void_request",
        pending.id,
        { status: "pending" },
        { status: "approved", saleId: id },
      );
    }
    return { ok: true };
  }
  @Get("payments/pending-transfers")
  @Permit("sale:manage")
  async pendingTransfers(
    @CurrentUser() actor: Actor,
    @Query() query: Record<string, string>,
  ) {
    const { date } = parse(
      z.object({
        date: z
          .string()
          .regex(/^\d{4}-\d{2}-\d{2}$/)
          .optional(),
      }),
      query,
    );
    let createdAt: { gte: Date; lte: Date } | undefined;
    if (date) {
      const gte = new Date(date + "T00:00:00-04:00");
      const lte = new Date(date + "T23:59:59.999-04:00");
      if (
        !Number.isFinite(+gte) ||
        gte.toLocaleDateString("en-CA", { timeZone: BUSINESS_TIME_ZONE }) !==
          date
      )
        bad("Fecha inválida.");
      createdAt = { gte, lte };
    }
    const payments = await this.db.payment.findMany({
      where: {
        method: "transfer",
        status: "pending_verification",
        sale: { branchId: actor.branchId, status: "completed" },
        ...(createdAt ? { createdAt } : {}),
      },
      select: {
        id: true,
        saleId: true,
        createdAt: true,
        amount: true,
        bank: true,
        reference: true,
        proofUrl: true,
        receivedById: true,
        cashSession: { select: { userId: true } },
        sale: {
          select: {
            number: true,
            sellerId: true,
            courierFee: true,
            payments: {
              where: { method: "transfer", status: { not: "rejected" } },
              select: { id: true },
              orderBy: [{ createdAt: "desc" }, { id: "desc" }],
              take: 1,
            },
            customer: { select: { name: true } },
          },
        },
      },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    });
    const cashierIds = [
      ...new Set(
        payments.flatMap((payment) => [
          payment.cashSession?.userId ??
            payment.receivedById ??
            payment.sale.sellerId,
          payment.sale.sellerId,
        ]),
      ),
    ];
    const cashiers = cashierIds.length
      ? await this.db.user.findMany({
          where: { id: { in: cashierIds }, branchId: actor.branchId },
          select: { id: true, name: true },
        })
      : [];
    const names = new Map(cashiers.map((user) => [user.id, user.name]));
    return payments.map((payment) => {
      // El envío pertenece a la factura: se aplica a una sola transferencia,
      // aun cuando otras ya se hayan verificado y desaparezcan de este listado.
      const fee =
        payment.sale.payments[0]?.id === payment.id
          ? payment.sale.courierFee
          : new Prisma.Decimal(0);
      const expected = payment.amount.plus(fee);
      return {
        id: payment.id,
        saleId: payment.saleId,
        date: payment.createdAt.toISOString(),
        invoice: payment.sale.number,
        customer: payment.sale.customer?.name ?? null,
        amount: String(payment.amount),
        courierFee: fee.toFixed(2),
        expected: expected.toFixed(2),
        // Diferencia interna del pago registrado frente al esperado con envío;
        // la diferencia contra el banco se calcula en la pantalla con su total.
        difference: payment.amount.minus(expected).toFixed(2),
        bank: payment.bank,
        reference: payment.reference,
        hasProof: !!payment.proofUrl,
        // Quien hizo la factura (la vendedora), aunque el cobro lo registre otra
        // persona: sirve para saber a quién preguntar por una transferencia.
        seller: names.get(payment.sale.sellerId) ?? null,
        cashier:
          names.get(
            payment.cashSession?.userId ??
              payment.receivedById ??
              payment.sale.sellerId,
          ) ?? null,
      };
    });
  }
  @Post("payments/:id/verify")
  @RequireTerminal()
  @Permit("*")
  async verify(@Param("id") id: string, @CurrentUser() actor: Actor) {
    return moneyDb(this.db).$transaction(async (tx) => {
      const found = await tx.payment.findFirstOrThrow({
        where: {
          id: parse(uuid, id),
          sale: { branchId: actor.branchId },
        },
      });
      if (found.method !== "transfer")
        conflict("Este pago ya no es una transferencia. Actualiza la venta.");
      if (found.cashSessionId)
        await tx.$queryRaw`SELECT id FROM "CashSession" WHERE id=${found.cashSessionId}::uuid FOR UPDATE`;
      await tx.$queryRaw`SELECT id FROM "Sale" WHERE id=${found.saleId}::uuid FOR UPDATE`;
      await tx.$queryRaw`SELECT id FROM "Payment" WHERE id=${id}::uuid FOR UPDATE`;
      const payment = await tx.payment.findUniqueOrThrow({ where: { id } });
      if (payment.method !== "transfer")
        conflict("Este pago ya no es una transferencia. Actualiza la venta.");
      if (payment.cashSessionId !== found.cashSessionId)
        conflict("El pago cambió de caja. Actualiza la venta y vuelve a intentarlo.");
      if (payment.status === "ok") return { ok: true };
      if (payment.status === "rejected")
        bad("La transferencia fue rechazada; registra un abono nuevo.");
      const sale = await tx.sale.findUniqueOrThrow({
        where: { id: payment.saleId },
      });
      if (sale.status !== "completed") bad("La venta ya no está completada.");
      if (payment.entryType === "installment") {
        if (d(sale.creditBalance).lt(payment.amount))
          bad("El abono requiere revisión: supera la deuda pendiente.");
        await tx.sale.update({
          where: { id: sale.id },
          data: { creditBalance: { decrement: payment.amount } },
        });
        await refreshReceivableAlert(tx, sale.id, actor.branchId);
        await settleCredit(tx, actor, sale.id);
        await syncCreditIncentives(tx, actor, sale.id, "collection", id);
      }
      await tx.payment.update({ where: { id }, data: { status: "ok" } });
      await resolveTransferAlert(tx, id);
      if (payment.cashSessionId) {
        const cash = await tx.cashSession.findUnique({
          where: { id: payment.cashSessionId },
        });
        if (cash?.closedAt) {
          const differences = await refreshClosedCash(tx, cash);
          await audit(
            tx,
            actor,
            "verified_after_close",
            "cash",
            cash.id,
            cash,
            { paymentId: id, ...differences },
          );
        }
      }
      await audit(tx, actor, "verify", "payment", id, payment, {
        status: "ok",
      });
      return { ok: true };
    }, MONEY_TRANSACTION);
  }
  // 29-oct (caso FS-288): una transferencia de VENTA que se verificó contra el
  // depósito equivocado vuelve a «por verificar». Solo administración, con
  // motivo; vuelve la alerta y, si la caja ya cerró, se recalcula y se avisa.
  // Un abono verificado ya descontó la deuda: no se revierte aquí.
  @Post("payments/:id/unverify")
  @RequireTerminal()
  @Permit("*")
  async unverify(
    @Param("id") id: string,
    @Body() body: unknown,
    @CurrentUser() actor: Actor,
  ) {
    const data = parse(z.object({ reason }), body);
    const paymentId = parse(uuid, id);
    return moneyDb(this.db).$transaction(async (tx) => {
      const found = await tx.payment.findFirstOrThrow({
        where: {
          id: paymentId,
          method: "transfer",
          sale: { branchId: actor.branchId },
        },
      });
      // Mismo orden de bloqueo que verificar: caja, venta, pago.
      if (found.cashSessionId)
        await tx.$queryRaw`SELECT id FROM "CashSession" WHERE id=${found.cashSessionId}::uuid FOR UPDATE`;
      await tx.$queryRaw`SELECT id FROM "Sale" WHERE id=${found.saleId}::uuid FOR UPDATE`;
      await tx.$queryRaw`SELECT id FROM "Payment" WHERE id=${paymentId}::uuid FOR UPDATE`;
      const payment = await tx.payment.findUniqueOrThrow({
        where: { id: paymentId },
      });
      if (payment.method !== "transfer")
        conflict("Este pago ya no es una transferencia. Actualiza la venta.");
      if (payment.cashSessionId !== found.cashSessionId)
        conflict("El pago cambió de caja. Actualiza la venta y vuelve a intentarlo.");
      if (payment.entryType !== "sale")
        bad(
          "Un abono verificado ya descontó la deuda; no se devuelve a «por verificar» desde aquí.",
        );
      if (payment.status !== "ok")
        bad(
          "Solo se devuelve a «por verificar» una transferencia ya verificada.",
        );
      const sale = await tx.sale.findUniqueOrThrow({
        where: { id: payment.saleId },
      });
      if (sale.status !== "completed") bad("La venta ya no está completada.");
      await tx.payment.update({
        where: { id: paymentId },
        data: { status: "pending_verification" },
      });
      await tx.alert.upsert({
        where: tenantUnique("key", "transfer:" + paymentId),
        create: {
          key: "transfer:" + paymentId,
          type: "transfer_pending",
          severity: "high",
          entityId: sale.id,
          branchId: actor.branchId,
          message:
            `Transferencia de ${sale.number} por RD$ ${formatAmount(Number(payment.amount))} sin verificar · ` +
            `${payment.bank ?? ""} · ref. ${payment.reference ?? ""}`,
        },
        update: { status: "new" },
      });
      let differences: unknown = null;
      if (payment.cashSessionId) {
        const cash = await tx.cashSession.findUniqueOrThrow({
          where: { id: payment.cashSessionId },
        });
        if (cash.closedAt) {
          differences = await refreshClosedCash(tx, cash);
          await closedCashChanged(tx, actor, cash, {
            ref: "unverify:" + paymentId,
            what: `en la venta ${sale.number}, una transferencia de RD$ ${formatAmount(Number(payment.amount))} volvió a «por verificar»`,
            reason: data.reason,
            differences,
          });
        }
      }
      await audit(
        tx,
        actor,
        "payment_unverified",
        "payment",
        paymentId,
        { status: "ok" },
        {
          number: sale.number,
          status: "pending_verification",
          cashSessionId: payment.cashSessionId,
          differences,
          reason: data.reason,
        },
      );
      return { ok: true, number: sale.number, differences };
    }, MONEY_TRANSACTION);
  }
  // 29-oct (caso FS-304): un cobro se registró en una caja que no era (p. ej.
  // una caja temporal) y debe contar en otra. Solo administración, con motivo.
  // Se recalculan las dos cajas si alguna ya cerró y queda aviso y bitácora.
  // No toca la venta, su deuda ni el inventario: solo a qué caja pertenece.
  @Post("payments/:id/move-cash-session")
  @RequireTerminal()
  @Permit("*")
  async moveCashSession(
    @Param("id") id: string,
    @Body() body: unknown,
    @CurrentUser() actor: Actor,
  ) {
    const data = parse(z.object({ cashSessionId: uuid, reason }), body);
    const paymentId = parse(uuid, id);
    return moneyDb(this.db).$transaction(async (tx) => {
      const found = await tx.payment.findFirstOrThrow({
        where: { id: paymentId, sale: { branchId: actor.branchId } },
      });
      // 19-nov (caso FS-0000706): el efectivo marcado «Recibido por la dueña»
      // (fuera de toda caja) se puede pasar a la caja que de verdad lo recibió.
      const ownerCash =
        !found.cashSessionId &&
        found.method === "cash" &&
        found.entryType === "installment" &&
        !!found.reference?.startsWith(OWNER_CASH_MARK);
      if (!found.cashSessionId && !ownerCash)
        bad("Este cobro no está en ninguna caja; no hay de dónde moverlo.");
      if (found.cashSessionId === data.cashSessionId)
        bad("El cobro ya está en esa caja.");
      // Bloqueo en orden fijo (por id) para no cruzarse con otra operación.
      const ids = [found.cashSessionId, data.cashSessionId]
        .filter((v): v is string => !!v)
        .sort();
      for (const sessionId of ids)
        await tx.$queryRaw`SELECT id FROM "CashSession" WHERE id=${sessionId}::uuid FOR UPDATE`;
      await tx.$queryRaw`SELECT id FROM "Sale" WHERE id=${found.saleId}::uuid FOR UPDATE`;
      await tx.$queryRaw`SELECT id FROM "Payment" WHERE id=${paymentId}::uuid FOR UPDATE`;
      const payment = await tx.payment.findUniqueOrThrow({
        where: { id: paymentId },
      });
      if (payment.cashSessionId !== found.cashSessionId)
        conflict("El cobro cambió de caja. Actualiza la venta.");
      if (payment.status === "rejected")
        bad("Este cobro fue rechazado; no se mueve.");
      // Se vuelve a comprobar con el cobro ya bloqueado: otra operación pudo
      // cambiar su método o referencia entre la primera lectura y el bloqueo.
      if (
        ownerCash &&
        !(
          payment.method === "cash" &&
          payment.status === "ok" &&
          !!payment.reference?.startsWith(OWNER_CASH_MARK)
        )
      )
        conflict("El cobro cambió. Actualiza la venta.");
      const sale = await tx.sale.findUniqueOrThrow({
        where: { id: payment.saleId },
        select: { number: true, status: true },
      });
      if (sale.status !== "completed") bad("La venta ya no está completada.");
      const from = payment.cashSessionId
        ? await tx.cashSession.findUniqueOrThrow({
            where: { id: payment.cashSessionId },
          })
        : null;
      const to = await tx.cashSession.findFirst({
        where: { id: data.cashSessionId, branchId: actor.branchId },
      });
      if (!to) bad("Esa caja no existe en esta sucursal.");
      // Si era efectivo de la dueña, deja de serlo: se quita la marca (lo que
      // la seguía queda) y cuenta como recibido por quien tenía esa caja.
      const rest = ownerCash
        ? (payment.reference ?? "")
            .slice(OWNER_CASH_MARK.length)
            .replace(/^\s*·\s*/, "")
            .trim()
        : "";
      await tx.payment.update({
        where: { id: paymentId },
        data: {
          cashSessionId: to.id,
          ...(ownerCash
            ? { reference: rest || null, receivedById: to.userId }
            : {}),
        },
      });
      const out: Record<string, unknown> = {};
      for (const [side, session] of [
        ["from", from],
        ["to", to],
      ] as const) {
        if (!session || !session.closedAt) continue;
        const fresh = await tx.cashSession.findUniqueOrThrow({
          where: { id: session.id },
        });
        const differences = await refreshClosedCash(tx, fresh);
        out[side] = differences;
        await closedCashChanged(tx, actor, fresh, {
          ref: "move:" + paymentId,
          what:
            side === "from"
              ? `el cobro de RD$ ${formatAmount(Number(payment.amount))} de la venta ${sale.number} salió de esta caja`
              : `el cobro de RD$ ${formatAmount(Number(payment.amount))} de la venta ${sale.number} entró a esta caja`,
          reason: data.reason,
          differences,
        });
      }
      await audit(
        tx,
        actor,
        "payment_cash_session_moved",
        "payment",
        paymentId,
        {
          cashSessionId: from?.id ?? null,
          ...(ownerCash
            ? {
                reference: payment.reference,
                receivedById: payment.receivedById,
              }
            : {}),
        },
        {
          number: sale.number,
          method: payment.method,
          amount: payment.amount,
          cashSessionId: to.id,
          ...(ownerCash ? { fromOwnerCash: true } : {}),
          differences: out,
          reason: data.reason,
        },
      );
      return {
        ok: true,
        number: sale.number,
        from: from?.id ?? null,
        to: to.id,
        differences: out,
      };
    }, MONEY_TRANSACTION);
  }
  // 3aa: corrige únicamente los datos de conciliación de una transferencia.
  // La referencia que vio la administradora es un requisito de concurrencia:
  // una segunda ventana no puede sobrescribir en silencio la primera corrección.
  @Post("payments/:id/correct-transfer")
  @RequireTerminal()
  @Permit("*")
  async correctTransfer(
    @Param("id") id: string,
    @Body() body: unknown,
    @CurrentUser() actor: Actor,
  ) {
    const data = parse(
      z.object({
        bank: z.string().trim().min(1).max(100),
        reference: z.string().trim().min(1).max(100),
        expectedBank: z.string().nullable(),
        expectedReference: z.string().nullable(),
        reason,
      }),
      body,
    );
    const paymentId = parse(uuid, id);
    return moneyDb(this.db).$transaction(async (tx) => {
      const found = await tx.payment.findFirstOrThrow({
        where: {
          id: paymentId,
          method: "transfer",
          status: { in: ["pending_verification", "ok"] },
          sale: { branchId: actor.branchId },
        },
        select: { saleId: true },
      });
      // Mismo orden de bloqueo que verificar/rechazar: venta y después pago.
      await tx.$queryRaw`SELECT id FROM "Sale" WHERE id=${found.saleId}::uuid FOR UPDATE`;
      await tx.$queryRaw`SELECT id FROM "Payment" WHERE id=${paymentId}::uuid FOR UPDATE`;
      const payment = await tx.payment.findUniqueOrThrow({
        where: { id: paymentId },
      });
      if (payment.status !== "pending_verification" && payment.status !== "ok")
        conflict("La transferencia cambió de estado. Actualiza la venta.");
      if (
        payment.bank !== data.expectedBank ||
        payment.reference !== data.expectedReference
      )
        conflict(
          "Otro usuario corrigió la transferencia. Actualiza la venta antes de continuar.",
        );
      if (payment.bank === data.bank && payment.reference === data.reference)
        bad("Escribe un banco o una referencia diferente.");
      const updated = await tx.payment.update({
        where: { id: paymentId },
        data: { bank: data.bank, reference: data.reference },
      });
      await audit(
        tx,
        actor,
        "correct_transfer",
        "payment",
        paymentId,
        { bank: payment.bank, reference: payment.reference },
        {
          bank: updated.bank,
          reference: updated.reference,
          reason: data.reason,
        },
      );
      return paymentSummary(updated);
    }, MONEY_TRANSACTION);
  }
  // Un abono por transferencia que nunca llegó se rechaza: no descuenta la
  // deuda ni entra a la caja, y deja de bloquear devoluciones y abonos de la
  // venta (R9-dinero-3).
  // M-3 (auditoría 01): también la transferencia con la que se pagó una
  // venta. La mercancía ya salió: ese importe pasa a cuenta por cobrar del
  // cliente (saldo de la venta y alerta «receivable») y deja de contar en el
  // esperado de la caja; si la caja ya cerró, su cuadre se recalcula.
  @Post("payments/:id/reject")
  @RequireTerminal()
  @Permit("*")
  async reject(
    @Param("id") id: string,
    @Body() body: unknown,
    @CurrentUser() actor: Actor,
  ) {
    const data = parse(z.object({ reason }), body);
    return moneyDb(this.db).$transaction(async (tx) => {
      const found = await tx.payment.findFirstOrThrow({
        where: {
          id: parse(uuid, id),
          sale: { branchId: actor.branchId },
          method: "transfer",
          entryType: { in: ["installment", "sale"] },
        },
      });
      // Mismo orden que verify(): caja, venta, pago.
      if (found.entryType === "sale" && found.cashSessionId)
        await tx.$queryRaw`SELECT id FROM "CashSession" WHERE id=${found.cashSessionId}::uuid FOR UPDATE`;
      await tx.$queryRaw`SELECT id FROM "Sale" WHERE id=${found.saleId}::uuid FOR UPDATE`;
      await tx.$queryRaw`SELECT id FROM "Payment" WHERE id=${id}::uuid FOR UPDATE`;
      const payment = await tx.payment.findUniqueOrThrow({ where: { id } });
      if (payment.cashSessionId !== found.cashSessionId)
        conflict("El pago cambió de caja. Actualiza la venta y vuelve a intentarlo.");
      if (payment.status === "rejected") return { ok: true };
      if (payment.status !== "pending_verification")
        bad("Sólo se rechaza una transferencia pendiente de verificar.");
      let saleDebt: number | undefined;
      if (payment.entryType === "sale") {
        const sale = await tx.sale.findUniqueOrThrow({
          where: { id: payment.saleId },
        });
        if (sale.status !== "completed") bad("La venta ya no está completada.");
        // N-3 (defensa en profundidad): la deuda nunca pasa de lo que el
        // cliente conserva sin pagar (venta menos devoluciones, menos la deuda
        // que ya tiene). Una devolución anterior a esta corrección pudo sacar
        // efectivo por esta transferencia: ese faltante se avisa, no se cobra.
        const returned = await tx.saleReturn.aggregate({
          where: { saleId: sale.id },
          _sum: { total: true },
        });
        const keptRaw = d(sale.total)
          .minus(returned._sum.total ?? 0)
          .minus(sale.creditBalance);
        const kept = keptRaw.gt(0) ? keptRaw : d(0);
        const owed = d(payment.amount).lt(kept) ? d(payment.amount) : kept;
        const updated = await tx.sale.update({
          where: { id: sale.id },
          data: {
            creditBalance: { increment: money(owed) },
            // El incentivo de lo que queda por cobrar se descuenta como en una
            // anulación y vuelve con cada cobro (syncCreditIncentives).
            ...(d(owed).gt(0)
              ? {
                  creditClosedAt: null,
                  creditClosedById: null,
                  incentiveOnCollection: true,
                }
              : {}),
          },
        });
        saleDebt = Number(updated.creditBalance);
        const lost = d(payment.amount).minus(owed);
        if (lost.gt(0))
          await tx.alert.upsert({
            where: tenantUnique("key", "transfer-lost:" + payment.id),
            create: {
              key: "transfer-lost:" + payment.id,
              type: "transfer_rejected_loss",
              severity: "high",
              entityId: sale.id,
              branchId: actor.branchId,
              message: `Se rechazó la transferencia de ${sale.number}, pero RD$ ${formatAmount(Number(money(lost)))} ya se habían devuelto al cliente: no queda deuda que cobrar.`,
            },
            update: {},
          });
      }
      await tx.payment.update({
        where: { id },
        data: { status: "rejected" },
      });
      await resolveTransferAlert(tx, id);
      if (payment.entryType === "sale") {
        await refreshReceivableAlert(tx, payment.saleId, actor.branchId);
        // La deuda sube: lo acreditado de más se descuenta.
        await syncCreditIncentives(
          tx,
          actor,
          payment.saleId,
          "collection",
          payment.id,
        );
        const cash = payment.cashSessionId
          ? await tx.cashSession.findUnique({
              where: { id: payment.cashSessionId },
            })
          : null;
        if (cash?.closedAt) {
          const differences = await refreshClosedCash(tx, cash);
          await audit(
            tx,
            actor,
            "rejected_after_close",
            "cash",
            cash.id,
            cash,
            { paymentId: id, ...differences },
          );
        }
      }
      await audit(tx, actor, "reject", "payment", id, payment, {
        status: "rejected",
        reason: data.reason,
        ...(saleDebt === undefined ? {} : { saleCreditBalance: saleDebt }),
      });
      return { ok: true };
    }, MONEY_TRANSACTION);
  }
  @Post("returns")
  @RequireTerminal()
  @Permit("sale:manage")
  async returnSale(@Body() body: unknown, @CurrentUser() actor: Actor) {
    const data = parse(
      z.object({
        // Clave que la interfaz genera una vez por formulario: con ella un
        // reintento no duplica la devolución (R9-A01). Obligatoria (DIN-01):
        // sin ella un reenvío sería otra devolución.
        operationId: uuid,
        saleId: uuid,
        cashSessionId: uuid,
        reason,
        refundMethod: z.enum(["cash", "card", "transfer", "credit_note"]),
        managerPin: z.string().optional(),
        items: z
          .array(
            z.object({
              saleItemId: uuid,
              qty: stockQty(10000),
              restock: z.boolean(),
              opened: z.boolean().default(false),
              damaged: z.boolean().default(false),
            }),
          )
          .min(1),
      }),
      body,
    );
    if (new Set(data.items.map((i) => i.saleItemId)).size !== data.items.length)
      bad("No repitas artículos en la devolución.");
    let returnAlert = null as ReturnCashAlertInput | null;
    const done = await moneyDb(this.db).$transaction(async (tx) => {
      // Dos envíos con la misma clave se atienden uno detrás del otro: el
      // segundo encuentra la devolución del primero y la devuelve tal cual.
      // Misma clave con otros datos es un error, no otra devolución.
      if (data.operationId) {
        await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtext(${data.operationId}))::text AS locked`;
        const prior = await tx.saleReturn.findUnique({
          where: tenantUnique("operationId", data.operationId),
        });
        if (prior) {
          if (prior.branchId !== actor.branchId) denied();
          if (!sameReturnRequest(prior, data))
            bad("El UUID ya corresponde a otra devolución.");
          return safe(prior, actor);
        }
      }
      const refundCash = await cashLock(tx, actor, data.cashSessionId, true);
      // Revisión 25-oct #7: el efectivo de la caja abierta de otra persona
      // sólo sale con el PIN de su dueña o de otro gerente (nunca el de quien
      // devuelve); la dueña del negocio («*») no lo necesita.
      let refundApprovedBy: string | null = null;
      if (
        data.refundMethod === "cash" &&
        refundCash.userId !== actor.id &&
        !can(actor.permissions, "*")
      ) {
        if (!data.managerPin)
          bad(
            `Esta caja es de otra persona: para devolver efectivo desde ella se necesita el PIN de ${productMode() ? "quien la abrió" : "su dueña"} o de otro gerente.`,
          );
        refundApprovedBy = await managerPinApproval(
          this.db,
          actor,
          data.managerPin!,
          [],
          [refundCash.userId],
        );
      }
      // N-A1 (auditoría 06 v2): orden único de bloqueo Caja → Cliente → Venta
      // → Variantes → Notas. La nota de crédito referencia al cliente con una
      // FK (CreditNote_customerId_fkey) que toma FOR KEY SHARE sobre su fila;
      // la venta ya tiene ese cliente FOR UPDATE y espera la variante que esta
      // devolución tiene, y la anonimización (Cliente → Venta) cruza igual. Se
      // bloquea al cliente antes que la venta y las variantes, como ellas.
      const customerOf = await tx.sale.findFirst({
        where: { id: data.saleId, branchId: actor.branchId },
        select: { customerId: true },
      });
      if (customerOf?.customerId)
        await tx.$queryRaw`SELECT id FROM "Customer" WHERE id = ${customerOf.customerId}::uuid AND "branchId" = ${actor.branchId} FOR UPDATE`;
      await tx.$queryRaw`SELECT id FROM "Sale" WHERE id = ${data.saleId}::uuid FOR UPDATE`;
      const sale = await tx.sale.findFirstOrThrow({
        where: { id: data.saleId, branchId: actor.branchId },
        include: {
          items: {
            include: {
              variant: {
                include: { product: { include: { category: true } } },
              },
            },
          },
          returns: true,
        },
      });
      if ((sale.customerId ?? null) !== (customerOf?.customerId ?? null))
        conflict("La venta cambió de cliente mientras se devolvía. Reintenta.");
      if (sale.status !== "completed")
        bad("Sólo se devuelven ventas completadas.");
      const settings = await tx.settings.findUnique({
        where: tenantUnique("id", actor.branchId),
      });
      if (
        Date.now() - sale.createdAt.getTime() >
        Number((settings?.data as any)?.returnDays ?? 30) * 86400000
      )
        bad("La venta excede el plazo de devolución.");
      const lines = data.items.map((i) => {
        const line = sale.items.find((l) => l.id === i.saleItemId);
        if (!line || d(i.qty).plus(line.returnedQty).gt(line.qty))
          bad("Cantidad de devolución inválida.");
        // Un combo vendido se devuelve por unidades enteras (R6-01).
        const isKit = (line.stockAllocations as any[]).some(
          (a) => a.variantId !== line.variantId,
        );
        // Una venta anterior a la ronda 7 pudo vender una fracción de combo:
        // su saldo completo sí se puede devolver.
        const remaining = d(line.qty).minus(line.returnedQty);
        if (isKit && !Number.isInteger(i.qty) && !remaining.eq(i.qty))
          bad("Los combos se devuelven por unidades enteras.");
        // Lo que se vende por unidad se devuelve entero (salvo el saldo de
        // una venta antigua con decimales).
        if (line.variant.product.soldByUnit && !Number.isInteger(i.qty) && !remaining.eq(i.qty))
          bad(`«${line.variant.product.name}» se vende por unidad: devuelve unidades enteras.`);
        if (
          i.restock &&
          (i.damaged || (i.opened && line.variant.product.category.requiresLot))
        )
          bad(
            "Un producto abierto o dañado no puede volver al stock vendible.",
          );
        return { ...i, line };
      });
      const ids = [
        ...new Set(
          lines.flatMap((i) =>
            (i.line.stockAllocations as any[]).map(
              (a) => a.variantId as string,
            ),
          ),
        ),
      ].sort();
      const variants = new Map<string, any>();
      for (const variantId of ids)
        variants.set(variantId, await lockVariant(tx, variantId, actor));
      let total = d(0),
        tax = d(0),
        cost = d(0),
        wasteQty = d(0),
        wasteCost = d(0);
      // Importes devueltos por línea: quedan en la devolución para que los
      // reportes usen exactamente lo registrado (R7-04).
      const parts: {
        cost: number;
        total: number;
        tax: number;
        wasteQty: number;
        wasteCost: number;
      }[] = [];
      // Lo que ya contabilizaron las devoluciones anteriores, línea por línea.
      const history = replayReturns(sale, sale.returns);
      for (const i of lines) {
        const before = d(i.line.returnedQty),
          after = before.plus(i.qty);
        const back = (value: ReturnType<typeof d>) =>
          returnedAt(value, i.line.qty, after).minus(
            returnedAt(value, i.line.qty, before),
          );
        // Total e ITBIS con redondeo acumulado, como el costo: devolver de a
        // una unidad suma exactamente lo cobrado (R9-dinero-2).
        const lineTotal = back(d(i.line.lineTotal)),
          lineTax = back(d(i.line.tax));
        total = total.plus(lineTotal);
        tax = tax.plus(lineTax);
        // Costo devuelto: valor de las asignaciones (exacto en combos), con
        // redondeo acumulado para que varias devoluciones sumen exactamente el
        // costo de la venta.
        let lineCost = d(0);
        if (i.restock) {
          lineCost = back(allocationCost(i.line));
          // La devolución que completa la línea cierra contra lo contabilizado
          // de verdad: el costo registrado de la línea en la venta, menos lo
          // que ya repusieron las devoluciones anteriores y lo que quedó como
          // pérdida. Con devoluciones o ventas antiguas (rondas 3 a 7) eso
          // difiere del redondeo acumulado; con datos nuevos es lo mismo
          // (R9-dinero-1, R9-dinero-7).
          const past = history.lines.get(i.line.id) ?? {
            returned: d(0),
            restocked: d(0),
            waste: d(0),
          };
          if (after.eq(i.line.qty) && past.returned.eq(before))
            lineCost = history.booked
              .get(i.line.id)!
              .minus(past.restocked)
              .minus(past.waste);
          cost = cost.plus(lineCost);
        }
        // Merma: lo que no vuelve al stock vendible queda contado y valorado
        // aparte; el costo contable de la devolución sigue en cero (R9-A05).
        const lineWasteQty = i.restock ? d(0) : d(i.qty),
          lineWasteCost = i.restock ? d(0) : back(allocationCost(i.line));
        wasteQty = wasteQty.plus(lineWasteQty);
        wasteCost = wasteCost.plus(lineWasteCost);
        parts.push({
          cost: lineCost.toNumber(),
          total: lineTotal.toNumber(),
          tax: lineTax.toNumber(),
          wasteQty: lineWasteQty.toNumber(),
          wasteCost: lineWasteCost.toNumber(),
        });
        await tx.saleItem.update({
          where: { id: i.line.id },
          data: { returnedQty: { increment: i.qty } },
        });
        for (const { allocation, qty } of returnShares(
          i.line.stockAllocations as any[],
          i.line.qty,
          i.line.returnedQty,
          i.qty,
        )) {
          const variant = variants.get(allocation.variantId);
          if (i.restock) {
            if (allocation.lotId) {
              const lot = await tx.lot.findUniqueOrThrow({
                where: { id: allocation.lotId },
              });
              if (expired(lot.expiryDate))
                bad("El lote ya venció. Registra la devolución como merma.");
              await tx.lot.update({
                where: { id: allocation.lotId },
                data: { qty: { increment: qty } },
              });
            }
            const newCost = weightedReturn(variant, qty, allocation.unitCost);
            await tx.variant.update({
              where: { id: variant.id },
              data: { costAvg: newCost },
            });
            variant.costAvg = newCost;
            await stockChange(
              tx,
              actor,
              variant,
              qty,
              "return",
              data.reason,
              sale.id,
              allocation.lotId,
            );
          } else
            await tx.inventoryMovement.create({
              data: {
                variantId: variant.id,
                lotId: allocation.lotId,
                // Cantidad física recibida como merma; el saldo vendible no
                // cambia (R9-A05).
                type: "return_waste",
                qty,
                unitCost: allocation.unitCost,
                balanceAfter: variant.stock,
                refId: sale.id,
                reason: data.reason + " (no vendible)",
                userId: actor.id,
                branchId: actor.branchId,
              },
            });
        }
      }
      const counter = await tx.counter.upsert({
        where: tenantUnique("key", "return:" + actor.branchId),
        create: { key: "return:" + actor.branchId, value: 1 },
        update: { value: { increment: 1 } },
      });
      const debtReduction = money(
        d(sale.creditBalance).lt(total) ? sale.creditBalance : total,
      );
      // Un abono por transferencia pendiente todavía no descontó la deuda. Si
      // la devolución la deja por debajo de ese abono, al verificarlo no
      // cabría y el cliente no recibiría su dinero: primero se verifica o se
      // rechaza (R9-dinero-3).
      const pending = await tx.payment.aggregate({
        where: {
          saleId: sale.id,
          entryType: "installment",
          status: "pending_verification",
        },
        _sum: { amount: true },
      });
      if (
        d(pending._sum.amount ?? 0).gt(0) &&
        d(sale.creditBalance)
          .minus(debtReduction)
          .lt(pending._sum.amount ?? 0)
      )
        bad(
          "Verifica o rechaza primero los abonos por transferencia pendientes de esta venta.",
        );
      const refundAmount = money(total.minus(debtReduction));
      // N-3 (auditoría 01 v2): mientras la transferencia de la propia venta no
      // se verifique, lo que se devuelve (en el medio que sea, también nota de
      // crédito) no puede pasar de lo realmente cobrado y no devuelto. Si no,
      // saldría efectivo que nunca llegó y, al rechazar la transferencia, el
      // cliente quedaría debiendo mercancía que ya devolvió.
      const pendingSaleTransfer = await tx.payment.aggregate({
        where: {
          saleId: sale.id,
          entryType: "sale",
          method: "transfer",
          status: "pending_verification",
        },
        _sum: { amount: true },
      });
      if (d(pendingSaleTransfer._sum.amount ?? 0).gt(0)) {
        const collected = await tx.payment.aggregate({
          where: { saleId: sale.id, status: "ok" },
          _sum: { amount: true },
        });
        const refunded = await tx.saleReturn.aggregate({
          where: { saleId: sale.id },
          _sum: { refundAmount: true },
        });
        const availableRaw = d(collected._sum.amount ?? 0).minus(
          refunded._sum.refundAmount ?? 0,
        );
        const available = availableRaw.gt(0) ? availableRaw : d(0);
        if (d(refundAmount).gt(available))
          bad(
            `La transferencia de esta venta aún no está verificada: sólo se pueden reembolsar RD$ ${formatAmount(Number(available))} de lo ya cobrado. Verifica o rechaza primero la transferencia.`,
          );
      }
      // D-06: el efectivo que se entrega tiene que estar en la caja que
      // reembolsa (la caja ya está bloqueada arriba). Sin este control, una
      // venta cobrada con tarjeta devuelta en efectivo dejaba el esperado en
      // negativo. Regla: devolver por el medio original (tarjeta,
      // transferencia) o como nota de crédito siempre procede; en efectivo,
      // sólo hasta el efectivo esperado de la caja. Cambiar el medio ya exige
      // sale:manage (gerente o administrador), que es quien registra
      // devoluciones.
      if (
        data.refundMethod === "cash" &&
        d(refundAmount).gt(0) &&
        d(refundAmount).gt((await cashExpected(tx, refundCash)).cash)
      )
        bad(
          "No hay suficiente efectivo en la caja para este reembolso. Reembolsa por el medio del pago original o como nota de crédito.",
        );
      if (debtReduction)
        await tx.sale.update({
          where: { id: sale.id },
          data: { creditBalance: { decrement: debtReduction } },
        });
      if (debtReduction)
        await refreshReceivableAlert(tx, sale.id, actor.branchId);
      const row = await tx.saleReturn.create({
        data: {
          saleId: sale.id,
          number: branchDocumentNumber("NC", actor.branchId, counter.value, 6),
          reason: data.reason,
          total: money(total),
          taxTotal: money(tax),
          costTotal: money(cost),
          wasteQty: quantity(wasteQty),
          wasteCostTotal: money(wasteCost),
          refundMethod: data.refundMethod,
          refundAmount,
          cashSessionId: data.cashSessionId,
          userId: actor.id,
          items: json(data.items.map((it, k) => ({ ...it, ...parts[k] }))),
          branchId: actor.branchId,
          operationId: data.operationId ?? null,
        },
      });
      await tx.creditNote.create({
        data: {
          returnId: row.id,
          redemptionCode: randomBytes(16).toString("hex").toUpperCase(),
          customerId: sale.customerId,
          amount: refundAmount,
          balance: data.refundMethod === "credit_note" ? refundAmount : 0,
        },
      });
      await reverseIncentives(tx, actor, "return", sale.id, row.id, data.items);
      await audit(
        tx,
        actor,
        "return",
        "sale",
        sale.id,
        undefined,
        refundApprovedBy ? { ...row, refundApprovedBy } : row,
      );
      // B-6 (auditoría 01): reembolsar por un medio que la venta no usó (p. ej.
      // efectivo de una venta con tarjeta) convierte tarjeta en efectivo. Se
      // permite a quien gestiona ventas, pero queda una alerta para revisarlo.
      // La nota de crédito (saldo en tienda) nunca la genera.
      if (data.refundMethod !== "credit_note" && Number(refundAmount) > 0) {
        const paid = await tx.payment.findMany({
          where: { saleId: sale.id, status: { not: "rejected" } },
          select: { method: true },
        });
        if (!paid.some((p) => p.method === data.refundMethod)) {
          const label: Record<string, string> = {
            cash: "efectivo",
            card: "tarjeta",
            transfer: "transferencia",
          };
          await tx.alert.upsert({
            where: tenantUnique("key", "refund-method:" + row.id),
            create: {
              key: "refund-method:" + row.id,
              type: "refund_method_mismatch",
              severity: data.refundMethod === "cash" ? "high" : "medium",
              entityId: sale.id,
              branchId: actor.branchId,
              message: `Devolución ${row.number} de ${sale.number}: RD$ ${formatAmount(Number(refundAmount))} reembolsados en ${label[data.refundMethod]}, que no es un medio con el que se cobró la venta · ${actor.name}.`,
            },
            update: {},
          });
        }
      }
      // Hallazgo 22: se avisa a la dueña DESPUÉS de confirmar la devolución
      // (la alerta nunca puede abortarla); aquí sólo se anota lo necesario.
      returnAlert =
        data.refundMethod === "cash" &&
        !can(actor.permissions, "*") &&
        d(refundAmount).gt(0)
          ? {
              returnId: row.id,
              number: row.number,
              saleId: sale.id,
              saleNumber: sale.number,
              amount: Number(refundAmount),
              limit: antirroboLimit(settings?.data, "returnCashAlertLimit"),
            }
          : null;
      return safe(row, actor);
    }, MONEY_TRANSACTION);
    if (returnAlert) {
      const alert = returnAlert;
      await safeAfterCommit("devolución en efectivo alta", () =>
        returnCashAlerts(this.db, actor, alert),
      );
    }
    if (done?.id) notify(this.db, "return", done.id);
    return done;
  }
  /**
   * D-B11 (auditoría 06 v2): antes leía todas las devoluciones de la sucursal
   * y las pasaba como `IN (…)`. Ahora una sola consulta con la relación, ordenada
   * (más reciente primero) y paginada: `limit` (1-500, 200 por defecto) y
   * `cursor` (cabecera `X-Next-Cursor` de la página anterior).
   */
  @Get("credit-notes")
  @Permit("sale:write")
  async creditNotes(
    @CurrentUser() actor: Actor,
    @Query("customerId") customerId?: string,
    @Query("code") code?: string,
    @Query("limit") limitText?: string,
    @Query("cursor") cursorText?: string,
    @Res({ passthrough: true }) res?: Response,
  ) {
    const manager = can(actor.permissions, "sale:manage");
    const normalized = code?.trim().toUpperCase();
    if (normalized && !/^[0-9A-F]{32}$/.test(normalized)) return [];
    if (!manager && !customerId && !normalized) return [];
    if (customerId) parse(uuid, customerId);
    const { limit, cursor } = parse(
      z.object({
        limit: z.coerce.number().int().min(1).max(500).default(200),
        cursor: uuid.optional(),
      }),
      { limit: limitText, cursor: cursorText },
    );
    const notes = await this.db.creditNote.findMany({
      where: {
        saleReturn: { branchId: actor.branchId },
        balance: { gt: 0 },
        ...(customerId ? { customerId } : {}),
        ...(normalized ? { redemptionCode: normalized } : {}),
        ...(!manager && !normalized ? { customerId: customerId! } : {}),
      },
      include: { saleReturn: { select: { number: true } } },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      take: limit + 1,
      ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
    });
    const more = notes.length > limit;
    if (more) notes.pop();
    if (res && more) res.setHeader("X-Next-Cursor", notes[notes.length - 1].id);
    return notes.map(({ saleReturn, redemptionCode, ...publicNote }) => ({
      ...publicNote,
      ...(manager ? { redemptionCode } : {}),
      number: saleReturn.number,
    }));
  }
  @Get("returns/:id/credit-note.pdf")
  @Permit("sale:manage")
  async creditNotePdf(
    @Param("id") id: string,
    @CurrentUser() actor: Actor,
    @Res() res: Response,
  ) {
    const returned = await this.db.saleReturn.findFirstOrThrow({
      where: { id: parse(uuid, id), branchId: actor.branchId },
    });
    const [note, settings] = await Promise.all([
      this.db.creditNote.findUniqueOrThrow({
        where: { returnId: returned.id },
      }),
      this.db.settings.findUnique({ where: tenantUnique("id", actor.branchId) }),
    ]);
    const business = (settings?.data as any) ?? {};
    res.setHeader("Content-Type", "application/pdf");
    // Nota de crédito con su código de canje: que ningún navegador ni proxy
    // compartido la guarde.
    res.setHeader("Cache-Control", "private, no-store");
    const doc = new PDFDocument({ size: "A4", margin: 48 });
    doc.pipe(res);
    doc.fontSize(22).text(business.name || "Norexos", { align: "center" });
    if (business.branchName)
      doc.fontSize(11).text(business.branchName, { align: "center" });
    if (business.address)
      doc.fontSize(10).text(business.address, { align: "center" });
    if (business.phone)
      doc.fontSize(10).text("Tel.: " + business.phone, { align: "center" });
    if (business.legalId)
      doc.fontSize(10).text("RNC: " + business.legalId, { align: "center" });
    doc
      .moveDown()
      .fontSize(16)
      .text("Nota de crédito · " + returned.number)
      .fontSize(12)
      .text("Nota interna de crédito · no fiscal")
      .text(
        "Fecha: " +
          note.createdAt.toLocaleString("es-DO", {
            timeZone: BUSINESS_TIME_ZONE,
            dateStyle: "short",
            timeStyle: "short",
          }),
      )
      .text("Importe: " + formatMoney(Number(note.amount)))
      .text("Saldo: " + formatMoney(Number(note.balance)))
      .text("Motivo de la devolución: " + returned.reason)
      .moveDown()
      .text("Código para presentar en caja:")
      .fontSize(14)
      .text(note.redemptionCode)
      .fontSize(10)
      .moveDown()
      .text("Condiciones de uso:")
      .text(
        "Presenta este código en caja. El saldo se aplica a compras en esta sucursal, se descuenta una sola vez por operación y está sujeto a verificación. No es efectivo ni comprobante fiscal.",
      );
    doc.end();
  }
  @Post("sales/:id/installments")
  @RequireTerminal()
  @Permit("*")
  async installment(
    @Param("id") id: string,
    @Body() body: unknown,
    @CurrentUser() actor: Actor,
  ) {
    return this.collect(actor, id, parse(installmentSchema, body), false);
  }
  // Cobro de una contraentrega cuando el mensajero trae el dinero: es un abono
  // de la venta (idempotente por offlineUuid) en la caja abierta de quien lo
  // recibe, en efectivo, con tarjeta (con la referencia del voucher) o por
  // transferencia (ésta, pendiente de verificar). La foto de la evidencia se
  // sube después con POST /payments/:id/proof.
  @Post("sales/:id/cod-collections")
  @RequireTerminal()
  @Permit("*")
  async codCollection(
    @Param("id") id: string,
    @Body() body: unknown,
    @CurrentUser() actor: Actor,
  ) {
    return this.collect(actor, id, parse(installmentSchema, body), true);
  }
  // Foto de la evidencia de un cobro (voucher, comprobante o el efectivo
  // recibido por WhatsApp): jpg, png o webp de hasta 2 MB. La sube quien
  // registró el cobro en su caja o quien gestiona ventas; se puede reemplazar.
  // Producto usa objetos externos por empresa y la tienda antigua conserva
  // la lectura de data URL.
  @Post("payments/:id/proof")
  @Permit("authenticated")
  @UseInterceptors(
    FileInterceptor("file", {
      limits: { fileSize: PROOF_MAX_BYTES + 1, files: 1 },
    }),
  )
  async paymentProof(
    @Param("id") id: string,
    @UploadedFile() file: any,
    @CurrentUser() actor: Actor,
    @Body() body?: unknown,
  ) {
    const expected = parse(
      z.object({
        expectedAmount: z.coerce.number().optional(),
        expectedReference: z.string().max(100).optional(),
      }),
      body ?? {},
    );
    if (!file?.buffer?.length) bad("Adjunta la foto de la evidencia.");
    if (file.size > PROOF_MAX_BYTES)
      bad("La foto debe pesar como máximo 2 MB.");
    const type = imageType(file.buffer);
    if (!type || type === "gif")
      bad("La evidencia debe ser una imagen JPG, PNG o WebP.");
    // Antes de leer el pago: si algo lo toca después, la versión ya no coincide.
    const version = await this.paymentVersion(this.db, id);
    const payment = await this.proofPayment(actor, id);
    // El archivo llega antes de entrar aquí: lo que cambió mientras viajaba, o en
    // una pantalla vieja, solo se nota contra lo que la persona veía (H05).
    if (
      (expected.expectedAmount !== undefined &&
        !d(payment.amount).eq(expected.expectedAmount)) ||
      (expected.expectedReference !== undefined &&
        (payment.reference ?? "") !== expected.expectedReference)
    )
      conflict("El pago cambió desde que elegiste la foto. Actualiza y vuelve a intentarlo.");
    const product = process.env.PRODUCT_TENANCY === "required";
    const store = product ? tenantObjectStore() : null;
    const objectKey = store ? newObjectKey("payment") : null;
    const proofUrl = objectKey
      ? paymentObjectReference(objectKey, `image/${type}`, file.buffer.length)
      : `data:image/${type};base64,${file.buffer.toString("base64")}`;
    if (store && objectKey) await reserveTenantObject(this.db, actor.tenantId, objectKey);
    if (store && objectKey) await store.put(actor.tenantId, objectKey, file.buffer, `image/${type}`);
    try {
    const summary = await this.db.$transaction(async (tx) => {
      // Venta y luego pago, el orden de los demás flujos: la evidencia apunta a la venta.
      await tx.$queryRaw`SELECT id FROM "Sale" WHERE id=${payment.saleId}::uuid FOR UPDATE`;
      // Cualquier cambio del pago durante la subida la descarta, también si volvió
      // a quedar igual (H04), cambió de importe (H05) o ya se verificó (H06).
      await tx.$queryRaw`SELECT id FROM "Payment" WHERE id=${payment.id}::uuid FOR UPDATE`;
      if (!version || (await this.paymentVersion(tx, id)) !== version)
        conflict("El pago cambió mientras subías la foto. Revísalo y vuelve a intentarlo.");
      // La anonimización bloquea la venta: o ya terminó y se ve aquí, o limpia después (H03).
      const { customer } = await tx.sale.findUniqueOrThrow({
        where: { id: payment.saleId },
        select: { customer: { select: { anonymizedAt: true } } },
      });
      if (customer?.anonymizedAt)
        conflict("El cliente fue anonimizado; ya no se guardan comprobantes suyos.");
      // El permiso de ahora, no el que tenía al empezar la subida (H08).
      const user = await tx.user.findFirst({
        where: { id: actor.id, active: true },
        select: { role: { select: { permissions: true } } },
      });
      if (!user) denied();
      await this.proofPayment({ ...actor, permissions: user.role.permissions }, id, tx);
      const proofEvidenceIds = await keepProof(tx, actor, payment);
      const row = await tx.payment.update({
        where: { id: payment.id },
        data: { proofUrl },
      });
      await audit(
        tx,
        actor,
        "payment_proof",
        "sale",
        payment.saleId,
        {
          paymentId: payment.id,
          proof: !!payment.proofUrl,
          ...(proofEvidenceIds.length ? { proofEvidenceIds } : {}),
        },
        {
          paymentId: payment.id,
          proof: `(imagen de ${Math.round(file.size / 1024)} KB)`,
        },
      );
      if (objectKey) await claimReservedObject(tx, actor.tenantId, objectKey);
      return paymentSummary(row);
    });
    return summary;
    } catch (error) {
      if (objectKey)
        await discardReservedObject(this.db, actor.tenantId, objectKey).catch(() => undefined);
      throw error;
    }
  }
  @Get("payments/:id/proof")
  @Permit("authenticated")
  async getPaymentProof(
    @Param("id") id: string,
    @CurrentUser() actor: Actor,
    @Res() res: Response,
  ) {
    const payment = await this.proofPayment(actor, id);
    if (!payment.proofUrl) bad("Este pago no tiene evidencia adjunta.");
    return this.sendProof(res, actor, payment.proofUrl);
  }
  // D3: todas las fotos conservadas, también las que ya no salen en las últimas
  // 300 entradas de la bitácora. Mismo permiso y alcance; sin la imagen.
  @Get("audit-log/proofs")
  @Header("Cache-Control", "private, no-store")
  @Permit("*")
  async auditProofs(
    @CurrentUser() actor: Actor,
    @Query("search") search = "",
    @Query("page") page = "1",
  ) {
    const text = search.trim().slice(0, 100);
    const pageNumber = Math.max(1, Math.min(100_000, Number.parseInt(page, 10) || 1));
    const rows = await this.db.paymentProofEvidence.findMany({
      where: {
        tenantId: actor.tenantId,
        branchId: actor.branchId,
        ...(text ? { sale: { number: { contains: text, mode: "insensitive" } } } : {}),
      },
      select: { id: true, createdAt: true, sale: { select: { number: true } } },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      skip: (pageNumber - 1) * 20,
      // Una fila de más dice si hay página siguiente.
      take: 21,
    });
    return {
      hasMore: rows.length > 20,
      rows: rows.slice(0, 20).map(({ sale, ...row }) => ({ ...row, number: sale.number })),
    };
  }
  // D3: foto conservada de una transferencia corregida. Mismo permiso que la
  // bitácora (GET /audit-log), que es donde aparece su id.
  @Get("audit-log/proofs/:id")
  @Permit("*")
  async auditProof(
    @Param("id") id: string,
    @CurrentUser() actor: Actor,
    @Res() res: Response,
  ) {
    const kept = await this.db.paymentProofEvidence.findFirstOrThrow({
      where: { id: parse(uuid, id), tenantId: actor.tenantId, branchId: actor.branchId },
    });
    return this.sendProof(res, actor, kept.proofUrl);
  }
  private async sendProof(res: Response, actor: Actor, proofUrl: string) {
    const object = parsePaymentObjectReference(proofUrl);
    if (object) {
      const bytes = await tenantObjectStore().get(actor.tenantId, object.key);
      res.setHeader("Cache-Control", "private, no-store");
      return res.type(object.mime).send(bytes);
    }
    const match = /^data:(image\/(?:jpeg|png|webp));base64,(.*)$/s.exec(
      proofUrl,
    );
    if (!match) bad("La evidencia guardada no tiene un formato válido.");
    res.setHeader("Cache-Control", "private, no-store");
    return res.type(match[1]).send(Buffer.from(match[2], "base64"));
  }
  // xmin: PostgreSQL lo cambia en cada escritura de la fila; no hace falta columna.
  private async paymentVersion(db: any, id: string): Promise<string | undefined> {
    const [row] = await db.$queryRaw`SELECT xmin::text AS version FROM "Payment" WHERE id=${parse(uuid, id)}::uuid`;
    return row?.version;
  }
  private async proofPayment(actor: Actor, id: string, db: any = this.db) {
    const payment = await db.payment.findFirstOrThrow({
      where: {
        id: parse(uuid, id),
        tenantId: actor.tenantId,
        OR: [
          { entryType: "installment" },
          { method: "transfer", status: "pending_verification" },
        ],
        sale: { branchId: actor.branchId },
      },
    });
    if (!can(actor.permissions, "sale:manage")) {
      const own = payment.cashSessionId
        ? await db.cashSession.findFirst({
            where: { id: payment.cashSessionId, userId: actor.id },
            select: { id: true },
          })
        : null;
      if (!own) denied();
    }
    return payment;
  }
  // 3v: resumen por persona. La agregación ocurre en PostgreSQL, no sobre
  // las primeras 500 ventas de la pantalla antigua.
  @Get("credit-accounts")
  @Header("Cache-Control", "private, no-store")
  @Permit("*")
  async creditAccounts(
    @CurrentUser() actor: Actor,
    @Query("search") search = "",
    @Query("sort") sort = "amount",
    @Query("page") page = "1",
    @Query("view") view = "open",
  ) {
    // «paid»: clientes cuyas ventas a crédito o contraentrega ya se cerraron
    // (se muestran aparte de los pendientes; dueña, 15-oct).
    const paid = view === "paid";
    const text = search.trim().slice(0, 100);
    const pageNumber = Math.max(
      1,
      Math.min(1000, Number.parseInt(page, 10) || 1),
    );
    const where: Prisma.SaleWhereInput = {
      branchId: actor.branchId,
      status: "completed",
      customerId: { not: null },
      ...(paid
        ? { creditBalance: { equals: 0 }, creditClosedAt: { not: null } }
        : { creditBalance: { gt: 0 } }),
      payments: {
        some: RECEIVABLE_PAYMENT,
      },
      ...(text
        ? { customer: { name: { contains: text, mode: "insensitive" } } }
        : {}),
    };
    const [groups, total] = await Promise.all([
      this.db.sale.groupBy({
        by: ["customerId"],
        where,
        _sum: { creditBalance: true },
        _count: { id: true },
        _min: { createdAt: true },
        _max: { creditClosedAt: true },
        orderBy: paid
          ? { _max: { creditClosedAt: "desc" } }
          : sort === "age"
            ? { _min: { createdAt: "asc" } }
            : { _sum: { creditBalance: "desc" } },
        skip: (pageNumber - 1) * 50,
        // P20: una fila de más dice si hay página siguiente.
        take: 51,
      }),
      this.db.sale.aggregate({ where, _sum: { creditBalance: true } }),
    ]);
    const hasMore = groups.length > 50;
    groups.splice(50);
    const customers = await this.db.customer.findMany({
      where: {
        id: { in: groups.flatMap((g) => (g.customerId ? [g.customerId] : [])) },
        branchId: actor.branchId,
      },
      select: { id: true, name: true, phone: true, legalId: true },
    });
    return {
      total: Number(total._sum.creditBalance ?? 0),
      page: pageNumber,
      hasMore,
      rows: groups.flatMap((g) => {
        const customer = customers.find((c) => c.id === g.customerId);
        if (!customer) return [];
        return [
          {
            customer: {
              ...customer,
              phone: maskTail(customer.phone),
              legalId: maskTail(customer.legalId),
            },
            balance: Number(g._sum.creditBalance ?? 0),
            openSales: g._count.id,
            lastClosedAt: g._max.creditClosedAt ?? null,
            oldestDays: g._min.createdAt ? daysSince(g._min.createdAt) : 0,
          },
        ];
      }),
    };
  }

  private async creditStatementData(actor: Actor, rawId: string) {
    const id = parse(uuid, rawId);
    const customer = await this.db.customer.findFirstOrThrow({
      where: { id, branchId: actor.branchId },
      select: { id: true, name: true, phone: true, legalId: true },
    });
    const sales = await this.db.sale.findMany({
      where: {
        customerId: id,
        branchId: actor.branchId,
        status: "completed",
        payments: {
          some: RECEIVABLE_PAYMENT,
        },
      },
      include: { payments: { orderBy: { createdAt: "asc" } } },
      orderBy: [{ createdAt: "asc" }, { id: "asc" }],
      take: 1001,
    });
    const visibleSales = sales.slice(0, 1000);
    const balance = await this.db.sale.aggregate({
      where: {
        customerId: id,
        branchId: actor.branchId,
        status: "completed",
        payments: {
          some: RECEIVABLE_PAYMENT,
        },
      },
      _sum: { creditBalance: true },
    });
    const userIds = [
      ...new Set(
        visibleSales.flatMap((s) =>
          s.payments.flatMap((p) => (p.receivedById ? [p.receivedById] : [])),
        ),
      ),
    ];
    const users = await this.db.user.findMany({
      where: { id: { in: userIds } },
      select: { id: true, name: true },
    });
    return {
      customer: {
        ...customer,
        phone: maskTail(customer.phone),
        legalId: maskTail(customer.legalId),
      },
      balance: Number(balance._sum.creditBalance ?? 0),
      truncated: sales.length > 1000,
      sales: visibleSales.map((s) => ({
        id: s.id,
        number: s.number,
        createdAt: s.createdAt,
        total: Number(s.total),
        balance: Number(s.creditBalance),
        closedAt: s.creditClosedAt,
        // P9 (auditoría 19-nov): también lo que se pagó al vender (no la
        // parte a crédito), para que el saldo se explique solo.
        payments: s.payments
          .filter(
            (p) =>
              p.entryType === "installment" ||
              (p.entryType === "sale" &&
                p.status !== "rejected" &&
                !isReceivableSalePayment(p)),
          )
          .map((p) => ({
            id: p.id,
            date: p.createdAt,
            method: p.method,
            amount: Number(p.amount),
            status: p.status,
            receivedBy:
              users.find((u) => u.id === p.receivedById)?.name ?? null,
            ...(p.entryType === "sale" ? { atSale: true } : {}),
          })),
      })),
    };
  }

  @Get("credit-accounts/:id")
  @Header("Cache-Control", "private, no-store")
  @Permit("*")
  creditStatement(@CurrentUser() actor: Actor, @Param("id") id: string) {
    return this.creditStatementData(actor, id);
  }

  @Get("credit-accounts/:id/statement.pdf")
  @Permit("*")
  async creditStatementPdf(
    @CurrentUser() actor: Actor,
    @Param("id") id: string,
    @Res() res: Response,
  ) {
    const statement = await this.creditStatementData(actor, id);
    if (statement.truncated)
      bad(
        "El estado de cuenta excede 1000 ventas; reduce el historial antes de exportar.",
      );
    const settings = await this.db.settings.findUnique({
      where: tenantUnique("id", actor.branchId),
    });
    const business = (settings?.data as any) ?? {};
    const doc = new PDFDocument({ size: "A4", margin: 44 });
    res.setHeader("Cache-Control", "private, no-store");
    res.setHeader("Content-Type", "application/pdf");
    res.setHeader(
      "Content-Disposition",
      'inline; filename="estado-de-cuenta.pdf"',
    );
    doc.pipe(res);
    doc.fontSize(18).text(business.name || "Norexos", { align: "center" });
    doc.fontSize(14).text("Estado de cuenta", { align: "center" });
    doc
      .fontSize(9)
      .text(
        "Emitido: " +
          new Date().toLocaleString("es-DO", { timeZone: BUSINESS_TIME_ZONE }),
      );
    doc.text("Cliente: " + statement.customer.name);
    if (statement.customer.legalId)
      doc.text("Identificación: " + statement.customer.legalId);
    if (statement.customer.phone)
      doc.text("Teléfono: " + statement.customer.phone);
    doc
      .moveDown()
      .fontSize(12)
      .text("Saldo total: " + formatMoney(statement.balance));
    doc.moveDown().fontSize(9);
    for (const sale of statement.sales) {
      if (doc.y > 700) doc.addPage();
      doc
        .font("Helvetica-Bold")
        .text(
          `${sale.number} · ${new Date(sale.createdAt).toLocaleDateString("es-DO", { timeZone: BUSINESS_TIME_ZONE })} · Venta ${formatMoney(sale.total)} · Saldo ${formatMoney(sale.balance)}`,
        );
      doc.font("Helvetica");
      for (const payment of sale.payments) {
        if (doc.y > 710) doc.addPage();
        doc.text(
          `  ${new Date(payment.date).toLocaleString("es-DO", { timeZone: BUSINESS_TIME_ZONE })} · ${payment.method} · ${formatMoney(payment.amount)} · ${payment.receivedBy ?? ""}${payment.status === "pending_verification" ? " · Por verificar" : ""}${"atSale" in payment ? " · Pagado al vender" : ""}`,
        );
      }
      doc.moveDown(0.4);
    }
    doc.moveDown().text("Formas de pago: efectivo, tarjeta o transferencia.");
    doc
      .fontSize(8)
      .text("Documento interno, sin valor fiscal", { align: "center" });
    doc.end();
  }

  @Post("credit-accounts/:id/collections")
  @RequireTerminal()
  @Permit("*")
  async collectCustomerCredit(
    @CurrentUser() actor: Actor,
    @Param("id") rawId: string,
    @Body() body: unknown,
  ) {
    const customerId = parse(uuid, rawId);
    const data = parse(creditCollectionSchema, body);
    const requestHash = createHash("sha256")
      .update(JSON.stringify({ customerId, ...data }))
      .digest("hex");
    const result = await this.db.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${currentTenantId() + ":" + data.operationId}))`;
      const existing = await tx.creditAllocationOperation.findUnique({
        where: tenantUnique("operationId", data.operationId),
      });
      if (existing) {
        if (
          existing.branchId !== actor.branchId ||
          existing.actorId !== actor.id
        )
          denied();
        if (
          existing.customerId !== customerId ||
          existing.requestHash !== requestHash
        )
          bad("La operación ya corresponde a otro cobro.");
        return existing.result;
      }
      const customer = await tx.customer.findFirst({
        where: { id: customerId, branchId: actor.branchId },
      });
      if (!customer) denied();
      if (
        !data.cashSessionId &&
        data.lines.some(
          (line) =>
            line.method === "cash" &&
            !(line.ownerConfirmed === true && can(actor.permissions, "*")),
        )
      )
        bad("Para recibir efectivo necesitas tu caja abierta.");
      // Mismo orden de bloqueos que collectLine: caja antes que ventas.
      if (data.cashSessionId) await cashLock(tx, actor, data.cashSessionId);
      const sales = await tx.sale.findMany({
        where: {
          customerId,
          branchId: actor.branchId,
          status: "completed",
          creditBalance: { gt: 0 },
          payments: {
            some: RECEIVABLE_PAYMENT,
          },
        },
        select: { id: true, createdAt: true, creditBalance: true },
        orderBy: { id: "asc" },
        take: 1001,
      });
      if (sales.length > 1000)
        bad("Hay más de 1000 créditos abiertos; contacta a soporte.");
      // Orden de bloqueos estable entre dos operaciones concurrentes.
      for (const sale of sales)
        await tx.$executeRaw`SELECT 1 FROM "Sale" WHERE id=${sale.id}::uuid FOR UPDATE`;
      const balances = await tx.sale.findMany({
        where: { id: { in: sales.map((s) => s.id) }, branchId: actor.branchId },
        select: { id: true, createdAt: true, creditBalance: true },
      });
      const reserved = await tx.payment.groupBy({
        by: ["saleId"],
        where: {
          saleId: { in: sales.map((s) => s.id) },
          entryType: "installment",
          status: "pending_verification",
        },
        _sum: { amount: true },
      });
      const available = balances.map((s) => ({
        id: s.id,
        createdAt: s.createdAt,
        availableCents: Math.max(
          0,
          Math.round(Number(s.creditBalance) * 100) -
            Math.round(
              Number(
                reserved.find((p) => p.saleId === s.id)?._sum.amount ?? 0,
              ) * 100,
            ),
        ),
      }));
      const payments: any[] = [];
      for (const line of data.lines) {
        let allocation: ReturnType<typeof allocateCredit>;
        try {
          allocation = allocateCredit(available, Math.round(line.amount * 100));
        } catch (error) {
          bad((error as Error).message);
        }
        for (const part of allocation) {
          const key = lineKey(data.operationId, payments.length);
          const row = await this.collectLine(
            tx,
            actor,
            part.saleId,
            {
              ...line,
              amount: part.amountCents / 100,
              cashSessionId: data.cashSessionId,
            },
            key,
            true,
          );
          payments.push({ saleId: part.saleId, ...paymentSummary(row) });
          available.find((s) => s.id === part.saleId)!.availableCents -=
            part.amountCents;
        }
      }
      const response = {
        payments,
        allocated: payments.map((p) => ({
          saleId: p.saleId,
          amount: p.amount,
          method: p.method,
        })),
      };
      await tx.creditAllocationOperation.create({
        data: {
          operationId: data.operationId,
          branchId: actor.branchId,
          customerId,
          actorId: actor.id,
          requestHash,
          result: response,
        },
      });
      await audit(
        tx,
        actor,
        "credit_customer_collection",
        "customer",
        customerId,
        undefined,
        { operationId: data.operationId, allocated: response.allocated },
      );
      return response;
    }, MONEY_TRANSACTION);
    for (const row of (result as any).payments)
      notify(this.db, "collection", row.id);
    return result;
  }

  // Créditos y contraentregas pendientes: sólo la administración puede verlos
  // y registrar cómo entró el dinero.
  @Get("cod/pending")
  @Permit("sale:write")
  async codPending(
    @CurrentUser() actor: Actor,
    @Query("state") stateParam?: string,
  ) {
    // pending (abiertos y parciales, por defecto), closed (saldados) o all.
    const state = ["pending", "closed", "all"].includes(stateParam ?? "")
      ? (stateParam as "pending" | "closed" | "all")
      : "pending";
    const receivablePayment = { some: RECEIVABLE_PAYMENT };
    const sales = await this.db.sale.findMany({
      where: {
        branchId: actor.branchId,
        status: "completed",
        payments: { ...receivablePayment },
        ...(state === "pending"
          ? { creditBalance: { gt: 0 } }
          : state === "closed"
            ? { creditBalance: { lte: 0 }, creditClosedAt: { not: null } }
            : {
                OR: [
                  { creditBalance: { gt: 0 } },
                  { creditClosedAt: { not: null } },
                ],
              }),
      },
      include: { payments: true },
      orderBy:
        state === "closed" ? { creditClosedAt: "desc" } : { createdAt: "asc" },
      take: 500,
    });
    const userIds = [
      ...new Set(
        sales.flatMap((s) => [
          s.sellerId,
          ...(s.creditClosedById ? [s.creditClosedById] : []),
          ...s.payments.flatMap((p) =>
            p.receivedById ? [p.receivedById] : [],
          ),
        ]),
      ),
    ];
    const [customers, users] = await Promise.all([
      this.db.customer.findMany({
        where: {
          id: {
            in: sales.flatMap((s) => (s.customerId ? [s.customerId] : [])),
          },
        },
        select: { id: true, name: true, phone: true },
      }),
      this.db.user.findMany({
        where: { id: { in: userIds } },
        select: { id: true, name: true },
      }),
    ]);
    const nameOf = (id?: string | null) =>
      users.find((u) => u.id === id)?.name ?? null;
    const sum = (rows: { amount: unknown }[]) =>
      money(rows.reduce((a, p) => a.plus(p.amount as any), d(0)));
    const now = new Date();
    const blind = await blindSalesScope(this.db, actor);
    return sales.flatMap((s) => {
      // B-01: venta de la caja abierta o con un abono a ella: sin importes.
      const hide =
        inBlindScope(blind, s) ||
        (!!blind && s.payments.some((p) => p.cashSessionId === blind.id));
      const collections = s.payments.filter(
        (p) => p.entryType === "installment",
      );
      const receivableAmount = sum(
        s.payments.filter(
          (p) =>
            p.entryType === "sale" &&
            (["credit", "cod"].includes(p.method) || p.status === "rejected"),
        ),
      );
      const pending = Number(s.creditBalance);
      // Pagado = lo que ya descontó la deuda (cobros verificados). Lo que
      // se pagó al vender (efectivo del cobro parcial) no es parte del crédito.
      const collected = Number(
        sum(collections.filter((p) => p.status === "ok")),
      );
      if (state === "pending" && pending <= 0) return [];
      const status =
        pending <= 0 ? "closed" : collected > 0 ? "partial" : "open";
      return [
        {
          saleId: s.id,
          number: s.number,
          createdAt: s.createdAt,
          // Días que lleva sin cerrarse; si ya se cerró, los que tardó.
          ageDays: daysSince(s.createdAt, s.creditClosedAt ?? now),
          receivableKind: s.receivableKind,
          status,
          cashSessionId: s.cashSessionId,
          total: hide ? null : Number(s.total),
          codAmount: hide ? null : receivableAmount,
          receivableAmount: hide ? null : receivableAmount,
          collected: hide ? null : collected,
          pending: hide ? null : pending,
          ...(hide ? { hiddenUntilClose: true } : {}),
          closedAt: s.creditClosedAt,
          closedBy: nameOf(s.creditClosedById),
          // Transferencias del mensajero registradas que falta verificar.
          pendingVerification: hide
            ? null
            : sum(
                collections.filter((p) => p.status === "pending_verification"),
              ),
          collections: hide
            ? []
            : collections.map((p) => ({
                ...paymentSummary(p),
                paymentId: p.id,
                amount: Number(p.amount),
                receivedBy: nameOf(p.receivedById),
              })),
          customer: customerForActor(
            customers.find((c) => c.id === s.customerId) ?? null,
            actor,
          ),
          seller: users.find((u) => u.id === s.sellerId) ?? null,
          notes: s.notes,
        },
      ];
    });
  }
  private async collect(
    actor: Actor,
    id: string,
    data: z.infer<typeof installmentSchema>,
    codOnly: boolean,
  ) {
    const row = await this.db.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtext(${data.offlineUuid}))::text AS locked`;
      const existing = await tx.payment.findUnique({
        where: tenantUnique("idempotencyKey", data.offlineUuid),
      });
      if (existing) {
        if (
          existing.saleId !== id ||
          Number(existing.amount) !== data.amount ||
          existing.method !== data.method ||
          existing.cashSessionId !== data.cashSessionId
        )
          bad("El UUID ya corresponde a otro abono.");
        const own = await tx.cashSession.findFirst({
          where: {
            id: existing.cashSessionId!,
            branchId: actor.branchId,
            userId: actor.id,
          },
        });
        if (!own) denied();
        return existing;
      }
      const { offlineUuid, ...line } = data;
      return this.collectLine(tx, actor, id, line, offlineUuid, codOnly);
    });
    notify(this.db, "collection", row.id);
    return row;
  }
  // Un cobro de la pantalla «Créditos pendientes»: varias líneas de pago
  // (efectivo, tarjeta, transferencia) de una misma venta a crédito, todas o
  // ninguna. Sólo administración. El efectivo entra a la caja ABIERTA de quien
  // registra el cobro; sin caja sólo se aceptan tarjeta y transferencia.
  // Idempotente por `operationId`: cada línea guarda una clave derivada, así
  // que repetir el envío devuelve los mismos pagos y no descuenta dos veces.
  @Post("sales/:id/credit-collections")
  @RequireTerminal()
  @Permit("sale:write")
  async creditCollection(
    @Param("id") id: string,
    @Body() body: unknown,
    @CurrentUser() actor: Actor,
  ) {
    const data = parse(creditCollectionSchema, body);
    // Las cajeras cierran créditos en efectivo (el dinero entra a su caja);
    // tarjeta y transferencia las registra la administración (dueña, 15-oct).
    if (
      !can(actor.permissions, "sale:manage") &&
      data.lines.some((l) => l.method !== "cash")
    )
      bad(
        "Las cajeras solo cierran créditos en efectivo. La tarjeta y la transferencia las registra la administración.",
      );
    const keys = data.lines.map((_, i) => lineKey(data.operationId, i));
    // «El efectivo ya lo tiene la dueña»: la administración lo marca sola; la
    // cajera necesita el PIN de un gerente, que queda como quien lo recibió.
    let ownerApprovedBy: string | null = can(actor.permissions, "*")
      ? actor.id
      : null;
    if (
      !ownerApprovedBy &&
      data.lines.some((l) => l.method === "cash" && l.ownerConfirmed === true)
    ) {
      if (!data.managerPin)
        bad(
          `Para registrar efectivo que ya tiene ${ownerWord()} hace falta el PIN de un gerente.`,
        );
      ownerApprovedBy = await managerPinApproval(
        this.db,
        actor,
        data.managerPin,
      );
    }
    const rows = await this.db.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtext(${data.operationId}))::text AS locked`;
      const existing = await tx.payment.findMany({
        where: { idempotencyKey: { in: keys } },
      });
      if (existing.length) {
        const same =
          existing.length === keys.length &&
          existing.every((p) => {
            const i = keys.indexOf(p.idempotencyKey!);
            const l = data.lines[i];
            return (
              p.saleId === id &&
              l &&
              Number(p.amount) === l.amount &&
              p.method === l.method
            );
          });
        if (!same) bad("La operación ya corresponde a otro cobro.");
        if (
          existing.some(
            (p) =>
              p.receivedById !== actor.id && p.receivedById !== ownerApprovedBy,
          )
        )
          denied();
        return existing.sort(
          (a, b) =>
            keys.indexOf(a.idempotencyKey!) - keys.indexOf(b.idempotencyKey!),
        );
      }
      // La dueña puede cerrar en efectivo lo que tiene en la mano, sin caja.
      const ownerCash = (l: { method: string; ownerConfirmed?: boolean }) =>
        l.method === "cash" && l.ownerConfirmed === true && !!ownerApprovedBy;
      if (
        !data.cashSessionId &&
        data.lines.some((l) => l.method === "cash" && !ownerCash(l))
      )
        bad(
          "Para recibir efectivo necesitas tu caja abierta. Ábrela en Caja o registra solo tarjeta o transferencia.",
        );
      const total = data.lines.reduce((a, l) => a.plus(l.amount), d(0));
      const out: any[] = [];
      for (let i = 0; i < data.lines.length; i++)
        out.push(
          await this.collectLine(
            tx,
            actor,
            id,
            {
              ...data.lines[i],
              cashSessionId: data.cashSessionId,
              ownerApprovedBy: ownerApprovedBy ?? undefined,
            },
            keys[i],
            true,
          ),
        );
      await audit(tx, actor, "credit_collection", "sale", id, undefined, {
        operationId: data.operationId,
        total: money(total),
        ownerApprovedBy: data.lines.some((l) => ownerCash(l))
          ? ownerApprovedBy
          : undefined,
        lines: out.map((p) => ({
          paymentId: p.id,
          method: p.method,
          amount: Number(p.amount),
          status: p.status,
        })),
      });
      return out;
    });
    for (const r of rows) notify(this.db, "collection", r.id);
    const sale = await this.db.sale.findUniqueOrThrow({
      where: { id },
      select: { creditBalance: true, creditClosedAt: true },
    });
    return {
      payments: rows.map(paymentSummary),
      pending: Number(sale.creditBalance),
      closed: !!sale.creditClosedAt,
    };
  }
  // Un solo cobro dentro de una transacción ya abierta (lo usan el abono
  // individual y el cobro por líneas).
  private async collectLine(
    tx: any,
    actor: Actor,
    id: string,
    data: Omit<
      z.infer<typeof installmentSchema>,
      "offlineUuid" | "cashSessionId"
    > & {
      cashSessionId?: string;
      ownerConfirmed?: boolean;
      // Quien confirmó con su PIN que el efectivo lo tiene la dueña.
      ownerApprovedBy?: string;
    },
    idempotencyKey: string,
    codOnly: boolean,
  ) {
    // La dueña/administración que da por recibida una transferencia o un
    // efectivo que tiene en la mano no depende de ninguna caja ni equipo: el
    // dinero cayó al banco o lo tiene ella, no una caja (orden de la dueña,
    // 17-oct). La transferencia pide solo el banco, como guía. Lo normal
    // sigue siendo que la cajera reciba el efectivo en su caja.
    const ownerClosed =
      (data.method === "transfer" || data.method === "cash") &&
      data.ownerConfirmed === true &&
      (can(actor.permissions, "*") ||
        (data.method === "cash" && !!data.ownerApprovedBy));
    if (ownerClosed) data = { ...data, cashSessionId: undefined };
    if (data.cashSessionId) await cashLock(tx, actor, data.cashSessionId);
    else if (data.method === "cash" && !ownerClosed)
      bad(
        "Para recibir efectivo necesitas tu caja abierta. Ábrela en Caja o registra solo tarjeta o transferencia.",
      );
    await tx.$queryRaw`SELECT id FROM "Sale" WHERE id=${parse(uuid, id)}::uuid FOR UPDATE`;
    const sale = await tx.sale.findFirstOrThrow({
      where: { id, branchId: actor.branchId, status: "completed" },
    });
    const receivable = !!(await tx.payment.count({
      where: { saleId: id, ...RECEIVABLE_PAYMENT },
    }));
    if (codOnly && !receivable)
      bad("Esta venta no tiene crédito / contraentrega pendiente.");
    const pending = await tx.payment.aggregate({
      where: {
        saleId: id,
        entryType: "installment",
        status: "pending_verification",
      },
      _sum: { amount: true },
    });
    if (
      d(sale.creditBalance)
        .minus(pending._sum.amount ?? 0)
        .lt(data.amount)
    )
      bad(
        receivable
          ? "El cobro supera el saldo pendiente."
          : "El abono supera el saldo pendiente.",
      );
    // El mensajero cobra con un terminal o enlace de pago: basta la
    // referencia del voucher.
    if (codOnly && data.method === "card" && !data.reference?.trim())
      bad("Indica la referencia del voucher de la tarjeta.");
    if (
      !codOnly &&
      data.method === "card" &&
      (!data.cardLast4 || !data.approvalCode)
    )
      bad("Indica los últimos 4 dígitos y la aprobación de tarjeta.");
    // La dueña/administración que cierra un cobro por transferencia no tiene
    // que verificarlo ni dar referencia: su palabra basta (orden de la dueña,
    // 15-oct); solo indica el banco donde cayó. Para el resto de usuarias
    // sigue igual: banco, referencia y verificación de la administración.
    if (data.method === "transfer" && ownerClosed && !data.bank?.trim())
      bad("Indica en qué banco cayó la transferencia.");
    if (
      data.method === "transfer" &&
      !ownerClosed &&
      (!data.bank || !data.reference)
    )
      bad("Indica banco y referencia de transferencia.");
    const settings = await tx.settings.findUnique({
      where: tenantUnique("id", actor.branchId),
    });
    const {
      cashSessionId,
      ownerConfirmed: _confirmed,
      ownerApprovedBy,
      ...payment
    } = data;
    // Queda marcado en el pago para distinguirlo del efectivo de una caja.
    // La marca va siempre primero: el cuadre y el aviso la buscan así y una
    // referencia propia no la puede quitar (hallazgo de Claude PC, 25-oct).
    if (ownerClosed && data.method === "cash")
      payment.reference = (
        OWNER_CASH_MARK +
        (payment.reference?.trim() ? " · " + payment.reference.trim() : "")
      ).slice(0, 100);
    const row = await tx.payment.create({
      data: {
        ...payment,
        saleId: id,
        cashSessionId: cashSessionId ?? null,
        receivedById: (ownerClosed && ownerApprovedBy) || actor.id,
        idempotencyKey,
        entryType: "installment",
        tendered: data.amount,
        feeAmount:
          data.method === "card"
            ? money(
                d(data.amount)
                  .times(Number((settings?.data as any)?.cardFeePercent ?? 2.5))
                  .div(100),
              )
            : 0,
        status:
          data.method === "transfer" && !ownerClosed
            ? "pending_verification"
            : "ok",
      },
    });
    if (data.method !== "transfer" || ownerClosed) {
      await tx.sale.update({
        where: { id },
        data: { creditBalance: { decrement: data.amount } },
      });
      await refreshReceivableAlert(tx, id, actor.branchId);
      await settleCredit(tx, actor, id);
      await syncCreditIncentives(tx, actor, id, "collection", row.id);
    }
    await audit(
      tx,
      actor,
      receivable ? "receivable_collected" : "installment",
      "sale",
      id,
      undefined,
      row,
    );
    return row;
  }
  @Get("sales/:id/receipt.pdf")
  @Permit("sale:write")
  async receipt(
    @Param("id") id: string,
    @CurrentUser() actor: Actor,
    @Res() res: Response,
  ) {
    const sale = await this.db.sale.findFirstOrThrow({
      where: {
        id: parse(uuid, id),
        branchId: actor.branchId,
        ...(can(actor.permissions, "sale:manage")
          ? {}
          : { sellerId: actor.id }),
      },
      include: {
        items: { include: { variant: { include: { product: true } } } },
        payments: true,
        returns: true,
      },
    });
    const settings = await this.db.settings.findUnique({
      where: tenantUnique("id", actor.branchId),
    });
    // SEC-05: este recibo es interno y no fiscal; la vendedora lo descarga
    // con la cédula/RNC y el teléfono del cliente enmascarados.
    const [customer, seller] = await Promise.all([
      sale.customerId
        ? this.db.customer
            .findUnique({ where: { id: sale.customerId } })
            .then((c) => customerForActor(c, actor))
        : null,
      this.db.user.findUnique({ where: { id: sale.sellerId } }),
    ]);
    const business = (settings?.data as any) ?? {};
    const doc = new PDFDocument({
      size: "A4",
      margin: 48,
      bufferPages: true,
    });
    res.setHeader("Content-Type", "application/pdf");
    // Recibo con datos de la venta y del cliente: sin caché compartida.
    res.setHeader("Cache-Control", "private, no-store");
    res.setHeader(
      "Content-Disposition",
      `inline; filename="${sale.number}.pdf"`,
    );
    doc.pipe(res);
    // B-01: con la bandera encendida, el recibo de la caja abierta sale sin
    // importes (la venta recién cobrada se imprime en la caja con el POST).
    drawSaleReceipt(doc, {
      sale,
      business,
      customer,
      seller,
      hidden: inBlindScope(await blindSalesScope(this.db, actor), sale),
    });
    doc.end();
  }
}
// Clave determinista (con forma de UUID) de la línea `index` de un cobro.
function lineKey(operationId: string, index: number) {
  const h = createHash("sha256")
    .update(operationId + ":" + index)
    .digest("hex");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-a${h.slice(17, 20)}-${h.slice(20, 32)}`;
}
export const OWNER_CASH_MARK = "Recibido por la dueña";
const creditLineSchema = z.object({
  amount: moneyAmount().transform((v) => money(v)),
  method: z.enum(["cash", "card", "transfer"]),
  bank: z.string().max(100).optional(),
  reference: z.string().max(100).optional(),
  cardLast4: z
    .string()
    .regex(/^\d{4}$/)
    .optional(),
  approvalCode: z.string().max(100).optional(),
  // Solo administración: la transferencia recibida se da por buena sin
  // referencia ni verificación (orden de la dueña, 15-oct).
  ownerConfirmed: z.boolean().optional(),
});
const creditCollectionSchema = z.object({
  operationId: uuid,
  cashSessionId: uuid.optional(),
  // PIN de gerente: la cajera marca «este efectivo ya lo tiene la dueña»
  // (orden de la dueña 24-oct, bloque A1 del veredicto de Gemini).
  managerPin: z
    .string()
    .regex(/^\d{4,6}$/)
    .optional(),
  lines: z.array(creditLineSchema).min(1).max(6),
});
const installmentSchema = z.object({
  offlineUuid: uuid,
  cashSessionId: uuid,
  // Centavos exactos (R9-dinero-5): lo guardado en el pago es lo que
  // descuenta la deuda y lo que compara un reintento.
  amount: moneyAmount().transform((v) => money(v)),
  method: z.enum(["cash", "card", "transfer"]),
  bank: z.string().max(100).optional(),
  reference: z.string().max(100).optional(),
  cardLast4: z
    .string()
    .regex(/^\d{4}$/)
    .optional(),
  approvalCode: z.string().max(100).optional(),
});
function weightedReturn(variant: any, qty: number, cost: number) {
  if (Number(variant.totalStock) <= 0) return money(cost);
  return money(
    d(variant.totalStock)
      .times(variant.costAvg)
      .plus(d(qty).times(cost))
      .div(d(variant.totalStock).plus(qty)),
  );
}
// La devolución guardada con esa clave de operación, ¿pide lo mismo que este
// envío? Se compara lo que decide el resultado: venta, caja, método y cada
// línea; el motivo y los importes calculados ya quedaron en la fila (R9-A01).
function sameReturnRequest(prior: any, data: any) {
  const stored = (prior.items as any[]) ?? [];
  return (
    prior.saleId === data.saleId &&
    prior.cashSessionId === data.cashSessionId &&
    prior.refundMethod === data.refundMethod &&
    prior.reason === data.reason &&
    stored.length === data.items.length &&
    data.items.every(
      (item: any, k: number) =>
        stored[k].saleItemId === item.saleItemId &&
        Number(stored[k].qty) === Number(item.qty) &&
        !!stored[k].restock === !!item.restock &&
        !!stored[k].opened === !!item.opened &&
        !!stored[k].damaged === !!item.damaged,
    )
  );
}
