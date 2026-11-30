import { Body, Controller, Get, Inject, Param, Post } from "@nestjs/common";
import {
  Actor,
  CurrentUser,
  Database,
  Permit,
  bad,
  parse,
  uuid,
} from "./common";
import { d, LOYALTY_DISCOUNT_PERCENT, money, z } from "@fitstore/shared";
import { loyaltyContextFor, loyaltyEnabled, loyaltyRuleFrom } from "./loyalty";
import { priceSaleLine } from "./sales";

// Lo que la caja necesita para el beneficio de fidelidad: el avance del cliente
// (etiqueta «Cliente con 10 %») y el cálculo del servidor por línea, con el
// total exacto que después valida la venta (applyLoyalty + expectedTotal). La
// caja nunca recibe costos: el servidor decide el tope de margen.
const previewSchema = z.object({
  customerId: uuid,
  items: z
    .array(
      z.object({
        variantId: z.guid(),
        qty: z.number().positive().max(10000),
        discountPercent: z.number().min(0).max(100).default(0),
        discountAmount: z.number().nonnegative().max(100000000).optional(),
      }),
    )
    .min(1)
    .max(200),
  globalDiscount: z.number().min(0).max(100).default(0),
});

@Controller("loyalty")
export class LoyaltyController {
  constructor(@Inject(Database) private readonly db: Database) {}

  @Get("customers/:id")
  @Permit("sale:write")
  async customer(@Param("id") id: string, @CurrentUser() actor: Actor) {
    const customerId = parse(uuid, id);
    if (!loyaltyEnabled())
      return { enabled: false, eligible: false, percent: 0 };
    const found = await this.db.customer.findFirst({
      where: { id: customerId, branchId: actor.branchId },
      select: { id: true },
    });
    if (!found) bad("Cliente no encontrado.");
    const ctx = await loyaltyContextFor(this.db, customerId, actor.branchId);
    return {
      enabled: true,
      hasAccount: !!ctx.since,
      eligible: ctx.eligible,
      counted: ctx.counted,
      required: ctx.required,
      remaining: ctx.remaining,
      percent: LOYALTY_DISCOUNT_PERCENT,
    };
  }

  /**
   * Cálculo de la venta con el 10 % para mostrarlo en caja. Mismo cálculo que
   * `SalesController.complete` (descuento manual y promociones incluidos);
   * `tests/fidelidad-postgres.test.ts` comprueba que el total coincide.
   */
  @Post("preview")
  @Permit("sale:write")
  async preview(@Body() body: unknown, @CurrentUser() actor: Actor) {
    const input = parse(previewSchema, body);
    if (!loyaltyEnabled()) return { eligible: false, lines: [], total: null };
    const ctx = await loyaltyContextFor(
      this.db,
      input.customerId,
      actor.branchId,
    );
    if (!ctx.eligible) return { eligible: false, lines: [], total: null };
    const settings = await this.db.settings.findUnique({
      where: { id: actor.branchId },
    });
    const config = settings?.data as any;
    const ids = [...new Set(input.items.map((i) => i.variantId))];
    const components = await this.db.kitComponent.findMany({
      where: { kitVariantId: { in: ids } },
    });
    const all = await this.db.variant.findMany({
      where: {
        id: {
          in: [...ids, ...components.map((c) => c.componentVariantId)],
        },
        branchId: actor.branchId,
      },
      include: { product: { include: { category: true } } },
    });
    const byId = new Map<string, any>(all.map((v) => [v.id, v]));
    const promos = await this.db.promotion.findMany({
      where: {
        branchId: actor.branchId,
        active: true,
        startsAt: { lte: new Date() },
        endsAt: { gte: new Date() },
      },
    });
    const rule = loyaltyRuleFrom(config);
    const taxIncluded = config?.taxIncluded !== false;
    let total = d(0);
    const lines = input.items.map((item) => {
      // Mismo cálculo que la venta (`priceSaleLine`), una sola fuente.
      const {
        variant: v,
        loyaltyLine,
        totals,
      } = priceSaleLine({
        item,
        globalDiscount: input.globalDiscount,
        variants: byId,
        components,
        promos,
        taxIncluded,
        loyalty: true,
        loyaltyRule: rule,
      });
      const decision = loyaltyLine!;
      total = total.plus(totals.total);
      return {
        variantId: v.id,
        loyaltyPercent: decision.percent,
        // Para la etiqueta de la caja: por qué esta línea no lleva el 10 %. El
        // margen y el costo no se insinúan: «sin descuento» es lo único que
        // sabe la caja (también cuando el 10 % salió topado por el margen).
        reason:
          decision.percent > 0
            ? null
            : decision.status === "excluded" ||
                decision.status === "manual_higher"
              ? decision.status
              : "not_applicable",
        discount: totals.discount,
        total: totals.total,
      };
    });
    return {
      eligible: true,
      percent: LOYALTY_DISCOUNT_PERCENT,
      lines,
      total: money(total),
    };
  }
}
