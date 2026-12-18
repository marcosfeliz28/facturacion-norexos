import {
  isLoyaltyExcluded,
  loyaltyLineDiscount,
  loyaltyProgress,
  LOYALTY_DISCOUNT_PERCENT,
  type LoyaltyExclusionRule,
  type LoyaltySale,
} from "@fitstore/shared";

// Interruptor del beneficio de fidelidad y de las cuentas de la tienda. Apagado
// por defecto: sin LOYALTY_ENABLED=true nada de esto cambia el comportamiento.
export const loyaltyEnabled = () =>
  ["true", "1", "on"].includes(
    String(process.env.LOYALTY_ENABLED ?? "")
      .trim()
      .toLowerCase(),
  );
// Las cuentas pueden funcionar antes de activar descuentos en caja.
export const storeAccountsEnabled = () =>
  (!accountsPhoneMode() && loyaltyEnabled()) ||
  ["true", "1", "on"].includes(
    (process.env.STORE_ACCOUNTS_ENABLED ?? "").trim().toLowerCase(),
  );
/** ACCOUNTS_LOGIN_MODE=phone: la cuenta se identifica con el teléfono de RD. Por defecto «email» (comportamiento anterior). */
export const accountsPhoneMode = () =>
  (process.env.ACCOUNTS_LOGIN_MODE ?? "").trim().toLowerCase() === "phone";
export const storeQuotesEnabled = () =>
  ["true", "1", "on"].includes(
    (process.env.STORE_QUOTES_ENABLED ?? "").trim().toLowerCase(),
  );
export const storeAccountPrivacyEnabled = () =>
  ["true", "1", "on"].includes(
    (process.env.STORE_ACCOUNT_PRIVACY_ENABLED ?? "").trim().toLowerCase(),
  );
// Una configuración anterior distinta no debe mover clientes ni cambiar
// el ámbito de retención de forma implícita al activar las cuentas.
export const loyaltyBranchId = () => {
  const branch = process.env.PUBLIC_CATALOG_BRANCH?.trim() || "main";
  const configured = process.env.LOYALTY_BRANCH_ID?.trim() || "main";
  if (branch !== configured)
    throw new Error(
      "La sucursal de cuentas y la del catálogo deben coincidir.",
    );
  return branch;
};
export const loyaltyTenantId = () =>
  process.env.LOYALTY_TENANT_ID?.trim() || "main";

/** Regla configurable (Ajustes › loyaltyRule): solo listas de texto acotadas. */
export function loyaltyRuleFrom(config: unknown): LoyaltyExclusionRule {
  const raw = (config as { loyaltyRule?: unknown } | null | undefined)
    ?.loyaltyRule;
  if (!raw || typeof raw !== "object") return {};
  const list = (value: unknown) =>
    Array.isArray(value)
      ? value
          .filter((x): x is string => typeof x === "string" && !!x.trim())
          .map((x) => x.trim().slice(0, 100))
          .slice(0, 500)
      : undefined;
  const r = raw as Record<string, unknown>;
  return {
    proteinWords: list(r.proteinWords),
    excludeIds: list(r.excludeIds),
    includeIds: list(r.includeIds),
  };
}

export type LoyaltyContext = {
  /** Cuenta verificada vinculada al cliente; null = cliente sin cuenta. */
  since: Date | null;
  eligible: boolean;
  counted: number;
  required: number;
  remaining: number;
};

/**
 * Avance del cliente. Lee las facturas desde la creación de su cuenta
 * verificada y deja la decisión a las funciones puras de @fitstore/shared.
 */
export async function loyaltyContextFor(
  db: any,
  customerId: string,
  branchId: string,
): Promise<LoyaltyContext> {
  const account = await db.storeAccount.findFirst({
    where: { customerId, emailVerifiedAt: { not: null } },
    select: { createdAt: true },
  });
  if (!account) return { since: null, ...loyaltyProgress([], null) };
  const rows = await db.sale.findMany({
    where: {
      customerId,
      branchId,
      status: "completed",
      createdAt: { gte: account.createdAt },
      // Filtro previo barato; la decisión final es de countsAsLoyaltyPurchase.
      total: { gt: 5000 },
      creditBalance: 0,
    },
    select: {
      status: true,
      total: true,
      createdAt: true,
      creditBalance: true,
      payments: {
        select: { method: true, amount: true, status: true, entryType: true },
      },
      _count: { select: { returns: true } },
    },
  });
  const sales: LoyaltySale[] = rows.map((r: any) => ({
    status: r.status,
    total: r.total,
    createdAt: r.createdAt,
    creditBalance: r.creditBalance,
    returnCount: r._count.returns,
    payments: r.payments,
  }));
  return {
    since: account.createdAt,
    ...loyaltyProgress(sales, account.createdAt),
  };
}

export type LoyaltyLineDecision = ReturnType<typeof loyaltyLineDiscount> & {
  excludedByRule: boolean;
};

/** Decisión de UNA línea de venta (mismo cálculo para cobrar y para auditar). */
export function loyaltyLineDecision(args: {
  variant: {
    id: string;
    sku: string;
    attributes: unknown;
    product: { id: string; name: string; category?: { name: string } | null };
  };
  qty: number;
  unitPrice: number;
  unitCost: number;
  taxRate: number;
  taxIncluded: boolean;
  currentPercent: number;
  missingCost: boolean;
  rule: LoyaltyExclusionRule;
}): LoyaltyLineDecision {
  const excludedByRule =
    isLoyaltyExcluded(
      {
        id: args.variant.product.id,
        sku: args.variant.sku,
        name: args.variant.product.name,
        categoryName: args.variant.product.category?.name ?? null,
        attributes: (args.variant.attributes ?? {}) as Record<string, unknown>,
      },
      args.rule,
    ) ||
    // También por la variante: la lista puede nombrar el id de la variante.
    !!args.rule.excludeIds?.includes(args.variant.id);
  const decision = loyaltyLineDiscount({
    qty: args.qty,
    unitPrice: args.unitPrice,
    unitCost: args.unitCost,
    taxRate: args.taxRate,
    taxIncluded: args.taxIncluded,
    currentPercent: args.currentPercent,
    excluded:
      excludedByRule && !args.rule.includeIds?.includes(args.variant.id),
    missingCost: args.missingCost,
    requestedPercent: LOYALTY_DISCOUNT_PERCENT,
  });
  return { ...decision, excludedByRule };
}
