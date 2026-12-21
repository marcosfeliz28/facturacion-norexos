import Decimal from "decimal.js";
import { z } from "zod";
// La API usa esta misma instancia de zod. Con la API compilada (CommonJS) un
// import directo de "zod" cargaría otra copia y sus errores no se reconocerían
// (R4-08).
export { z, ZodError } from "zod";

Decimal.set({ precision: 28, rounding: Decimal.ROUND_HALF_UP });
export const d = (value: Decimal.Value) => new Decimal(value);
// «+ 0» convierte el −0 (p. ej. money(−0.004)) en 0: si no, se imprimía
// «RD$ -0.00».
export const money = (value: Decimal.Value) =>
  d(value).toDecimalPlaces(2).toNumber() + 0;
export const paymentReceiptLine = (payment: {
  method: string;
  tendered: Decimal.Value;
  amount: Decimal.Value;
  change: Decimal.Value;
}) =>
  `${payment.method}: Recibido RD$ ${payment.tendered} · Aplicado RD$ ${payment.amount} · Cambio RD$ ${payment.change}`;
// INI-01: «Consumidor final» es el cliente genérico del mostrador; una deuda
// a su nombre no tiene a quién cobrársela.
export const isWalkInCustomer = (name: unknown) =>
  /^consumidor final$/i.test(String(name ?? "").trim());
export const quantity = (value: Decimal.Value) =>
  d(value).toDecimalPlaces(3).toNumber();
// Las existencias se guardan con 3 decimales. Una cantidad más fina se
// redondearía en el stock pero no en el costo (R4-03): se rechaza siempre.
export const isStockQty = (value: number) =>
  Number.isFinite(value) &&
  Math.abs(value * 1000 - Math.round(value * 1000)) < 1e-6;
const QTY_PRECISION = "debe tener como máximo 3 decimales";
/** Cantidad de mercancía positiva: mínimo 0.001 y como máximo 3 decimales. */
export const stockQty = (max = 1000000) =>
  z
    .number()
    .min(0.001, "debe ser al menos 0.001")
    .max(max)
    .refine(isStockQty, QTY_PRECISION);
// Los importes de dinero se guardan con 2 decimales. Uno más fino se
// redondearía en el pago pero no en la deuda que descuenta, ni en la
// comparación de un reintento (R9-dinero-5): se rechaza siempre.
export const isMoneyAmount = (value: number) =>
  Number.isFinite(value) &&
  Math.abs(value * 100 - Math.round(value * 100)) < 1e-6;
/** Importe de dinero positivo (o desde 0) con como máximo 2 decimales. */
export const moneyAmount = (max = 100000000, allowZero = false) =>
  (allowZero ? z.number().nonnegative() : z.number().positive())
    .max(max)
    .refine(isMoneyAmount, "debe tener como máximo 2 decimales");
/**
 * Cantidad derivada exacta, por ejemplo componente × combos vendidos (R6-01).
 * Devuelve null si el resultado no cabe en el stock: menor que 0.001 o con más
 * de 3 decimales. Nunca redondea: redondear desconecta el cobro del consumo.
 */
export const derivedStockQty = (...factors: Decimal.Value[]) => {
  const value = factors.reduce<Decimal>((acc, f) => acc.times(f), d(1));
  return value.gte(0.001) && value.decimalPlaces() <= 3
    ? value.toNumber()
    : null;
};
// Reparto exacto de una devolución entre las asignaciones de stock de la línea
// (lotes y componentes de combo), en milésimas y sin redondeos acumulados
// (R6-01). Por cada variante, lo devuelto hasta ahora corresponde a la
// proporción acumulada de la línea; las asignaciones se llenan en orden, así
// varias devoluciones parciales suman exactamente lo que se tomó de cada lote.
export function returnShares(
  allocations: { variantId: string; qty: number; [k: string]: any }[],
  lineQty: Decimal.Value,
  returnedBefore: Decimal.Value,
  returning: Decimal.Value,
) {
  const out: { allocation: (typeof allocations)[number]; qty: number }[] = [];
  const before = d(returnedBefore),
    after = before.plus(returning);
  const groups = new Map<string, typeof allocations>();
  for (const a of allocations)
    groups.set(a.variantId, [...(groups.get(a.variantId) ?? []), a]);
  for (const list of groups.values()) {
    const taken = list.reduce((s, a) => s.plus(a.qty), d(0));
    const target = (returned: Decimal) =>
      d(quantity(taken.times(returned).div(lineQty)));
    let restBefore = target(before),
      restAfter = target(after);
    for (const allocation of list) {
      const cap = d(allocation.qty);
      const clamp = (v: Decimal) => (v.lt(0) ? d(0) : v.gt(cap) ? cap : v);
      const qty = clamp(restAfter).minus(clamp(restBefore));
      restBefore = restBefore.minus(cap);
      restAfter = restAfter.minus(cap);
      if (qty.gt(0)) out.push({ allocation, qty: qty.toNumber() });
    }
  }
  return out;
}
/**
 * Costo exacto de una línea vendida: lo que valían sus asignaciones de stock
 * (lotes o componentes de combo). En combos, unitCost está redondeado a
 * centavos por unidad; las asignaciones no. Un combo anterior a la ronda 7
 * vendido en fracción guardó cantidades redondeadas (sin "exact"): para él vale
 * el costo registrado, unitCost × qty.
 */
export function allocationCost(line: {
  qty: Decimal.Value;
  unitCost: Decimal.Value;
  variantId?: string;
  stockAllocations?: unknown;
}) {
  const allocations = Array.isArray(line.stockAllocations)
    ? (line.stockAllocations as {
        qty?: unknown;
        unitCost?: unknown;
        variantId?: unknown;
        exact?: unknown;
      }[])
    : [];
  const kit = allocations.some(
    (a) => line.variantId !== undefined && a?.variantId !== line.variantId,
  );
  if (
    allocations.length &&
    allocations.every(
      (a) => typeof a?.qty === "number" && typeof a?.unitCost === "number",
    ) &&
    // Combos antiguos: sus cantidades eran exactas si se vendieron enteros
    // (componente con 3 decimales × unidades enteras).
    (!kit ||
      allocations.every((a) => a?.exact === true) ||
      d(line.qty).isInteger())
  )
    return allocations.reduce(
      (s, a) => s.plus(d(a.qty as number).times(a.unitCost as number)),
      d(0),
    );
  return d(line.unitCost).times(line.qty);
}
/**
 * Importe acumulado de lo devuelto de una línea, redondeado a centavos:
 * money(valor × devuelto / cantidad). Cada devolución toma la diferencia entre
 * el acumulado después y antes, así varias devoluciones parciales suman
 * exactamente el importe de la línea (total, ITBIS o costo).
 */
export const returnedAt = (
  value: Decimal.Value,
  lineQty: Decimal.Value,
  returned: Decimal.Value,
) => d(money(d(value).times(returned).div(lineQty)));
/** Reparte un importe en centavos según los pesos, con el resto en el último. */
export function splitCents(total: Decimal.Value, weights: Decimal.Value[]) {
  const sum = weights.reduce<Decimal>((s, w) => s.plus(w), d(0));
  let given = d(0);
  const shares = weights.map((w, n) => {
    const share =
      n === weights.length - 1
        ? d(total).minus(given)
        : d(
            money(
              sum.isZero()
                ? d(total).div(weights.length)
                : d(total).times(w).div(sum),
            ),
          );
    given = given.plus(share);
    return share;
  });
  // Auditoría de dinero (18-dic): con muchas partes y un total pequeño, los
  // redondeos hacia arriba se pasaban del total y la última parte quedaba
  // negativa (0.04 entre 6 → …, −0.01). Sólo en ese caso se reparte por el
  // mayor resto: cada parte toma sus centavos enteros y los que faltan van a
  // los restos más grandes (en empate, a la parte más al final). Los demás
  // repartos no cambian, así lo ya contabilizado no se mueve un centavo.
  const t = d(total);
  const outside = shares.some((x) =>
    t.gte(0) ? x.lt(0) || x.gt(t) : x.gt(0) || x.lt(t),
  );
  if (!outside || weights.some((w) => d(w).lt(0))) return shares;
  return largestRemainder(t, weights, sum);
}
function largestRemainder(total: Decimal, weights: Decimal.Value[], sum: Decimal) {
  const cents = total.abs().times(100);
  const exact = weights.map((w) =>
    sum.isZero() ? cents.div(weights.length) : cents.times(w).div(sum),
  );
  const base = exact.map((x) => x.floor());
  let left = cents.minus(base.reduce((s, x) => s.plus(x), d(0)));
  const order = exact
    .map((x, n) => ({ n, rest: x.minus(base[n]) }))
    .sort((a, b) => b.rest.comparedTo(a.rest) || b.n - a.n);
  for (const { n } of order) {
    if (left.lt(1)) break;
    base[n] = base[n].plus(1);
    left = left.minus(1);
  }
  // Un total con fracción de centavo deja ese pico en la última parte.
  base[base.length - 1] = base[base.length - 1].plus(left);
  return base.map((x) =>
    total.isNeg() && !x.isZero() ? x.div(100).negated() : x.div(100),
  );
}
type BookedLine = {
  id: string;
  qty: Decimal.Value;
  unitCost: Decimal.Value;
  variantId?: string;
  stockAllocations?: unknown;
};
/**
 * Costo contabilizado de cada línea de una venta (R9-dinero-7). Desde la ronda
 * 7 final Sale.costTotal es la suma del costo redondeado de cada línea; antes
 * era el redondeo de la suma. Si no coinciden, Sale.costTotal se reparte en
 * proporción al costo de cada línea (resto en la última, por id) para que el
 * reporte de utilidad y las devoluciones cuadren con el dashboard. Se calcula
 * al leer: la contabilidad ya cerrada no se reescribe.
 */
export function bookedLineCosts(sale: {
  costTotal: Decimal.Value;
  items: BookedLine[];
}) {
  const lines = [...sale.items].sort((a, b) => a.id.localeCompare(b.id));
  const exact = lines.map((line) => allocationCost(line));
  const rounded = exact.map((value) => d(money(value)));
  const shares = rounded.reduce((s, v) => s.plus(v), d(0)).eq(sale.costTotal)
    ? rounded
    : splitCents(sale.costTotal, exact);
  return new Map(lines.map((line, n) => [line.id, shares[n]]));
}
/**
 * Recorre las devoluciones de una venta en orden y devuelve, por cada parte
 * (clave "idDevolución#posición"), lo devuelto antes en su línea y el costo que
 * contabilizó (R9-dinero-1, R9-dinero-6). Desde la ronda 8 cada parte guarda su
 * costo. Antes no: se reconstruye con el redondeo acumulado de la ronda 7 y, si
 * esa reconstrucción no suma SaleReturn.costTotal (rondas 3 a 6 redondeaban la
 * suma de unitCost × qty), se reparte costTotal en proporción al costo
 * contabilizado de cada línea. Por línea resume lo devuelto, el costo repuesto
 * y el costo que quedó como pérdida (partes no repuestas).
 */
export function replayReturns(
  sale: { costTotal: Decimal.Value; items: BookedLine[] },
  returns: {
    id: string;
    number?: string;
    createdAt?: Date | string;
    costTotal: Decimal.Value;
    items: unknown;
  }[],
) {
  const booked = bookedLineCosts(sale);
  const byId = new Map(sale.items.map((line) => [line.id, line]));
  const parts = new Map<
    string,
    { line: BookedLine; before: Decimal; restock: boolean; cost: Decimal }
  >();
  const lines = new Map<
    string,
    { returned: Decimal; restocked: Decimal; waste: Decimal }
  >();
  const ordered = [...returns].sort(
    (a, b) =>
      +new Date(a.createdAt ?? 0) - +new Date(b.createdAt ?? 0) ||
      String(a.number ?? "").localeCompare(String(b.number ?? "")),
  );
  for (const row of ordered) {
    const list = (Array.isArray(row.items) ? row.items : []) as {
      saleItemId?: string;
      qty?: number;
      restock?: boolean;
      cost?: unknown;
    }[];
    const unknown: { key: string; candidate: Decimal; weight: Decimal }[] = [];
    let known = d(0);
    list.forEach((part, n) => {
      const line = byId.get(part?.saleItemId ?? "");
      if (!line || !(Number(part.qty) > 0)) return;
      const state = lines.get(line.id) ?? {
        returned: d(0),
        restocked: d(0),
        waste: d(0),
      };
      const before = state.returned,
        after = before.plus(part.qty!);
      const value = allocationCost(line);
      const estimate = returnedAt(value, line.qty, after).minus(
        returnedAt(value, line.qty, before),
      );
      const restock = part.restock === true;
      const key = row.id + "#" + n;
      const stored = typeof part.cost === "number" ? d(part.cost) : null;
      parts.set(key, {
        line,
        before,
        restock,
        cost: restock ? (stored ?? estimate) : d(0),
      });
      state.returned = after;
      if (!restock) state.waste = state.waste.plus(estimate);
      else if (stored) known = known.plus(stored);
      else
        unknown.push({
          key,
          candidate: estimate,
          weight: booked.get(line.id)!.times(part.qty!).div(line.qty),
        });
      lines.set(line.id, state);
    });
    const pending = d(row.costTotal).minus(known);
    if (
      unknown.length &&
      !unknown.reduce((s, u) => s.plus(u.candidate), d(0)).eq(pending)
    ) {
      const shares = splitCents(
        pending,
        unknown.map((u) => u.weight),
      );
      unknown.forEach((u, n) => (parts.get(u.key)!.cost = shares[n]));
    }
  }
  // El costo repuesto de cada línea, ya conciliado.
  for (const part of parts.values()) {
    const state = lines.get(part.line.id)!;
    if (part.restock) state.restocked = state.restocked.plus(part.cost);
  }
  return { booked, parts, lines };
}
/** Cantidad contada (puede ser 0), con como máximo 3 decimales. */
export const countedQty = (max = 1000000) =>
  z.number().min(0).max(max).refine(isStockQty, QTY_PRECISION);
/** Ajuste con signo, distinto de 0 y con como máximo 3 decimales. */
export const signedStockQty = (max = 100000) =>
  z
    .number()
    .refine((v) => v !== 0 && Math.abs(v) <= max, "debe ser distinta de 0")
    .refine((v) => Math.abs(v) >= 0.001 && isStockQty(v), QTY_PRECISION);
export const weightedCost = (
  stock: Decimal.Value,
  cost: Decimal.Value,
  received: Decimal.Value,
  receivedCost: Decimal.Value,
) => {
  const total = d(stock).plus(received);
  return total.isZero()
    ? 0
    : money(
        d(stock).times(cost).plus(d(received).times(receivedCost)).div(total),
      );
};
export const landedCosts = (
  items: { qty: number; cost: number }[],
  additional: number,
  by: "value" | "units" = "value",
) => {
  const weights = items.map((i) => d(i.qty).times(by === "value" ? i.cost : 1));
  const total = weights.reduce((a, b) => a.plus(b), d(0));
  if (total.lte(0))
    throw new Error("La recepción debe tener cantidades y valores positivos.");
  return items.map((i, index) =>
    money(
      d(i.cost).plus(d(additional).times(weights[index]).div(total).div(i.qty)),
    ),
  );
};
export const lineTotals = (
  qty: number,
  price: number,
  discountPercent = 0,
  taxRate = 18,
  taxIncluded = true,
  discountAmount = 0,
) => {
  const gross = d(qty).times(price);
  if (discountAmount < 0 || discountAmount > gross.toNumber())
    throw new Error("El descuento por monto supera el importe de la línea.");
  // El descuento por línea nunca pasa de 100 %: el total no sale negativo.
  const discount = Decimal.max(
    gross.times(Math.min(discountPercent, 100)).div(100),
    discountAmount,
  );
  const amount = gross.minus(discount);
  const tax = taxIncluded
    ? amount.minus(amount.div(d(1).plus(d(taxRate).div(100))))
    : amount.times(taxRate).div(100);
  // Se redondean el bruto, el importe y el ITBIS; descuento y neto (o total)
  // salen por diferencia para que el resumen cuadre al centavo:
  // subtotal − descuento = total (o neto) y neto + ITBIS = total (R9-dinero-11).
  const subtotal = d(money(gross)),
    charged = d(money(amount)),
    taxed = d(money(tax));
  return {
    subtotal: subtotal.toNumber(),
    discount: money(subtotal.minus(charged)),
    tax: taxed.toNumber(),
    net: money(taxIncluded ? charged.minus(taxed) : charged),
    total: money(taxIncluded ? charged : charged.plus(taxed)),
  };
};
export const paymentTotals = (
  total: number,
  payments: { method: string; amount: number }[],
) => {
  // La caja no agrega un pago que la API rechazaría al cobrar o al
  // sincronizar (R9-dinero-5-pos).
  if (payments.some((p) => !isMoneyAmount(p.amount)))
    throw new Error("El monto del pago debe tener como máximo 2 decimales.");
  const paid = payments.reduce((a, p) => a.plus(p.amount), d(0));
  const nonCash = payments
    .filter((p) => p.method !== "cash")
    .reduce((a, p) => a.plus(p.amount), d(0));
  if (nonCash.gt(total))
    throw new Error(
      "Los pagos distintos de efectivo no pueden generar cambio.",
    );
  return {
    paid: money(paid),
    pending: money(Decimal.max(0, d(total).minus(paid))),
    change: money(Decimal.max(0, paid.minus(total))),
  };
};
/** Tope por defecto de lo que una cajera deja por cobrar en el turno sin PIN. */
export const RECEIVABLE_SHIFT_LIMIT = 3000;
/**
 * Ajustes completos y válidos de una empresa nueva: «Guardar» en
 * Configuración funciona sin tocar nada. La API los siembra al crear la
 * empresa y la web rellena con ellos lo que falte en empresas anteriores.
 */
export const DEFAULT_SETTINGS = {
  legalId: "",
  address: "",
  phone: "",
  currency: "DOP",
  taxIncluded: true,
  sellerDiscountLimit: 10,
  cardFeePercent: 0,
  returnDays: 30,
  idleDays: 60,
  expiryDays: 60,
  lowMargin: 15,
  cashDifferenceLimit: 100,
  receiptWidth: "80",
  sessionTimeoutMinutes: 30,
  allowNegativeStock: false,
  allowOfflineSales: false,
  allowCreditSales: false,
  dailySummaryEnabled: false,
  creditApprovalThreshold: 1000,
  cashMovementApprovalLimit: 1000,
  receivableShiftLimit: RECEIVABLE_SHIFT_LIMIT,
  unusualDiscountCount: 10,
  unusualDiscountPercent: 25,
  lowSalesDropPercent: 50,
  ncfMode: "disabled",
  branchName: "",
  receiptFooter: "",
  phone2: "",
  autoPrintReceipt: false,
  requireCustomer: true,
  usdRate: null,
  eurRate: null,
  transferAccounts: [] as string[],
  cardTerminals: [] as string[],
};
/**
 * ¿La parte por cobrar de una venta necesita el PIN de un gerente? (D-01)
 * La caja y la API usan esta misma regla.
 *
 * - Crédito: sin cambios. Si supera `creditApprovalThreshold` (RD$ 1,000 por
 *   defecto) exige PIN a todos, también a la administración.
 * - Contraentrega: es la misma cuenta por cobrar (la mercancía sale sin
 *   cobrar). Quien no tiene `sale:manage` necesita el PIN si la contraentrega
 *   supera el umbral, o por cualquier monto si las ventas a crédito no están
 *   habilitadas (`allowCreditSales`). El umbral se aplica siempre, también al
 *   cliente con límite 0, que para el crédito sigue significando «sin límite».
 * - Umbral por cliente (M-2, auditoría 01): para quien no tiene `sale:manage`,
 *   la deuda abierta del cliente (`openDebt`) más el crédito y la
 *   contraentrega de esta venta no pueden superar el umbral sin PIN; partir
 *   la deuda en varias ventas pequeñas ya no evita el control. Sin
 *   `openDebt` (0) la regla se aplica a la suma de esta venta.
 * - Tope por turno (N-2, auditoría 01 v2): el umbral por cliente se rodea
 *   creando clientes nuevos. Para quien no tiene `sale:manage`, lo que ya dejó
 *   por cobrar en el turno y el día (`shiftReceivable`, crédito y contraentrega
 *   de todos sus clientes) más esta venta no puede superar
 *   `receivableShiftLimit` (RD$ 3,000 por defecto) sin PIN de gerente.
 */
export type ReceivableApprovalReason =
  "amount" | "client_debt" | "shift_limit" | "credit_disabled";
export const receivableApprovalReason = (
  payments: { method: string; amount: number }[],
  settings:
    | {
        creditApprovalThreshold?: unknown;
        allowCreditSales?: unknown;
        receivableShiftLimit?: unknown;
      }
    | null
    | undefined,
  canManageSales: boolean,
  openDebt: Decimal.Value = 0,
  shiftReceivable: Decimal.Value = 0,
): ReceivableApprovalReason | null => {
  const threshold = Number(settings?.creditApprovalThreshold ?? 1000);
  const sum = (method: string) =>
    payments
      .filter((p) => p.method === method)
      .reduce((a, p) => a.plus(p.amount), d(0));
  const credit = sum("credit");
  if (credit.gt(threshold)) return "amount";
  const cod = sum("cod");
  // Si el interruptor está apagado, explicar primero su efecto al cajero.
  if (!canManageSales && cod.gt(0) && settings?.allowCreditSales !== true)
    return "credit_disabled";
  if (
    !canManageSales &&
    credit.plus(cod).gt(0) &&
    d(openDebt).plus(credit).plus(cod).gt(threshold)
  )
    return d(openDebt).gt(0) ? "client_debt" : "amount";
  if (
    !canManageSales &&
    credit.plus(cod).gt(0) &&
    d(shiftReceivable)
      .plus(credit)
      .plus(cod)
      .gt(Number(settings?.receivableShiftLimit ?? RECEIVABLE_SHIFT_LIMIT))
  )
    return "shift_limit";
  if (canManageSales || !cod.gt(0)) return null;
  return cod.gt(threshold) ? "amount" : null;
};
export const receivableNeedsApproval = (
  payments: { method: string; amount: number }[],
  settings: Parameters<typeof receivableApprovalReason>[1],
  canManageSales: boolean,
  openDebt: Decimal.Value = 0,
  shiftReceivable: Decimal.Value = 0,
) =>
  receivableApprovalReason(
    payments,
    settings,
    canManageSales,
    openDebt,
    shiftReceivable,
  ) !== null;
export const receivableApprovalMessage = (
  reason: ReceivableApprovalReason,
  settings:
    | { creditApprovalThreshold?: unknown; receivableShiftLimit?: unknown }
    | null
    | undefined,
) => {
  const threshold = formatMoney(
    Number(settings?.creditApprovalThreshold ?? 1000),
  );
  switch (reason) {
    case "amount":
      return `El monto a crédito supera ${threshold}.`;
    case "client_debt":
      return `La deuda pendiente del cliente más esta venta supera ${threshold}.`;
    case "shift_limit":
      return `Lo dejado por cobrar en este turno supera ${formatMoney(Number(settings?.receivableShiftLimit ?? RECEIVABLE_SHIFT_LIMIT))}.`;
    case "credit_disabled":
      return "Las ventas a crédito están deshabilitadas en Ajustes; este cobro necesita PIN de gerente.";
  }
};
export const grossProfit = (net: number, cost: number) =>
  money(d(net).minus(cost));
// Margen de la dueña, la única fórmula del sistema: (precio − costo)/precio en
// %, con el precio tal como se cobra, SIN restar ITBIS (revisión 25-oct #8).
export const margin = (price: Decimal.Value, cost: Decimal.Value) =>
  d(price).lte(0) ? 0 : money(d(price).minus(cost).div(price).times(100));
export const markup = (price: number, cost: number) =>
  cost <= 0 ? 0 : money(d(price).minus(cost).div(cost).times(100));
// Utilidad neta sobre ventas con ITBIS (la misma base del margen), sin restarlo.
export const netProfit = (
  revenue: number,
  cost: number,
  expenses: number,
  fees = 0,
) => money(d(revenue).minus(cost).minus(expenses).minus(fees));
export const breakEven = (fixedExpenses: number, marginPercent: number) =>
  marginPercent <= 0
    ? null
    : money(d(fixedExpenses).div(d(marginPercent).div(100)));
export const turnover = (costOfSales: number, averageInventory: number) =>
  averageInventory <= 0 ? 0 : money(d(costOfSales).div(averageInventory));
export const inventoryDays = (stock: number, averageDaily: number) =>
  averageDaily <= 0 ? null : money(d(stock).div(averageDaily));
export const reorderPoint = (
  averageDaily: number,
  leadDays: number,
  safety: number,
) => quantity(d(averageDaily).times(leadDays).plus(safety));
export const averageTicket = (sales: number, invoices: number) =>
  invoices <= 0 ? 0 : money(d(sales).div(invoices));
export const abc = <T extends { revenue: number }>(items: T[]) => {
  const sorted = [...items].sort((a, b) => b.revenue - a.revenue);
  const total = sorted.reduce((a, i) => a.plus(i.revenue), d(0));
  let cumulative = d(0);
  return sorted.map((i) => {
    const start = total.isZero() ? 1 : cumulative.div(total).toNumber();
    cumulative = cumulative.plus(i.revenue);
    return { ...i, class: start < 0.8 ? "A" : start < 0.95 ? "B" : "C" };
  });
};
export const clearanceScore = (
  daysIdle: number,
  daysToExpiry: number | null,
  stock: number,
  cost: number,
) =>
  money(
    Math.min(daysIdle, 180) / 3 +
      (daysToExpiry === null ? 0 : Math.max(0, 60 - daysToExpiry) * 2) +
      Math.min((stock * cost) / 1000, 40),
  );
// Mayor descuento (%, hasta 50) que deja el margen de la dueña en `minMargin`:
// precio × (1 − x) ≥ costo / (1 − minMargin).
export const safeDiscount = (price: number, cost: number, minMargin = 15) =>
  price <= 0
    ? 0
    : Math.max(
        0,
        Math.min(
          50,
          d(1)
            .minus(
              d(cost).div(d(price).times(d(1).minus(d(minMargin).div(100)))),
            )
            .times(100)
            .floor()
            .toNumber(),
        ),
      );
// Precio base inalterado; solo se calcula el máximo descuento de una oferta.
// Regla de la dueña (CLAUDE.md 3): margen = (cobrado − costo)/cobrado, sin
// restar ITBIS, mínimo 15 %. Costo 0 o nulo = dato faltante: límite 0. Se comprueba el total redondeado de la línea,
// que es lo que se cobra.
export function clearanceDiscountLimit(
  price: number,
  cost: number,
  taxRate = 18,
  taxIncluded = true,
  qty = 1,
): number {
  if (![price, cost, taxRate, qty].every(Number.isFinite) || price <= 0 || cost <= 0 || taxRate < 0 || qty <= 0) return 0;
  const charged = taxIncluded ? price : price * (1 + taxRate / 100);
  let percent = Math.floor(Math.max(0, Math.min(50, (1 - cost / 0.85 / charged) * 100)) * 100 + 1e-8) / 100;
  while (percent > 0) {
    const total = lineTotals(qty, price, percent, taxRate, taxIncluded).total;
    if (total > 0 && d(total).times(0.85).gte(d(cost).times(qty))) break;
    percent = Math.round((percent - 0.01) * 100) / 100;
  }
  return percent;
}
export const saleSchema = z.object({
  offlineUuid: z.string().uuid(),
  capturedAt: z.string().datetime().optional(),
  customerId: z.string().uuid().nullable().optional(),
  cashSessionId: z.string().uuid(),
  items: z
    .array(
      z.object({
        variantId: z.string().uuid(),
        qty: stockQty(10000),
        discountPercent: z.number().min(0).max(100).default(0),
        // El descuento por monto no se guarda: se vuelve porcentaje y la línea
        // se cobra redondeada, igual en la caja y en la API. Rechazar sus
        // decimales dejaba en conflicto una venta sin conexión ya entregada
        // (R9-dinero-5-pos).
        discountAmount: z.number().nonnegative().max(100000000).optional(),
      }),
    )
    .min(1)
    .max(200),
  globalDiscount: z.number().min(0).max(100).default(0),
  discountReason: z.string().trim().min(3).max(300).optional(),
  expectedTotal: z.number().nonnegative().optional(),
  managerPin: z
    .string()
    .regex(/^\d{4,6}$/)
    .optional(),
  creditDueDate: z.string().datetime().optional(),
  ncfType: z.enum(["B01", "B02", "B14", "B15", "E31", "E32"]).optional(),
  // NCF-02: RNC 9 dígitos o cédula 11; diez dígitos no es ninguno de los dos.
  recipientLegalId: z
    .string()
    .regex(/^(\d{9}|\d{11})$/, "El RNC lleva 9 dígitos y la cédula 11.")
    .optional(),
  notes: z.string().max(1000).optional(),
  // «Venta al por mayor» (INC): sólo reduce el incentivo de la cajera a la
  // mitad. Opcional y sin valor por defecto: la huella de una venta offline
  // anterior (requestHash) no cambia.
  wholesale: z.boolean().optional(),
  // Envío del mensajero cobrado junto con la transferencia o la tarjeta
  // (dueña, 17-oct). Va aparte del total de productos: no es venta ni margen.
  // Opcional y sin valor por defecto: la huella offline no cambia.
  courierFee: z.number().positive().max(5000).optional(),
  courierName: z.string().trim().min(1).max(100).optional(),
  // «Crédito» o «Contraentrega» (dueña, 19-oct): sólo estadística; las dos van
  // con el método `cod` y las mismas reglas. Opcional: la huella offline no cambia.
  receivableKind: z.enum(["credit", "cod"]).optional(),
  // Tope preventivo del cobro en dólares (largeForeignPayment): la caja
  // confirma un pago en US$ muy por encima del total. No entra en la huella
  // offline (se quita como managerPin).
  confirmLargeForeign: z.boolean().optional(),
  payments: z
    .array(
      z
        .object({
          // cod: contraentrega. La venta sale de inventario y ese importe queda
          // pendiente hasta que el mensajero trae el dinero.
          method: z.enum([
            "cash",
            "card",
            "transfer",
            "credit_note",
            "credit",
            "cod",
          ]),
          creditNoteId: z.string().uuid().optional(),
          creditNoteCode: z
            .string()
            .trim()
            .toUpperCase()
            .regex(/^[0-9A-F]{32}$/)
            .optional(),
          amount: moneyAmount(),
          bank: z.string().max(100).optional(),
          reference: z.string().max(100).optional(),
          cardBrand: z.string().max(40).optional(),
          cardLast4: z
            .string()
            .regex(/^\d{4}$/)
            .optional(),
          cardType: z.enum(["credit", "debit"]).optional(),
          approvalCode: z.string().max(100).optional(),
          // Efectivo en dólares (dueña, 25-oct): `amount` es el equivalente en
          // pesos; la API lo recalcula con la tasa de Configuración. Opcionales:
          // la huella de una venta offline anterior no cambia.
          currency: z.enum(["DOP", "USD"]).optional(),
          amountUsd: moneyAmount(1000000).optional(),
          usdRate: z.number().positive().max(10000).optional(),
        })
        .refine(
          (p) =>
            p.currency === "USD"
              ? p.method === "cash" && p.amountUsd !== undefined
              : p.amountUsd === undefined && p.usdRate === undefined,
          "El pago en dólares es sólo en efectivo e indica los US$ recibidos.",
        ),
    )
    .min(1)
    .max(20),
});
export type SaleInput = z.infer<typeof saleSchema>;
/** Equivalente en pesos de un pago en dólares, al centavo. */
export const usdToDop = (amountUsd: Decimal.Value, rate: Decimal.Value) =>
  money(d(amountUsd).times(rate));
/**
 * Tope preventivo del cobro en dólares (caso FS-0000999, 19-nov: US$ 2,360
 * tecleados en vez de US$ 40). Si un pago en US$, en pesos, supera 3 veces el
 * total de la venta y el vuelto pasa de RD$ 5,000, la caja debe confirmarlo
 * (`confirmLargeForeign`) y, la cajera, con el PIN de un gerente. Los pagos en
 * US$ se suman. La API solo lo aplica con LARGE_FOREIGN_GUARD=on (apagado
 * hasta que la caja tenga el botón de confirmación).
 */
export const LARGE_FOREIGN_FACTOR = 3;
export const LARGE_FOREIGN_MIN_CHANGE = 5000;
export function largeForeignPayment(
  total: number,
  payments: {
    amount: number;
    currency?: string;
    amountUsd?: number;
    usdRate?: number;
  }[],
) {
  const paid = payments.reduce((a, p) => a.plus(p.amount), d(0));
  const change = money(Decimal.max(0, paid.minus(total)));
  if (!(change > LARGE_FOREIGN_MIN_CHANGE)) return null;
  // Se suman todos los pagos en US$: partir el monto no evita el tope.
  const usd = payments.filter((p) => p.currency === "USD");
  const amount = money(usd.reduce((a, p) => a.plus(p.amount), d(0)));
  if (!d(amount).gt(d(total).times(LARGE_FOREIGN_FACTOR))) return null;
  return {
    amountUsd: money(usd.reduce((a, p) => a.plus(p.amountUsd ?? 0), d(0))),
    usdRate: usd[0].usdRate ?? 0,
    amount,
    total,
    change,
  };
}
export const largeForeignMessage = (
  hit: NonNullable<ReturnType<typeof largeForeignPayment>>,
  needsPin: boolean,
) =>
  `Revisa el monto en dólares: US$ ${formatAmount(hit.amountUsd)} a RD$ ${hit.usdRate} son ` +
  `${formatMoney(hit.amount)}, más de ${LARGE_FOREIGN_FACTOR} veces el total de la venta ` +
  `(${formatMoney(hit.total)}); el vuelto sería ${formatMoney(hit.change)}. ` +
  (needsPin
    ? "Si el monto es correcto, confirma el cobro en dólares y pide el PIN de un gerente."
    : "Si el monto es correcto, confirma el cobro en dólares.");

// ── Cuadre de caja de la tienda (docs/tienda/CUADRE_REPORTES_FACTURA.md) ──

/** Denominaciones de RD$ del impreso «Detalles de monedas», en su orden. */
export const CASH_DENOMINATIONS = [
  1, 5, 10, 20, 25, 50, 100, 200, 500, 1000, 2000,
] as const;
/** Conteo por denominación: { "100": 3, "2000": 1 }. Sólo las del impreso. */
export const denominationCountsSchema = z
  .object(
    Object.fromEntries(
      CASH_DENOMINATIONS.map((value) => [
        String(value),
        z.number().int().min(0).max(1000000).optional(),
      ]),
    ) as Record<string, z.ZodOptional<z.ZodNumber>>,
  )
  .strict();
export type DenominationCounts = Partial<Record<string, number>>;
/**
 * Moneda × cantidad = total por denominación, y el subtotal contado. Los
 * centavos (menos de RD$ 1, de las ofertas) se suman aparte para que un
 * conteo exacto cuadre.
 */
export function countDenominations(
  counts: DenominationCounts = {},
  centavos: Decimal.Value = 0,
) {
  const lines = CASH_DENOMINATIONS.map((value) => {
    const qty = counts[String(value)] ?? 0;
    return { value, qty, total: money(d(value).times(qty)) };
  });
  return {
    lines,
    total: money(lines.reduce((sum, l) => sum.plus(l.total), d(centavos))),
  };
}
/**
 * Resumen del impreso: 12-Diferencias = (2-Efectivo introducido + 5-Vale de
 * caja) − 10-Total venta efectivo − 18-Fondo. En FitStore el punto 10 es todo
 * lo que entra en efectivo menos lo que sale, así la diferencia es real.
 */
export const cashDifference = (v: {
  counted: Decimal.Value;
  vouchers: Decimal.Value;
  cashSales: Decimal.Value;
  opening: Decimal.Value;
}) => money(d(v.counted).plus(v.vouchers).minus(v.cashSales).minus(v.opening));
/** Entregado (a la dueña) + dejado en caja = efectivo contado. */
export function deliveredSplit(
  counted: Decimal.Value,
  delivered?: Decimal.Value | null,
) {
  if (delivered === undefined || delivered === null)
    return { delivered: null, left: null };
  if (d(delivered).gt(counted))
    throw new Error("Lo entregado no puede superar el efectivo contado.");
  return {
    delivered: money(delivered),
    left: money(d(counted).minus(delivered)),
  };
}
const cashAmount = moneyAmount(100000000, true);
/**
 * Cierre de caja ciego: cada forma de pago debe declararse. El servidor nunca
 * completa un campo vacío con el valor esperado.
 */
export const cashCloseSchema = z
  .object({
    countedCash: cashAmount.optional(),
    countedCard: cashAmount,
    countedTransfer: cashAmount,
    denominations: denominationCountsSchema.optional(),
    // Centavos sueltos en pesos (0.10): se suman al conteo por denominaciones.
    centavos: moneyAmount(0.99, true).default(0),
    vouchers: cashAmount.default(0),
    countedUsd: cashAmount.default(0),
    countedEur: cashAmount.default(0),
    delivered: cashAmount.optional(),
    notes: z.string().max(1000).default(""),
    // Dueña (21-oct): todo descuadre (falta o sobra) exige una justificación.
    differenceReason: z.string().trim().max(500).default(""),
    // A-1: un vale de caja de quien no gestiona ventas necesita este PIN.
    managerPin: z
      .string()
      .regex(/^\d{4,6}$/)
      .optional(),
    // CPC-2: lote del verifón (la API lo exige si hubo ventas con tarjeta).
    batchNumber: z.string().trim().max(40).default(""),
  })
  .refine((v) => v.countedCash !== undefined || v.denominations !== undefined, {
    message: "indica el efectivo contado o el conteo por denominaciones",
    path: ["countedCash"],
  });
export type CashCloseInput = z.infer<typeof cashCloseSchema>;
/** Formas de pago del «Reporte de venta usuario», en el orden de la tienda. */
export const PAYMENT_GROUPS = [
  { method: "cash", label: "EFECTIVO" },
  { method: "transfer", label: "CHEQUES/TRANSFERENCIA" },
  { method: "receivable", label: "CRÉDITO / CONTRAENTREGA" },
  { method: "card", label: "TARJETA CRÉDITO/DÉBITO" },
  { method: "credit_note", label: "NOTA DE CRÉDITO" },
] as const;
/** Importe con separador de miles y 2 decimales: 9,825.00 y -5.25. */
export const formatAmount = (value: Decimal.Value) =>
  Number(value).toLocaleString("es-DO", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
export const LOGO_MAX_BYTES = 200 * 1024;
/** Logo de Ajustes: imagen PNG, JPEG, WebP o GIF en data URL de hasta 200 KB. */
export function isImageDataUrl(value: string, maxBytes = LOGO_MAX_BYTES) {
  const match =
    /^data:image\/(png|jpeg|webp|gif);base64,([A-Za-z0-9+/]+={0,2})$/.exec(
      value,
    );
  if (!match || match[2].length % 4) return false;
  const data = match[2];
  const bytes =
    (data.length / 4) * 3 -
    (data.endsWith("==") ? 2 : data.endsWith("=") ? 1 : 0);
  return bytes > 0 && bytes <= maxBytes;
}
export const permissions: Record<string, string[]> = {
  admin: ["*"],
  manager: [
    "catalog:read",
    "catalog:write",
    "inventory:write",
    "purchase:write",
    "sale:write",
    "sale:manage",
    "cash:write",
    "cash:drawer",
    "expense:write",
    "reports:read",
    "profit:read",
    "customers:write",
    "customers:erase",
    "promotions:write",
    "alerts:write",
    "gv:read",
    "gv:write",
    "gv:reports",
    // Verificar o rechazar transferencias de GV: gerencia, no el rol gv.
    "gv:verify",
  ],
  seller: ["catalog:read", "sale:write", "cash:write", "customers:write"],
  warehouse: ["catalog:read", "inventory:write", "purchase:write"],
  // SOP-01: solo catálogo y existencias, sin costos (safe), clientes, ventas ni reportes.
  support: ["catalog:read"],
  // GV Makeup Studio (dueña, 25-oct): sólo cursos, inscripciones y pagos de GV.
  gv: ["gv:read", "gv:write", "gv:reports"],
  // Gerente de seguimiento de GV (dueña, 6-nov): ve, reporta y verifica
  // transferencias; no cobra, no abre caja, no ve MacGen.
  gerente_gv: ["gv:read", "gv:reports", "gv:verify"],
};
export const can = (grants: string[], permission: string) =>
  grants.includes("*") || grants.includes(permission);
export const categories = [
  "Suplementos",
  "Ropa deportiva",
  "Fajas",
  "Accesorios de gym",
  "Maquillaje",
];
export const formatMoney = (value: number | string) =>
  "RD$ " +
  Number(value).toLocaleString("es-DO", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });

export const BUSINESS_TIME_ZONE = "America/Santo_Domingo";
// Un solo formateador: crearlo en cada llamada costaba ~0,1 ms y el motor de
// alertas lo llama varias veces por lote (2,3 s con 3 000 variantes).
const businessDateFormat = new Intl.DateTimeFormat("en-CA", {
  timeZone: BUSINESS_TIME_ZONE,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});
export const businessDate = (value: Date | string | number = new Date()) =>
  businessDateFormat.format(new Date(value));
// Los vencimientos son fechas civiles: vencen al terminar ese día en Santo Domingo.
export const expired = (
  value: Date | string | null | undefined,
  now: Date = new Date(),
) => !!value && businessDate(value) < businessDate(now);
export const expiryDays = (value: Date | string, now: Date = new Date()) =>
  Math.round(
    (Date.parse(businessDate(value) + "T12:00:00Z") -
      Date.parse(businessDate(now) + "T12:00:00Z")) /
      86400000,
  );
// Días de calendario en Santo Domingo desde `from` hasta `to`: una venta de
// anoche ya lleva 1 día aunque no hayan pasado 24 horas (orden de la dueña,
// 19-oct: contar los días que lleva un crédito / contraentrega sin cerrarse).
export const daysSince = (
  from: Date | string,
  to: Date | string = new Date(),
) => Math.max(0, expiryDays(to, new Date(from)));
// Envío del mensajero en el recibo del cliente (orden de la dueña, 19-oct):
// se muestra aparte y no es venta, ganancia ni ITBIS. Sin envío: null.
export const courierCharge = (sale: {
  courierFee?: unknown;
  courierName?: string | null;
  total?: unknown;
}) => {
  const fee = Number(sale?.courierFee ?? 0);
  if (!(fee > 0)) return null;
  const name = (sale?.courierName ?? "").trim() || "Addison";
  const paid = Math.round((Number(sale?.total ?? 0) + fee) * 100) / 100;
  return { fee, name, paid };
};
// Servicios (GV Makeup Studio, 20-oct): se venden sin existencia ni
// movimientos de inventario. Se marcan con la unidad «servicio».
export const isService = (product: unknown) =>
  (product as { unit?: unknown } | null)?.unit === "servicio";
// Primer día de «los últimos N días» que terminan hoy (Santo Domingo), hoy
// incluido: 7 días = hoy y los 6 anteriores, no el lunes de la semana.
export const lastDaysStart = (days: number, value: Date = new Date()) => {
  const day = new Date(businessDate(value) + "T12:00:00Z");
  day.setUTCDate(day.getUTCDate() - (days - 1));
  return day.toISOString().slice(0, 10);
};
export const weekStart = (value: Date = new Date()) => {
  const day = new Date(businessDate(value) + "T12:00:00Z");
  day.setUTCDate(day.getUTCDate() - ((day.getUTCDay() + 6) % 7));
  return day.toISOString().slice(0, 10);
};

// ---------------------------------------------------------------------------
// Textos legales del recibo no fiscal. Los usan el ticket térmico (web) y el
// PDF (API): una sola redacción para que las salidas no se
// contradigan entre sí (auditoría 03 v2, V2-01 y V2-02).

/**
 * 03-M3: plazo de devolución de Ajustes (returnDays) o un texto genérico.
 *
 * V2-01: no promete una «garantía de ley» para producto defectuoso o vencido.
 * La API rechaza toda devolución fuera de plazo (sales.ts, «La venta excede el
 * plazo de devolución») y no tiene todavía una excepción por defecto; mientras
 * no exista, el recibo no puede ofrecer algo que la caja no puede registrar.
 * La prueba tests/caja-web-ticket.test.ts exige que la frase vuelva sólo
 * cuando la API tenga esa excepción.
 */
export function returnPolicyText(config: any) {
  const days = Number(config?.returnDays);
  return Number.isInteger(days) && days > 0
    ? `Devoluciones: hasta ${days} días con este recibo y el empaque original, según la política de la tienda.`
    : "Devoluciones: según la política de la tienda; conserve este recibo.";
}

/**
 * 03-A1: aviso corto de privacidad del pie del recibo. Siempre dice dónde
 * ejercer los derechos (en caja); el teléfono es un extra si la tienda lo
 * configuró, nunca el único canal (V2-05).
 */
export function privacyNoticeText(config: any) {
  const phone = String(config?.phone ?? "").trim();
  return (
    "Privacidad: usamos sus datos sólo para esta venta, sus garantías y créditos. Puede pedir verlos, corregirlos o borrarlos en caja" +
    (phone ? " o al " + phone : "") +
    "."
  );
}

// ---------------------------------------------------------------- buscador
// Orden de la dueña (21-oct): el buscador va palabra por palabra, en cualquier
// orden y en cualquier parte del nombre. «vainilla» encuentra «Vanilla»,
// «2 libras», «2 L» y «2lbs» encuentran «2 lb», «iso» encuentra «ISO100».
export const foldSearch = (value: string) =>
  value
    .replace(/['’´`ʼ‘]/g, "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase();
const UNIT: Record<string, string> = {
  l: "lb",
  // «2 litros» debe encontrar «2L»: van a la misma forma que «l».
  lt: "lb",
  lts: "lb",
  litro: "lb",
  litros: "lb",
  lb: "lb",
  lbs: "lb",
  libra: "lb",
  libras: "lb",
  oz: "oz",
  onza: "oz",
  onzas: "oz",
  g: "g",
  gr: "g",
  grs: "g",
  gramo: "g",
  gramos: "g",
  kg: "kg",
  kilo: "kg",
  kilos: "kg",
  ml: "ml",
  mg: "mg",
};
// Español ↔ inglés de los sabores y palabras de las etiquetas.
const SYNONYMS: string[][] = [
  ["vainilla", "vanilla"],
  ["fresa", "strawberry"],
  ["canela", "cinnamon"],
  ["caramelo", "caramel"],
  ["galleta", "cookie"],
  ["sandia", "watermelon"],
  ["limon", "lemon"],
  ["frambuesa", "raspberry"],
  ["uva", "grape"],
  ["naranja", "orange"],
  ["pina", "pineapple"],
  ["coco", "coconut"],
  ["menta", "mint"],
  ["cafe", "coffee"],
  ["mani", "peanut"],
  ["mantequilla", "butter"],
  ["sinsabor", "unflavored"],
  ["proteina", "protein"],
  ["creatina", "creatine"],
  ["capsulas", "caps", "capsules"],
  ["tabletas", "tablets", "tabs"],
  ["chocolate", "choc"],
  ["mora", "berry"],
  ["durazno", "peach"],
];
const SYN = new Map<string, string[]>();
for (const group of SYNONYMS) for (const w of group) SYN.set(w, group);
const UNIT_RE = new RegExp(
  "(\\d+(?:[.,]\\d+)?)\\s*(" + Object.keys(UNIT).join("|") + ")\\b",
  "g",
);
const units = (text: string) =>
  text.replace(
    UNIT_RE,
    (_, n: string, u: string) => n.replace(",", ".") + UNIT[u],
  );
/** Cada palabra de la búsqueda con sus formas equivalentes. */
export const searchTerms = (query: string): string[][] =>
  units(foldSearch(query).replace(/\bsin sabor\b/g, "sinsabor"))
    .split(/[\s/,-]+/)
    .filter(Boolean)
    .map((w) => SYN.get(w) ?? [w]);
/** El texto del producto preparado para buscar (unidades juntas: «2lb»). */
export const searchHaystack = (text: string) =>
  units(foldSearch(text).replace(/\bsin sabor\b/g, "sinsabor"));
/** ¿El texto tiene todas las palabras (o una de sus formas equivalentes)? */
export const matchesSearch = (text: string, query: string) => {
  const hay = searchHaystack(text);
  // «2lb» no debe encontrar «12lb»: los números se buscan desde su inicio.
  return searchTerms(query).every((alts) => alts.some((a) => hasTerm(hay, a)));
};
// Tallas (dueña, 22-oct): «m» busca la talla M como palabra completa, no la
// letra dentro de «Mousse» o «Magnesium».
const SIZE = /^(xxs|xs|s|m|l|xl|xxl|\d?x[sl])$/;
const hasTerm = (hay: string, a: string) =>
  SIZE.test(a)
    ? new RegExp("(^|[^a-z0-9])" + a + "($|[^a-z0-9])").test(hay)
    : /^\d/.test(a)
      ? // «2lb» no debe encontrar «12lb»: los números se buscan desde su inicio.
        new RegExp("(^|[^\\d.])" + a.replace(/\./g, "\\.")).test(hay)
      : hay.includes(a);
/** Cuántas palabras de la búsqueda tiene el texto (para los parecidos). */
export const searchHits = (text: string, query: string) => {
  const hay = searchHaystack(text);
  return searchTerms(query).filter((alts) => alts.some((a) => hasTerm(hay, a)))
    .length;
};
/** Formas en que una palabra puede estar escrita en la base (para la API). */
export const searchVariantsForDb = (term: string): string[] => {
  const m = /^(\d+(?:\.\d+)?)(lb|oz|g|kg|ml|mg)$/.exec(term);
  if (!m) return [term];
  const [, n, u] = m;
  const forms = u === "lb" ? ["lb", "lbs", "libra", "libras"] : [u];
  return forms.flatMap((f) => [n + f, n + " " + f]);
};

// Encuesta de la caja (dueña, 26-oct): 30 preguntas cortas, una respuesta por
// persona que puede editar. «yesno»: sí/no; «scale»: 1 a 5; «choice»: una
// opción; «text»: abierta (máx. 500).
export type SurveyQuestion = {
  id: string;
  text: string;
  kind: "yesno" | "scale" | "choice" | "text";
  options?: readonly string[];
};
const yesno = (id: string, text: string): SurveyQuestion => ({
  id,
  text,
  kind: "yesno",
});
const scale = (id: string, text: string): SurveyQuestion => ({
  id,
  text,
  kind: "scale",
});
const choice = (
  id: string,
  text: string,
  options: string[],
): SurveyQuestion => ({ id, text, kind: "choice", options });
export const CASHIER_SURVEY: readonly SurveyQuestion[] = [
  scale("cobro_rapido", "¿Qué tan rápido es cobrar una venta? (1 lento, 5 muy rápido)"),
  yesno("cobro_pasos", "¿Cobrar te pide más pasos de los necesarios?"),
  scale("buscar_producto", "¿Qué tan fácil es encontrar un producto?"),
  choice("buscar_como", "¿Cómo buscas los productos casi siempre?", [
    "Lector de código",
    "Escribo el nombre",
    "Por categoría",
    "Cámara del celular",
  ]),
  yesno("lector_falla", "¿El lector de código falla a menudo?"),
  scale("cierre_facil", "¿Qué tan fácil es cerrar la caja?"),
  yesno("cierre_dudas", "¿Tienes dudas al contar el dinero del cierre?"),
  yesno("pin_molesta", "¿Te piden el PIN demasiadas veces?"),
  yesno("permiso_falta", "¿Te falta algún permiso para hacer tu trabajo?"),
  yesno("mensajes_confusos", "¿Algún mensaje del sistema te confunde?"),
  choice("equipo_uso", "¿En qué equipo vendes más?", [
    "Computadora",
    "Celular",
    "Tableta",
    "Igual en varios",
  ]),
  scale("celular_comodo", "En el celular, ¿qué tan cómodo es vender?"),
  yesno("impresion_falla", "¿La impresión del recibo falla o sale mal?"),
  choice("recibo_prefiere", "¿Cómo prefieren los clientes su recibo?", [
    "Impreso",
    "WhatsApp",
    "Correo",
    "No lo piden",
  ]),
  scale("cliente_registro", "¿Qué tan fácil es registrar un cliente nuevo?"),
  yesno("cliente_buscar", "¿Te cuesta encontrar a un cliente ya registrado?"),
  scale("credito_facil", "¿Qué tan fácil es vender a crédito?"),
  yesno("credito_dudas", "¿Tienes dudas sobre cuándo se puede dar crédito?"),
  scale("devolucion_facil", "¿Qué tan fácil es hacer una devolución?"),
  yesno("anulacion_clara", "¿Sabes cómo pedir que anulen una factura?"),
  yesno("descuento_claro", "¿Está claro cómo aplicar un descuento u oferta?"),
  yesno("transferencia_clara", "¿Está claro cómo registrar una transferencia?"),
  yesno("lento_sistema", "¿El sistema se pone lento mientras vendes?"),
  yesno("sin_internet", "¿Has tenido que vender sin internet?"),
  choice("ver_solo", "¿Qué te gustaría ver sin tener que preguntar?", [
    "Mis ventas del día",
    "Existencia de productos",
    "Mis incentivos",
    "Precios y ofertas",
  ]),
  yesno("preguntas_utiles", "¿Te sirven las preguntas rápidas de la caja?"),
  yesno("ayuda_uso", "¿Has usado el asistente con IA?"),
  scale("satisfaccion", "En general, ¿qué tan a gusto estás con el sistema?"),
  {
    id: "mejorar",
    text: "¿Qué cambiarías primero para vender más cómodo?",
    kind: "text",
  },
  {
    id: "comentario",
    text: "¿Algo más que quieras decirle a la dueña?",
    kind: "text",
  },
];
/** Valida las respuestas: solo preguntas conocidas y valores de su tipo. */
export function surveyAnswers(input: unknown) {
  const shape = Object.fromEntries(
    CASHIER_SURVEY.map((q) => [
      q.id,
      (q.kind === "yesno"
        ? z.boolean()
        : q.kind === "scale"
          ? z.number().int().min(1).max(5)
          : q.kind === "choice"
            ? z.enum(q.options as [string, ...string[]])
            : z.string().trim().max(500)
      ).optional(),
    ]),
  );
  return z.object(shape).strict().parse(input) as Record<
    string,
    boolean | number | string | undefined
  >;
}
