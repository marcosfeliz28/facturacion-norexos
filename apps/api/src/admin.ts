import { tenantUnique } from "./tenant-context";
import { enforcePlanQuota, licenseUsage } from "./billing-plans";
import { localLicense, perpetualLimits } from "./local-license";
import {
  alertaRespaldoExterno,
  leerEstadoRespaldoExterno,
} from "./respaldo-externo";
import {
  Body,
  Controller,
  Get,
  Header,
  Inject,
  Optional,
  Param,
  Patch,
  Post,
  Put,
  UploadedFile,
  UseInterceptors,
} from "@nestjs/common";
import { FileInterceptor } from "@nestjs/platform-express";
import {
  Actor,
  CurrentUser,
  Database,
  Permit,
  parse,
  uuid,
  amount,
  reason,
  audit,
  bad,
  canSwitchUserTo,
  conflict,
  json,
  imageType,
  lockActiveCustomer,
  canViewCustomerPii,
  customerForActor,
  isMaskedPii,
  withoutImages,
  assertWholeUnits,
  sameName,
  isSupportAccount,
} from "./common";
import { moneyDb } from "./database-errors";
import {
  can,
  d,
  z,
  stockQty,
  moneyAmount,
  isImageDataUrl,
  LOGO_MAX_BYTES,
  RECEIVABLE_SHIFT_LIMIT,
  clearanceDiscountLimit,
} from "@fitstore/shared";
import { normalizeUsername, passwordHash } from "./auth";
import {
  generateTemporaryPasswordForRole,
  passwordPolicyForRole,
  passwordSchemaForRole,
  temporaryPasswordExpiry,
} from "./password-policy";
import { RequestRateLimitService } from "./rate-limit";
import { applyUsdRate } from "./usd-rate";
import {
  ANTIROBO_LIMITS,
  antirroboLimit,
  expenseHighAlert,
  safeAfterCommit,
  type ExpenseAlertInput,
} from "./antirrobo";
import { promotionCostFloor, kitCostOf } from "./inventory";

const customerSchema = z.object({
  creditLimit: amount.optional(),
  name: z.string().trim().min(2).max(120),
  phone: z.string().max(30).optional(),
  email: z.string().email().or(z.literal("")).optional(),
  legalId: z.string().max(30).optional(),
  notes: z.string().max(1000).default(""),
});
const anonymizeCustomerSchema = z.object({
  reason,
  requestRef: z.string().trim().min(3).max(100),
});
const supplierSchema = z.object({
  name: z.string().trim().min(2).max(120),
  legalId: z.string().max(30).optional(),
  phone: z.string().max(30).optional(),
  email: z.string().email().or(z.literal("")).optional(),
  paymentTermsDays: z.number().int().min(0).max(365).default(30),
  leadTimeDays: z.number().int().min(0).max(365).default(7),
});
const configSchema = z.object({
  name: z.string().min(2).max(100),
  legalId: z.string().max(30),
  address: z.string().max(200),
  phone: z.string().max(30),
  currency: z.literal("DOP"),
  taxIncluded: z.boolean(),
  sellerDiscountLimit: z.number().min(0).max(100),
  cardFeePercent: z.number().min(0).max(100),
  returnDays: z.number().int().min(0).max(365),
  idleDays: z.number().int().min(1).max(365),
  expiryDays: z.number().int().min(1).max(365),
  lowMargin: z.number().min(0).max(100),
  cashDifferenceLimit: amount,
  // Hallazgo 22: devolución en efectivo (de quien no es «*») desde la que se
  // avisa a la dueña. Sin la clave se conserva el valor guardado (RD$ 2,000).
  returnCashAlertLimit: amount.optional(),
  // Hallazgo 24: faltantes acumulados de una persona en 7 días desde los que se
  // avisa a la dueña (RD$ 500 por defecto).
  shortfallWeekLimit: amount.optional(),
  // Hallazgo 27: gasto (de quien no es «*») desde el que se avisa a la dueña
  // (RD$ 5,000 por defecto). La aprobación previa es un cambio aparte.
  expenseAlertLimit: amount.optional(),
  receiptWidth: z.enum(["58", "80"]),
  sessionTimeoutMinutes: z.number().min(1).max(480),
  allowNegativeStock: z.boolean().default(false),
  // En varias cajas desconectadas no existe una autoridad común que pueda
  // reservar la última unidad. Por seguridad se exige una decisión explícita.
  allowOfflineSales: z.boolean().default(false),
  // Venta sin costo (8-nov): apagado hasta que la dueña cargue los costos.
  blockZeroCostSales: z.boolean().default(false),
  allowCreditSales: z.boolean().default(false),
  // Producto: consentimiento expreso por sucursal; nunca se activa por tener
  // las claves globales de correo e IA.
  dailySummaryEnabled: z.boolean().optional(),
  creditApprovalThreshold: amount.default(1000),
  // Salidas de efectivo del turno que una cajera registra sin PIN de gerente
  // (D-04). Sin la clave se conserva el valor guardado (RD$ 1,000 si no hay).
  cashMovementApprovalLimit: amount.optional(),
  // N-2: crédito y contraentrega que una cajera deja por cobrar en el turno,
  // de todos sus clientes, sin PIN de gerente (RD$ 3,000 si no hay valor).
  receivableShiftLimit: amount.optional(),
  unusualDiscountCount: z.number().int().min(1).max(1000).default(10),
  unusualDiscountPercent: z.number().min(0).max(100).default(25),
  lowSalesDropPercent: z.number().min(0).max(100).default(50),
  // «sequences»: cada venta toma su NCF tradicional (B01/B02) de los rangos
  // declarados; apagado por defecto hasta que la contable lo valide.
  ncfMode: z.enum(["disabled", "prepared", "sequences"]).default("disabled"),
  // Encabezado de lo impreso (tienda): sucursal, WhatsApp y logo.
  branchName: z.string().max(100).default(""),
  receiptFooter: z.string().trim().max(200).optional(),
  phone2: z.string().max(30).default(""),
  // Data URL de una imagen de hasta 200 KB. Si no se envía se conserva el
  // logo guardado; "" o null lo quita.
  logo: z
    .string()
    .max(300000)
    .refine(
      (v) => v === "" || isImageDataUrl(v),
      "debe ser una imagen PNG, JPEG, WebP o GIF de hasta 200 KB",
    )
    .nullable()
    .optional(),
  autoPrintReceipt: z.boolean().default(false),
  // Toda factura debe identificar a una persona o empresa; puede crearse
  // desde el selector de clientes del POS.
  // Sin la clave se conserva lo guardado (formularios que no la muestran).
  requireCustomer: z.boolean().optional(),
  // Tasa del día (RD$ por unidad) para el efectivo en dólares y euros.
  // Cuatro decimales: los mismos que guarda cada pago en dólares.
  usdRate: z
    .number()
    .positive()
    .max(10000)
    .transform((v) => Math.round(v * 10000) / 10000)
    .nullable()
    .optional(),
  eurRate: z.number().positive().max(10000).nullable().optional(),
  // Cuentas de banco donde caen las transferencias y terminales de tarjeta
  // (orden de la dueña, 20-oct): la caja elige de esta lista, no escribe.
  transferAccounts: z
    .array(z.string().trim().min(3).max(80))
    .max(20)
    .optional(),
  cardTerminals: z.array(z.string().trim().min(3).max(80)).max(20).optional(),
  // «Primeros pasos»: sin la clave se conserva el tipo elegido al registrarse.
  businessType: z
    .enum(["general", "retail", "beauty", "fitness", "services"])
    .optional(),
});
const customerRequired = (value: unknown) =>
  process.env.PRODUCT_TENANCY !== "required" || value !== false;
const cashMovementLimit = (data: Record<string, unknown> | undefined) =>
  typeof data?.cashMovementApprovalLimit === "number"
    ? data.cashMovementApprovalLimit
    : 1000;
const receivableShiftLimit = (data: Record<string, unknown> | undefined) =>
  typeof data?.receivableShiftLimit === "number"
    ? data.receivableShiftLimit
    : RECEIVABLE_SHIFT_LIMIT;
function checkLogo(logo: string) {
  const [head, data] = logo.split(",");
  if (imageType(Buffer.from(data, "base64")) !== head.slice(11, -7))
    bad("El logo debe ser una imagen PNG, JPEG, WebP o GIF.");
}
// La bitácora no guarda la imagen completa, sólo que cambió.
const auditSettings = (data: any) =>
  data?.logo
    ? { ...data, logo: `(imagen de ${Math.round(data.logo.length / 1365)} KB)` }
    : data;
const literalPattern = (value: string) =>
  value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
function redactKnownCustomerPii(value: unknown, customer: any): unknown {
  const known = [
    { value: customer.name, tokenBoundaries: true },
    { value: customer.phone, tokenBoundaries: false },
    { value: customer.email, tokenBoundaries: false },
    { value: customer.legalId, tokenBoundaries: false },
    { value: customer.notes, tokenBoundaries: false },
  ]
    .filter(
      (item): item is { value: string; tokenBoundaries: boolean } =>
        typeof item.value === "string" && Boolean(item.value.trim()),
    )
    .map((item) => ({ ...item, value: item.value.trim() }))
    .sort((a, b) => b.value.length - a.value.length);
  const sensitiveDigits = [customer.phone, customer.legalId]
    .filter((item): item is string => typeof item === "string")
    .map((item) => item.replace(/\D/g, ""))
    .filter((item) => item.length >= 6);
  const redact = (current: unknown): unknown => {
    if (Array.isArray(current)) return current.map(redact);
    if (!current || typeof current !== "object") {
      if (typeof current !== "string") return current;
      const compact = current.replace(/\D/g, "");
      if (sensitiveDigits.some((digits) => compact.includes(digits)))
        return "[dato anonimizado]";
      return known.reduce((text, item) => {
        const literal = literalPattern(item.value);
        const pattern = item.tokenBoundaries
          ? `(?<![\\p{L}\\p{N}])${literal}(?![\\p{L}\\p{N}])`
          : literal;
        return text.replace(new RegExp(pattern, "giu"), "[dato anonimizado]");
      }, current);
    }
    return Object.fromEntries(
      Object.entries(current).map(([key, nested]) => [key, redact(nested)]),
    );
  };
  return redact(json(value));
}
const cashierNumber = z.number().int().min(1).max(999999);

// S-03 (auditoría de seguridad 2026-10-10): todo PIN nuevo o cambiado tiene
// 6 dígitos. Los PIN de 4 o 5 dígitos ya guardados siguen sirviendo para
// aprobar, con un cupo de intentos propio (verifyPinAttempt) y quedan
// señalados en la bitácora (pin_short_used) para cambiarlos.
const newPinSchema = z
  .string()
  .regex(/^\d{6}$/, "El PIN debe tener 6 dígitos (sólo números).");

// D-M4: con la clave del formulario, las peticiones repetidas se serializan
// (candado consultivo por clave) y la segunda recibe la fila de la primera.
// La misma clave con otros datos es un error, no un registro nuevo.
async function idempotent<T>(
  tx: any,
  operationId: string | undefined,
  find: () => Promise<T | null>,
  same: (row: T) => boolean,
  label: string,
): Promise<T | null> {
  if (!operationId) return null;
  await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtext(${"op:" + operationId}))::text AS locked`;
  const row = await find();
  if (row && !same(row))
    bad(`La clave de la operación ya corresponde a otro ${label}.`);
  return row;
}

@Controller()
export class AdminController {
  constructor(
    @Inject(Database) private db: Database,
    @Optional()
    @Inject(RequestRateLimitService)
    private requestLimits?: RequestRateLimitService,
  ) {}
  // Una cuenta creada o renombrada después de arrancar entra como conocida:
  // su primer inicio de sesión no gasta el cupo de identidades desconocidas.
  private rememberLogin(user: {
    usernameKey?: string | null;
    email?: string | null;
  }) {
    for (const value of [user.usernameKey, user.email])
      if (value)
        this.requestLimits?.rememberAuthIdentity(normalizeUsername(value));
  }
  @Get("customers")
  @Permit("customers:write")
  async customers(@CurrentUser() actor: Actor) {
    const customers = await this.db.customer.findMany({
      where: { branchId: actor.branchId, active: true },
      orderBy: { name: "asc" },
    });
    // SEC-05: la caja recibe el cliente enmascarado y sin gasto histórico.
    if (!canViewCustomerPii(actor))
      return customers.map((c) => customerForActor(c, actor));
    const sales = await this.db.sale.groupBy({
      by: ["customerId"],
      where: { branchId: actor.branchId, status: "completed" },
      _sum: { total: true, creditBalance: true },
      _count: true,
      _max: { createdAt: true },
    });
    return customers.map((c) => ({
      ...c,
      // Lo que aún debe (crédito o contraentrega): el aviso de «Anonimizar» lo muestra.
      debt: Number(
        sales.find((s) => s.customerId === c.id)?._sum.creditBalance ?? 0,
      ),
      totalSpent: Number(
        sales.find((s) => s.customerId === c.id)?._sum.total ?? 0,
      ),
      purchases: sales.find((s) => s.customerId === c.id)?._count ?? 0,
      lastPurchase: sales.find((s) => s.customerId === c.id)?._max.createdAt,
    }));
  }
  @Post("customers")
  @Permit("customers:write")
  async customer(@Body() body: unknown, @CurrentUser() actor: Actor) {
    const data = parse(customerSchema, body);
    if (
      data.creditLimit !== undefined &&
      !can(actor.permissions, "sale:manage")
    )
      bad("Sólo un gerente puede definir el límite de crédito.");
    const row = await this.db.customer.create({
      data: {
        ...data,
        createdBy: actor.id,
        branchId: actor.branchId,
      },
    });
    await audit(this.db, actor, "create", "customer", row.id, undefined, row);
    return customerForActor(row, actor);
  }
  @Patch("customers/:id")
  @Permit("customers:write")
  async editCustomer(
    @Param("id") id: string,
    @Body() body: unknown,
    @CurrentUser() actor: Actor,
  ) {
    const customerId = parse(uuid, id);
    // SEC-05: el formulario de la caja devuelve el teléfono, la cédula/RNC o
    // el correo enmascarados tal como los recibió; eso no es un dato nuevo y
    // no debe sobrescribir el guardado.
    if (body && typeof body === "object" && !Array.isArray(body))
      body = Object.fromEntries(
        Object.entries(body).filter(
          ([key, value]) =>
            !["phone", "legalId", "email"].includes(key) || !isMaskedPii(value),
        ),
      );
    const data = parse(customerSchema.partial(), body);
    if (
      data.creditLimit !== undefined &&
      !can(actor.permissions, "sale:manage")
    )
      bad("Sólo un gerente puede cambiar el límite de crédito.");
    return this.db.$transaction(async (tx) => {
      // PATCH y anonimización comparten el mismo bloqueo. Si PATCH entra
      // primero, la anonimización limpia después; si entra segundo, ve el
      // marcador irreversible y jamás puede reidentificar al cliente.
      await tx.$queryRaw`SELECT id FROM "Customer" WHERE id = ${customerId}::uuid AND "branchId" = ${actor.branchId} FOR UPDATE`;
      const before = await tx.customer.findFirstOrThrow({
        where: { id: customerId, branchId: actor.branchId },
      });
      if (before.anonymizedAt)
        conflict("El cliente ya fue anonimizado y no puede modificarse.");
      const row = await tx.customer.update({
        where: { id: customerId },
        data,
      });
      const changedFields = Object.keys(data).filter(
        (field) =>
          JSON.stringify((before as any)[field]) !==
          JSON.stringify((row as any)[field]),
      );
      await audit(
        tx,
        actor,
        "update",
        "customer",
        customerId,
        { changedFields },
        { changedFields },
      );
      return customerForActor(row, actor);
    });
  }

  @Post("customers/:id/anonymize")
  @Permit("customers:erase")
  async anonymizeCustomer(
    @Param("id") id: string,
    @Body() body: unknown,
    @CurrentUser() actor: Actor,
  ) {
    const customerId = parse(uuid, id);
    const request = parse(anonymizeCustomerSchema, body);
    return this.db.$transaction(
      async (tx) => {
        await tx.$queryRaw`SELECT id FROM "Customer" WHERE id = ${customerId}::uuid AND "branchId" = ${actor.branchId} FOR UPDATE`;
        const customer = await tx.customer.findFirstOrThrow({
          where: { id: customerId, branchId: actor.branchId },
        });
        if (customer.anonymizedAt) conflict("El cliente ya fue anonimizado.");
        const [debt, creditNotes] = await Promise.all([
          tx.sale.aggregate({
            where: {
              customerId,
              branchId: actor.branchId,
              status: "completed",
              creditBalance: { gt: 0 },
            },
            _sum: { creditBalance: true },
          }),
          tx.creditNote.aggregate({
            where: { customerId, balance: { gt: 0 } },
            _sum: { balance: true },
          }),
        ]);
        if (
          Number(debt._sum.creditBalance ?? 0) > 0 ||
          Number(creditNotes._sum.balance ?? 0) > 0
        )
          conflict(
            "No se puede anonimizar: el cliente tiene crédito, contraentrega o una nota de crédito pendiente.",
          );

        const marker = { customerId, anonymized: true };
        await tx.auditLog.updateMany({
          where: {
            branchId: actor.branchId,
            entity: "customer",
            entityId: customerId,
          },
          data: { before: marker, after: marker },
        });
        await tx.quote.updateMany({
          where: { branchId: actor.branchId, customerId },
          data: { notes: "" },
        });
        const sales = await tx.sale.findMany({
          where: { branchId: actor.branchId, customerId },
          select: {
            id: true,
            offlineUuid: true,
            voidedReason: true,
            discountReason: true,
          },
        });
        const saleIds = sales.map((sale) => sale.id);
        if (saleIds.length) {
          // Los números, fechas, NCF e importes se conservan para la trazabilidad
          // contable. Sólo se eliminan campos libres o identificadores personales.
          await tx.sale.updateMany({
            where: { id: { in: saleIds } },
            data: { notes: "" },
          });
          // NCF-03: el receptor de un crédito fiscal ya emitido es dato fiscal
          // (DGII), no de contacto: se conserva en la venta.
          await tx.sale.updateMany({
            where: {
              id: { in: saleIds },
              OR: [
                { ncf: null },
                { ncfType: null },
                { ncfType: { notIn: ["B01", "E31"] } },
              ],
            },
            data: { recipientLegalId: null },
          });
          // Auditoría 03 (A2): todo lo demás que la pantalla promete borrar.
          // Textos libres: se quitan los datos conocidos del cliente y se
          // conserva el resto del motivo (anulación, descuento, devolución,
          // referencia de la transferencia).
          const redactText = (text: string | null | undefined) =>
            text ? (redactKnownCustomerPii(text, customer) as string) : text;
          for (const sale of sales) {
            const data: Record<string, unknown> = {};
            const voidedReason = redactText(sale.voidedReason);
            if (voidedReason !== sale.voidedReason)
              data.voidedReason = voidedReason;
            const discountReason = redactText(sale.discountReason);
            if (discountReason !== sale.discountReason)
              data.discountReason = discountReason;
            if (Object.keys(data).length)
              await tx.sale.update({ where: { id: sale.id }, data });
          }
          // Fotos de comprobantes: la captura bancaria muestra nombre y
          // cuenta. Las ventas ya no tienen deuda (se comprobó arriba).
          await tx.payment.updateMany({
            where: { saleId: { in: saleIds }, proofUrl: { not: null } },
            data: { proofUrl: null },
          });
          // Y las conservadas al corregir una transferencia (D3); el disparador
          // de la base manda el archivo a borrar.
          await tx.paymentProofEvidence.deleteMany({
            where: { saleId: { in: saleIds } },
          });
          const payments = await tx.payment.findMany({
            where: { saleId: { in: saleIds } },
            select: { id: true, reference: true },
          });
          for (const payment of payments) {
            const reference = redactText(payment.reference);
            if (reference !== payment.reference)
              await tx.payment.update({
                where: { id: payment.id },
                data: { reference },
              });
          }
          const returns = await tx.saleReturn.findMany({
            where: { saleId: { in: saleIds } },
            select: { id: true, reason: true },
          });
          for (const row of returns) {
            const reason = redactText(row.reason);
            if (reason !== row.reason)
              await tx.saleReturn.update({
                where: { id: row.id },
                data: { reason: reason ?? "" },
              });
          }
          // El kardex copia el motivo de la devolución (merma).
          const movements = await tx.inventoryMovement.findMany({
            where: { refId: { in: saleIds } },
            select: { id: true, reason: true },
          });
          for (const movement of movements) {
            const reason = redactText(movement.reason);
            if (reason !== movement.reason)
              await tx.inventoryMovement.update({
                where: { id: movement.id },
                data: { reason: reason ?? "" },
              });
          }
          const paymentIds = payments.map((p) => p.id);
          const returnIds = returns.map((r) => r.id);
          // Bitácora de la venta, sus pagos (verificar/rechazar guardaban la
          // fila con la foto), devoluciones y la venta offline.
          const relatedAudits = await tx.auditLog.findMany({
            where: {
              branchId: actor.branchId,
              entity: { not: "customer" },
              entityId: {
                in: [
                  ...saleIds,
                  ...paymentIds,
                  ...returnIds,
                  ...sales.map((sale) => sale.offlineUuid),
                ],
              },
            },
            select: { id: true, before: true, after: true },
          });
          for (const entry of relatedAudits) {
            const cleaned: Record<string, unknown> = {};
            if (entry.before != null)
              cleaned.before = withoutImages(
                redactKnownCustomerPii(entry.before, customer),
              );
            if (entry.after != null)
              cleaned.after = withoutImages(
                redactKnownCustomerPii(entry.after, customer),
              );
            if (Object.keys(cleaned).length)
              await tx.auditLog.update({
                where: { id: entry.id },
                data: cleaned,
              });
          }
          // Avisos de Telegram en cola, enviados o fallidos: el texto lleva
          // «Cliente: <nombre>» (escapado para HTML, por eso se reemplaza la
          // línea completa). Los mensajes que ya llegaron al grupo no se
          // pueden borrar desde aquí.
          const notices = await tx.notificationOutbox.findMany({
            where: { refId: { in: [...saleIds, ...returnIds, ...paymentIds] } },
            select: { id: true, payload: true },
          });
          for (const notice of notices) {
            const payload: any = notice.payload;
            if (typeof payload?.text !== "string") continue;
            const text = redactText(
              payload.text.replace(
                /^Cliente: .*$/gm,
                "Cliente: [dato anonimizado]",
              ),
            );
            if (text !== payload.text)
              await tx.notificationOutbox.update({
                where: { id: notice.id },
                data: { payload: { ...payload, text } },
              });
          }
          await tx.alert.updateMany({
            where: { branchId: actor.branchId, entityId: { in: saleIds } },
            data: {
              message: "Cuenta por cobrar cerrada de cliente anonimizado.",
              status: "resolved",
            },
          });
        }
        const row = await tx.customer.update({
          where: { id: customerId },
          data: {
            name: `Cliente anonimizado ${customerId.slice(0, 8)}`,
            phone: null,
            email: null,
            legalId: null,
            notes: "",
            creditLimit: 0,
            active: false,
            anonymizedAt: new Date(),
          },
        });
        await audit(tx, actor, "anonymize", "customer", customerId, undefined, {
          reasonRecorded: true,
          requestReferenceRecorded: Boolean(request.requestRef),
        });
        return row;
      },
      { timeout: 20_000 },
    );
  }
  @Get("suppliers") @Permit("purchase:write") suppliers(
    @CurrentUser() actor: Actor,
  ) {
    return this.db.supplier.findMany({
      where: { branchId: actor.branchId, active: true },
      orderBy: { name: "asc" },
    });
  }
  @Post("suppliers")
  @Permit("purchase:write")
  async supplier(@Body() body: unknown, @CurrentUser() actor: Actor) {
    const data = parse(supplierSchema, body);
    const same = sameName(
      await this.db.supplier.findMany({ where: { branchId: actor.branchId }, select: { name: true } }),
      data.name,
    );
    if (same) bad(`Ya existe el proveedor «${same.name}».`);
    return this.db.supplier.create({
      data: {
        ...data,
        createdBy: actor.id,
        branchId: actor.branchId,
      },
    });
  }
  @Post("supplier-payments")
  @Permit("purchase:write")
  async supplierPayment(@Body() body: unknown, @CurrentUser() actor: Actor) {
    const { operationId, ...data } = parse(
      z.object({
        // D-M4 (auditoría 06): clave que la web genera una vez por formulario.
        operationId: uuid.optional(),
        supplierId: uuid,
        // 2 decimales y un tope (D-08): 1e15 es un 400, no un error 500 de
        // Decimal(14,2) en la base.
        amount: moneyAmount(10000000),
        method: z.enum(["cash", "card", "transfer"]),
        reference: z.string().optional(),
      }),
      body,
    );
    await this.db.supplier.findFirstOrThrow({
      where: { id: data.supplierId, branchId: actor.branchId },
    });
    return moneyDb(this.db).$transaction(async (tx) => {
      // D-M4: un doble clic o un reintento con la misma clave devuelve el
      // mismo pago en vez de rebajar dos veces la cuenta por pagar.
      const existing = await idempotent(
        tx,
        operationId,
        () =>
          tx.supplierPayment.findUnique({
            where: tenantUnique("operationId", operationId),
          }),
        (row: any) =>
          row.branchId === actor.branchId &&
          row.createdBy === actor.id &&
          row.supplierId === data.supplierId &&
          Number(row.amount) === data.amount &&
          row.method === data.method &&
          (row.reference ?? undefined) === data.reference,
        "pago",
      );
      if (existing) return existing;
      const row = await tx.supplierPayment.create({
        data: {
          ...data,
          createdBy: actor.id,
          branchId: actor.branchId,
          ...(operationId ? { operationId } : {}),
        },
      });
      await audit(
        tx,
        actor,
        "payment",
        "supplier",
        data.supplierId,
        undefined,
        row,
      );
      return row;
    });
  }
  @Get("expense-categories") @Permit("expense:write") expenseCategories() {
    return this.db.expenseCategory.findMany({ orderBy: { name: "asc" } });
  }
  @Post("expense-categories") @Permit("expense:write") expenseCategory(
    @Body() body: unknown,
  ) {
    return this.db.expenseCategory.create({
      data: parse(
        z.object({
          name: z.string().trim().min(2).max(80),
          monthlyBudget: amount,
        }),
        body,
      ),
    });
  }
  @Patch("expense-categories/:id") @Permit("expense:write") budget(
    @Param("id") id: string,
    @Body() body: unknown,
  ) {
    return this.db.expenseCategory.update({
      where: { id: parse(uuid, id) },
      data: parse(z.object({ monthlyBudget: amount }), body),
    });
  }
  @Get("expenses") @Permit("expense:write") expenses(
    @CurrentUser() actor: Actor,
  ) {
    return this.db.expense.findMany({
      where: { branchId: actor.branchId, voided: false },
      include: { category: true },
      orderBy: { date: "desc" },
      take: 300,
    });
  }
  @Post("expenses")
  @Permit("expense:write")
  async expense(@Body() body: unknown, @CurrentUser() actor: Actor) {
    const { operationId, ...data } = parse(
      z.object({
        // D-M4 (auditoría 06): clave que la web genera una vez por formulario.
        operationId: uuid.optional(),
        categoryId: uuid,
        // Igual que el pago a proveedor (D-08).
        amount: moneyAmount(10000000),
        description: reason,
        date: z.string().datetime().optional(),
        method: z.enum(["cash", "card", "transfer"]),
        receiptUrl: z.string().max(1000).optional(),
        ncf: z.string().trim().max(30).optional(),
        itbis: moneyAmount(10000000, true).optional(),
        recurring: z.boolean().default(false),
      }),
      body,
    );
    // Con comprobante (URL o NCF), ambos datos fiscales se capturan juntos.
    // Cero es un ITBIS declarado válido; ausencia es diferente de cero.
    const ncf = data.ncf?.replace(/[\s-]/g, "").toUpperCase() || null;
    const hasDocument = Boolean(
      data.receiptUrl?.trim() || ncf || data.itbis !== undefined,
    );
    if (hasDocument && (!ncf || data.itbis === undefined))
      bad(
        "El gasto con comprobante requiere NCF e ITBIS (usa 0 si no se facturó ITBIS).",
      );
    if (ncf && !/^(B\d{10}|E\d{12})$/.test(ncf))
      bad("NCF del gasto inválido: usa B y 10 dígitos o E y 12 dígitos.");
    data.ncf = ncf ?? undefined;
    let expenseAlert = null as ExpenseAlertInput | null;
    const saved = await moneyDb(this.db).$transaction(async (tx) => {
      // D-M4: un reintento con la misma clave devuelve el mismo gasto.
      const existing = await idempotent(
        tx,
        operationId,
        () =>
          tx.expense.findUnique({
            where: tenantUnique("operationId", operationId),
          }),
        (row: any) =>
          row.branchId === actor.branchId &&
          row.createdBy === actor.id &&
          row.categoryId === data.categoryId &&
          Number(row.amount) === data.amount &&
          row.method === data.method &&
          row.description === data.description &&
          (row.ncf ?? null) === ncf &&
          (row.itbis === null ? null : Number(row.itbis)) ===
            (data.itbis ?? null) &&
          (row.receiptUrl ?? "") === (data.receiptUrl ?? ""),
        "gasto",
      );
      if (existing) return existing;
      const row = await tx.expense.create({
        data: {
          ...data,
          date: data.date ? new Date(data.date) : new Date(),
          createdBy: actor.id,
          branchId: actor.branchId,
          ...(operationId ? { operationId } : {}),
        },
      });
      await audit(tx, actor, "create", "expense", row.id, undefined, row);
      // Hallazgo 27: el aviso se crea DESPUÉS de confirmar el gasto (nunca lo
      // aborta). Sólo para quien no es la dueña («*») desde expenseAlertLimit.
      if (!can(actor.permissions, "*"))
        expenseAlert = {
          id: row.id,
          amount: row.amount,
          method: row.method,
          categoryId: row.categoryId,
          settings: (
            await tx.settings.findUnique({
              where: tenantUnique("id", actor.branchId),
            })
          )?.data,
        };
      return row;
    });
    if (expenseAlert) {
      const info = expenseAlert;
      await safeAfterCommit("gasto alto", () =>
        expenseHighAlert(this.db, actor, info),
      );
    }
    return saved;
  }
  @Post("expenses/:id/void")
  @Permit("expense:write")
  async voidExpense(
    @Param("id") id: string,
    @Body() body: unknown,
    @CurrentUser() actor: Actor,
  ) {
    const data = parse(z.object({ reason }), body);
    return this.db.$transaction(async (tx) => {
      const row = await tx.expense.findFirstOrThrow({
        where: { id: parse(uuid, id), branchId: actor.branchId, voided: false },
      });
      await tx.expense.update({ where: { id }, data: { voided: true } });
      await audit(tx, actor, "void", "expense", id, row, data);
      return { ok: true };
    });
  }
  @Get("quotes") @Permit("sale:write") quotes(@CurrentUser() actor: Actor) {
    return this.db.quote.findMany({
      where: { branchId: actor.branchId, userId: actor.id, status: "open" },
      orderBy: { createdAt: "desc" },
    });
  }
  @Post("quotes") @Permit("sale:write") async quote(
    @Body() body: unknown,
    @CurrentUser() actor: Actor,
  ) {
    // La venta en espera guarda los mismos descuentos que la venta: por monto
    // en cada línea y el global (R9-caja-4). El nombre sólo sirve para avisar
    // qué artículo falta si luego se desactiva (R9-caja-5).
    const data = parse(
      z.object({
        type: z.enum(["quote", "held"]).default("quote"),
        customerId: uuid.nullable().optional(),
        notes: z.string().max(1000).default(""),
        globalDiscount: z.number().min(0).max(100).default(0),
        // «Venta al por mayor» (INC): la venta en espera la conserva.
        wholesale: z.boolean().default(false),
        items: z
          .array(
            z.object({
              variantId: uuid,
              qty: stockQty(10000),
              discountPercent: z.number().min(0).max(100).default(0),
              discountAmount: amount.optional(),
              name: z.string().max(300).optional(),
            }),
          )
          .min(1),
      }),
      body,
    );
    await assertWholeUnits(this.db, actor.branchId, data.items);
    // Una cotización no puede reservar ni revelar precio de un artículo de
    // otra empresa. Validar TODOS los IDs antes de guardar el JSON de líneas.
    const requestedVariantIds = [
      ...new Set(data.items.map((i) => i.variantId)),
    ];
    return this.db.$transaction(async (tx) => {
      if (data.customerId) await lockActiveCustomer(tx, actor, data.customerId);
      const ownVariants = await tx.variant.findMany({
        where: {
          id: { in: requestedVariantIds },
          branchId: actor.branchId,
          active: true,
          product: { active: true },
        },
        select: { id: true, price: true },
      });
      if (ownVariants.length !== requestedVariantIds.length)
        bad("Artículo no disponible.");
      const prices = new Map(ownVariants.map((v) => [v.id, String(v.price)]));
      // Con decimales exactos: 3 × 0.70 son 2.10, no 2.0999…
      for (const i of data.items)
        if (
          d(i.discountAmount ?? 0).gt(
            d(prices.get(i.variantId) ?? 0).times(i.qty),
          )
        )
          bad("El descuento por monto supera el importe de la línea.");
      return tx.quote.create({
        data: {
          ...data,
          items: json(data.items),
          userId: actor.id,
          branchId: actor.branchId,
        },
      });
    });
  }
  @Post("quotes/:id/convert")
  @Permit("sale:write")
  async convert(@Param("id") id: string, @CurrentUser() actor: Actor) {
    const where = {
      id: parse(uuid, id),
      userId: actor.id,
      branchId: actor.branchId,
      status: "open",
    };
    const row = await this.db.quote.findFirstOrThrow({ where });
    // Sólo se recupera una vez: dos clics a la vez no cargan la misma venta
    // en dos carritos (R9-caja-5).
    const { count } = await this.db.quote.updateMany({
      where,
      data: { status: "converted" },
    });
    if (!count) conflict("Esta venta ya se recuperó.");
    return row;
  }
  @Get("settings") @Permit("catalog:read") async settings(
    @CurrentUser() actor: Actor,
  ) {
    const data = (
      await this.db.settings.findUniqueOrThrow({
        where: tenantUnique("id", actor.branchId),
      })
    ).data as Record<string, unknown>;
    // Instalaciones anteriores no tienen esta clave. El cliente y cualquier
    // integración reciben siempre el valor efectivo seguro, no undefined.
    const effective = {
      // Empresas nuevas sin estas claves mostraban «undefined%» en
      // Configuración: mismos valores que usan la caja y los reportes.
      sellerDiscountLimit: 10,
      idleDays: 60,
      expiryDays: 60,
      lowMargin: 15,
      returnDays: 30,
      ...data,
      allowOfflineSales: data.allowOfflineSales === true,
      dailySummaryEnabled: data.dailySummaryEnabled === true,
      blockZeroCostSales: data.blockZeroCostSales === true,
      cashMovementApprovalLimit: cashMovementLimit(data),
      receivableShiftLimit: receivableShiftLimit(data),
      returnCashAlertLimit: antirroboLimit(data, "returnCashAlertLimit"),
      shortfallWeekLimit: antirroboLimit(data, "shortfallWeekLimit"),
      expenseAlertLimit: antirroboLimit(data, "expenseAlertLimit"),
      requireCustomer: customerRequired(data.requireCustomer),
    };
    // Los umbrales antirrobo (auditoría, 23-nov) solo los conoce la dueña: ni
    // la cajera ni gerencia los reciben, tampoco los guardados en el JSON.
    if (!can(actor.permissions, "*"))
      for (const key of Object.keys(ANTIROBO_LIMITS))
        delete (effective as Record<string, unknown>)[key];
    return effective;
  }
  @Put("settings")
  @Permit("*")
  async setSettings(@Body() body: unknown, @CurrentUser() actor: Actor) {
    // Una PWA anterior puede seguir abierta durante una actualización y no
    // enviar la clave nueva. Guardar cualquier otro ajuste no debe cambiar una
    // decisión que el propietario ya tomó expresamente.
    const hasOfflineSales =
      typeof body === "object" &&
      body !== null &&
      Object.prototype.hasOwnProperty.call(body, "allowOfflineSales");
    const hasDailySummary =
      typeof body === "object" &&
      body !== null &&
      Object.prototype.hasOwnProperty.call(body, "dailySummaryEnabled");
    const hasBlockZeroCost =
      typeof body === "object" &&
      body !== null &&
      Object.prototype.hasOwnProperty.call(body, "blockZeroCostSales");
    const { logo, ...config } = parse(configSchema, body);
    if (logo) checkLogo(logo);
    return this.db.$transaction(async (tx) => {
      const before = await tx.settings.findUnique({
        where: tenantUnique("id", actor.branchId),
      });
      // El formulario puede omitir el logo (pesa mucho para reenviarlo).
      const kept =
        logo === undefined ? (before?.data as any)?.logo : logo || undefined;
      const previous = before?.data as Record<string, unknown> | undefined;
      const data: any = {
        // Datos operativos de la actualización automática no forman parte del
        // formulario; guardar otro ajuste no los borra.
        ...(previous?.usdRateDate ? { usdRateDate: previous.usdRateDate } : {}),
        ...(previous?.usdRateSource
          ? { usdRateSource: previous.usdRateSource }
          : {}),
        ...(previous?.usdRateHeld
          ? { usdRateHeld: previous.usdRateHeld }
          : {}),
        ...(Object.prototype.hasOwnProperty.call(
          previous ?? {},
          "usdRateLowMargin",
        )
          ? { usdRateLowMargin: previous?.usdRateLowMargin }
          : {}),
        ...config,
        ...(previous?.onboarding ? { onboarding: previous.onboarding } : {}),
        ...(config.businessType || previous?.businessType
          ? { businessType: config.businessType ?? previous?.businessType }
          : {}),
        allowOfflineSales: hasOfflineSales
          ? config.allowOfflineSales
          : previous?.allowOfflineSales === true,
        // Una PWA anterior no conoce este consentimiento: guardar otro ajuste
        // no lo activa ni lo desactiva.
        dailySummaryEnabled: hasDailySummary
          ? config.dailySummaryEnabled === true
          : previous?.dailySummaryEnabled === true,
        blockZeroCostSales: hasBlockZeroCost
          ? config.blockZeroCostSales
          : previous?.blockZeroCostSales === true,
        // Una PWA anterior no envía el límite: no se afloja ni se endurece.
        cashMovementApprovalLimit:
          config.cashMovementApprovalLimit ?? cashMovementLimit(previous),
        receivableShiftLimit:
          config.receivableShiftLimit ?? receivableShiftLimit(previous),
        returnCashAlertLimit:
          config.returnCashAlertLimit ??
          antirroboLimit(previous, "returnCashAlertLimit"),
        shortfallWeekLimit:
          config.shortfallWeekLimit ??
          antirroboLimit(previous, "shortfallWeekLimit"),
        expenseAlertLimit:
          config.expenseAlertLimit ??
          antirroboLimit(previous, "expenseAlertLimit"),
        transferAccounts:
          config.transferAccounts ??
          (previous?.transferAccounts as string[]) ??
          [],
        cardTerminals:
          config.cardTerminals ?? (previous?.cardTerminals as string[]) ?? [],
        receiptFooter:
          config.receiptFooter ?? (previous?.receiptFooter as string) ?? "",
        // En la tienda la regla es invariable: toda venta lleva cliente. En el
        // producto cada negocio decide (sin cliente = «Consumidor final»).
        requireCustomer: customerRequired(
          config.requireCustomer ?? previous?.requireCustomer,
        ),
        ...(kept ? { logo: kept } : {}),
      };
      const row = await tx.settings.upsert({
        where: tenantUnique("id", actor.branchId),
        create: { id: actor.branchId, data },
        update: { data },
      });
      await audit(
        tx,
        actor,
        "settings",
        "settings",
        actor.branchId,
        auditSettings(before?.data),
        auditSettings(data),
      );
      return row.data;
    });
  }
  // CPC-10: un salto de más de 25 % queda retenido; solo «*» lo aplica.
  @Post("settings/usd-rate/confirm")
  @Permit("*")
  async confirmUsdRate(@Body() body: unknown, @CurrentUser() actor: Actor) {
    const { rate } = parse(z.object({ rate: z.number().positive() }), body);
    const settings = await this.db.settings.findUnique({
      where: tenantUnique("id", actor.branchId),
    });
    const held = (settings?.data as any)?.usdRateHeld;
    if (!held || Number(held.rate) !== rate)
      bad("No hay una tasa del dólar retenida con ese valor.");
    const result = await applyUsdRate(this.db, actor.branchId, rate, String(held.source), String(held.day), {
      userId: actor.id,
      confirmed: true,
    });
    await this.db.alert.updateMany({
      where: { branchId: actor.branchId, key: { startsWith: `usd-rate-hold:${actor.branchId}:` }, status: { not: "resolved" } },
      data: { status: "resolved" },
    });
    return result;
  }
  // Subida del logo como archivo: un JSON con una imagen de 200 KB superaría
  // el límite de 100 KB del cuerpo de la API.
  @Post("settings/logo")
  @Permit("*")
  @UseInterceptors(
    FileInterceptor("file", { limits: { fileSize: 1024 * 1024, files: 1 } }),
  )
  async setLogo(@UploadedFile() file: any, @CurrentUser() actor: Actor) {
    if (!file?.buffer?.length) bad("Adjunta la imagen del logo.");
    if (file.size > LOGO_MAX_BYTES)
      bad("El logo debe pesar como máximo 200 KB.");
    const type = imageType(file.buffer);
    if (!type) bad("El logo debe ser una imagen PNG, JPEG, WebP o GIF.");
    const logo = `data:image/${type};base64,${file.buffer.toString("base64")}`;
    return this.db.$transaction(async (tx) => {
      const row = await tx.settings.findUniqueOrThrow({
        where: tenantUnique("id", actor.branchId),
      });
      await tx.settings.update({
        where: tenantUnique("id", actor.branchId),
        data: { data: { ...(row.data as any), logo } },
      });
      await audit(
        tx,
        actor,
        "settings_logo",
        "settings",
        actor.branchId,
        {
          logo: !!(row.data as any)?.logo,
        },
        { logo: auditSettings({ logo }).logo },
      );
      return { logo };
    });
  }
  // Número y nombre de la caja que se imprimen en el cuadre (p. ej. 4012
  // «GPRO STORE RD»). El nombre del equipo sigue siendo el del dispositivo.
  @Patch("terminals/:id/register")
  @Permit("*")
  async registerInfo(
    @Param("id") id: string,
    @Body() body: unknown,
    @CurrentUser() actor: Actor,
  ) {
    const data = parse(
      z.object({
        registerNumber: z
          .number()
          .int()
          .min(1)
          .max(999999)
          .nullable()
          .optional(),
        registerName: z.string().trim().max(80).nullable().optional(),
      }),
      body,
    );
    return this.db.$transaction(async (tx) => {
      const terminal = await tx.terminal.findFirstOrThrow({
        where: { id: parse(uuid, id), branchId: actor.branchId },
      });
      if (data.registerNumber) {
        const used = await tx.terminal.findFirst({
          where: {
            branchId: actor.branchId,
            registerNumber: data.registerNumber,
            revokedAt: null,
            id: { not: terminal.id },
          },
        });
        if (used)
          bad(
            `El número de caja ${data.registerNumber} ya lo usa «${used.registerName || used.name}».`,
          );
      }
      const row = await tx.terminal.update({
        where: { id: terminal.id },
        data: {
          ...(data.registerNumber !== undefined
            ? { registerNumber: data.registerNumber }
            : {}),
          ...(data.registerName !== undefined
            ? { registerName: data.registerName || null }
            : {}),
        },
      });
      await audit(
        tx,
        actor,
        "register_info",
        "terminal",
        terminal.id,
        {
          registerNumber: terminal.registerNumber,
          registerName: terminal.registerName,
        },
        data,
      );
      return {
        id: row.id,
        name: row.name,
        registerNumber: row.registerNumber,
        registerName: row.registerName,
      };
    });
  }
  @Get("staff") @Permit("sale:write") async staff(@CurrentUser() actor: Actor) {
    const users = await this.db.user.findMany({
      where: { branchId: actor.branchId, active: true },
      select: {
        id: true,
        name: true,
        cashierNumber: true,
        role: { select: { name: true, permissions: true } },
      },
    });
    // SEC-03: la lista del cambio con PIN no expone a quien tiene más
    // permisos (gerencia, administración) a una vendedora o cajera.
    return (
      users
        // Las usuarias de GV no usan la caja de Macgen.
        .filter((u) => u.role.name !== "gv")
        .filter((u) => canSwitchUserTo(actor.permissions, u.role.permissions))
        .map(({ role, ...u }) => ({ ...u, role: { name: role.name } }))
    );
  }
  @Get("users") @Permit("*") users(@CurrentUser() actor: Actor) {
    return this.db.user.findMany({
      where: { branchId: actor.branchId },
      select: {
        id: true,
        name: true,
        username: true,
        email: true,
        active: true,
        roleId: true,
        role: true,
        cashierNumber: true,
      },
    });
  }
  // Dos cajeros activos de la sucursal no comparten número.
  private async freeCashierNumber(
    actor: Actor,
    value: number | null | undefined,
    self?: string,
  ) {
    if (!value) return;
    const used = await this.db.user.findFirst({
      where: {
        branchId: actor.branchId,
        active: true,
        cashierNumber: value,
        ...(self ? { id: { not: self } } : {}),
      },
    });
    if (used) bad(`El número de cajero ${value} ya lo tiene ${used.name}.`);
  }
  // Límites de la licencia de pago único y uso actual, para la pantalla «Licencia».
  @Get("local-license/usage")
  @Permit("*")
  @Header("Cache-Control", "no-store")
  async licenseUsageReport() {
    const usage = await licenseUsage(this.db as any);
    const dir = process.env.PRODUCT_LOCAL_LICENSE_DIR;
    return {
      limits: perpetualLimits(localLicense()) ?? null,
      usage: { users: usage.users, boxes: usage.boxes, branches: usage.branches },
      // Solo en instalaciones locales: el respaldo externo no aplica a la nube.
      backupAlert: dir
        ? alertaRespaldoExterno(leerEstadoRespaldoExterno(dir)?.lastOkAt, new Date())
        : false,
      fingerprintMismatch: localLicense()?.state().fingerprintMismatch === true,
    };
  }
  @Post("users")
  @Permit("*")
  @Header("Cache-Control", "no-store")
  async user(@Body() body: unknown, @CurrentUser() actor: Actor) {
    const data = parse(
      z.object({
        name: z.string().trim().min(2).max(120),
        username: z.string().trim().min(2).max(80).optional(),
        email: z.string().email().optional(),
        // Sin contraseña el sistema genera una temporal y la muestra una vez.
        password: z.string().min(1).max(128).optional(),
        pin: newPinSchema,
        roleId: uuid,
        cashierNumber: cashierNumber.optional(),
      }),
      body,
    );
    const role = await this.db.role.findUniqueOrThrow({
      where: { id: data.roleId },
    });
    const password = data.password
      ? parse(passwordSchemaForRole(role.name), data.password)
      : generateTemporaryPasswordForRole(role.name);
    await this.freeCashierNumber(actor, data.cashierNumber);
    const requestedUsername =
      data.username?.trim() || data.email?.split("@")[0] || data.name;
    const usernameKey = normalizeUsername(requestedUsername);
    const generatedEmail =
      usernameKey.replace(/[^a-z0-9]+/g, ".").replace(/^\.|\.$/g, "") +
      "@nexora.local";
    const hashedPassword = await passwordHash(password);
    const hashedPin = await passwordHash(data.pin);
    const row = await this.db.$transaction(async (tx) => {
      await enforcePlanQuota(tx as any, "users");
      await enforcePlanQuota(tx as any, "branches", actor.branchId);
      return tx.user.create({
        data: {
          name: data.name,
          username: requestedUsername,
          usernameKey,
          email: (data.email || generatedEmail).toLowerCase(),
          passwordHash: hashedPassword,
          mustChangePassword: true,
          passwordExpiresAt: temporaryPasswordExpiry(),
          pinHash: hashedPin,
          roleId: data.roleId,
          branchId: actor.branchId,
          cashierNumber: data.cashierNumber,
        },
      });
    });
    this.rememberLogin(row);
    await audit(this.db, actor, "create", "user", row.id, undefined, {
      name: row.name,
      roleId: row.roleId,
      cashierNumber: row.cashierNumber,
    });
    return {
      id: row.id,
      name: row.name,
      username: row.username,
      email: row.email,
      cashierNumber: row.cashierNumber,
      ...(data.password ? {} : { temporaryPassword: password }),
    };
  }
  @Patch("users/:id")
  @Permit("*")
  async editUser(
    @Param("id") id: string,
    @Body() body: unknown,
    @CurrentUser() actor: Actor,
  ) {
    const data = parse(
      z.object({
        name: z.string().trim().min(2).max(120).optional(),
        username: z.string().trim().min(2).max(80).optional(),
        roleId: uuid.optional(),
        active: z.boolean().optional(),
        password: z.string().min(1).max(128).optional(),
        pin: newPinSchema.optional(),
        cashierNumber: cashierNumber.nullable().optional(),
      }),
      body,
    );
    // El id llega normalizado (minúsculas): un UUID en mayúsculas no esquiva
    // las protecciones sobre la propia cuenta.
    const userId = parse(uuid, id);
    if (userId === actor.id && (data.active === false || data.roleId))
      bad("Otro administrador debe cambiar tu acceso.");
    // Sin la contraseña actual, una sesión robada podría quedarse con la
    // cuenta: la propia se cambia sólo con «Cambiar mi contraseña».
    if (userId === actor.id && data.password)
      bad(
        "Para tu propia contraseña usa «Cambiar mi contraseña» en el menú de tu cuenta.",
      );
    const { password: passwordInput, pin, username, ...rest } = data;
    const target = await this.db.user.findFirstOrThrow({
      where: { id: userId, branchId: actor.branchId },
      include: { role: true },
    });
    if (isSupportAccount(target))
      bad("La cuenta de soporte se maneja solo en «Soporte de Norexos».");
    const role = data.roleId
      ? await this.db.role.findUniqueOrThrow({ where: { id: data.roleId } })
      : target.role;
    // Al pasar de cajero a un rol con política más fuerte, la clave de seis
    // dígitos deja de ser válida. Forzamos el cambio en el siguiente acceso y
    // revocamos las sesiones para que la elevación no herede una sesión débil.
    const passwordPolicyTightened =
      passwordPolicyForRole(target.role.name) === "cashier-six-digits" &&
      passwordPolicyForRole(role.name) === "strong";
    // SOP-02: todo cambio de rol cierra sus sesiones (nada se hereda).
    const roleChanged = role.id !== target.roleId;
    const validatedPassword = passwordInput
      ? parse(passwordSchemaForRole(role.name), passwordInput)
      : undefined;
    await this.freeCashierNumber(actor, data.cashierNumber, userId);
    const passwordValue = validatedPassword
      ? await passwordHash(validatedPassword)
      : undefined;
    const pinValue = pin ? await passwordHash(pin) : undefined;
    const row = await this.db.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM "User" WHERE id=${userId}::uuid FOR UPDATE`;
      const current = await tx.user.findUniqueOrThrow({
        where: { id: userId },
      });
      if (current.roleId !== target.roleId)
        conflict("El rol del usuario cambió. Revisa y vuelve a intentarlo.");
      if (data.active === true && !current.active)
        await enforcePlanQuota(tx as any, "users");
      const row = await tx.user.update({
        where: { id: userId },
        data: {
          ...rest,
          ...(username
            ? {
                username: username.trim(),
                usernameKey: normalizeUsername(username),
              }
            : {}),
          ...(passwordValue ? { passwordHash: passwordValue } : {}),
          ...(passwordValue || passwordPolicyTightened
            ? {
                mustChangePassword: true,
                passwordExpiresAt: temporaryPasswordExpiry(),
              }
            : {}),
          ...(pinValue ? { pinHash: pinValue } : {}),
          ...(validatedPassword ||
          pin ||
          data.active === false ||
          passwordPolicyTightened ||
          roleChanged
            ? { authVersion: { increment: 1 } }
            : {}),
        },
      });
      if (
        validatedPassword ||
        pin ||
        data.active === false ||
        passwordPolicyTightened ||
        roleChanged
      ) {
        await tx.refreshToken.deleteMany({ where: { userId } });
        await tx.authSession.deleteMany({ where: { userId } });
      }
      return row;
    });
    this.rememberLogin(row);
    // La contraseña y el PIN nunca se auditan; sólo que se cambiaron.
    await audit(this.db, actor, "access_change", "user", userId, undefined, {
      ...rest,
      ...(validatedPassword ? { passwordReset: true } : {}),
      ...(pin ? { pinReset: true } : {}),
    });
    return {
      id: row.id,
      name: row.name,
      username: row.username,
      active: row.active,
      cashierNumber: row.cashierNumber,
      ...(passwordPolicyTightened ? { mustChangePassword: true } : {}),
    };
  }
  // «Restablecer contraseña» (Configuración › Usuarios y permisos): la
  // administración da una contraseña temporal (escrita o generada, que se
  // muestra una sola vez y nunca se guarda ni se audita), la persona debe
  // elegir la suya al entrar, se cierran sus sesiones y se quita su bloqueo
  // por intentos fallidos.
  @Post("users/:id/reset-password")
  @Permit("*")
  @Header("Cache-Control", "no-store")
  async resetPassword(
    @Param("id") id: string,
    @Body() body: unknown,
    @CurrentUser() actor: Actor,
  ) {
    const userId = parse(uuid, id);
    const data = parse(
      z.object({ password: z.string().min(1).max(128).optional() }),
      body ?? {},
    );
    if (userId === actor.id)
      bad(
        "Para tu propia contraseña usa «Cambiar mi contraseña» en el menú de tu cuenta.",
      );
    // Sólo la administración (permiso «*», 403 para el resto) llega aquí y
    // puede restablecer a cualquier persona de su sucursal, también a otra
    // administradora: queda auditado (docs/DECISIONES.md, punto 14).
    const target = await this.db.user.findFirstOrThrow({
      where: { id: userId, branchId: actor.branchId },
      include: { role: true },
    });
    if (isSupportAccount(target))
      bad("La cuenta de soporte se maneja solo en «Soporte de Norexos».");
    const temporaryPassword = data.password
      ? parse(passwordSchemaForRole(target.role.name), data.password)
      : generateTemporaryPasswordForRole(target.role.name);
    const passwordHashValue = await passwordHash(temporaryPassword);
    const row = await this.db.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM "User" WHERE id=${userId}::uuid FOR UPDATE`;
      const current = await tx.user.findUniqueOrThrow({
        where: { id: userId },
      });
      if (current.roleId !== target.roleId)
        conflict("El rol del usuario cambió. Revisa y vuelve a intentarlo.");
      const row = await tx.user.update({
        where: { id: userId },
        data: {
          passwordHash: passwordHashValue,
          mustChangePassword: true,
          passwordExpiresAt: temporaryPasswordExpiry(),
          authVersion: { increment: 1 },
        },
      });
      await tx.refreshToken.deleteMany({ where: { userId } });
      await tx.authSession.deleteMany({ where: { userId } });
      await tx.authAttempt.deleteMany({
        where: { key: { startsWith: `login:${userId}:` } },
      });
      await audit(
        tx,
        actor,
        "password_reset_by_admin",
        "user",
        userId,
        undefined,
        { mustChangePassword: true, generated: !data.password },
      );
      return row;
    });
    return {
      id: row.id,
      name: row.name,
      username: row.username,
      mustChangePassword: true,
      ...(data.password ? {} : { temporaryPassword }),
    };
  }
  @Get("roles") @Permit("*") roles() {
    return this.db.role.findMany();
  }
  @Put("roles/:id")
  @Permit("*")
  async role(
    @Param("id") id: string,
    @Body() body: unknown,
    @CurrentUser() actor: Actor,
  ) {
    const data = parse(
      z.object({ permissions: z.array(z.string().min(1)).max(100) }),
      body,
    );
    const role = await this.db.role.findUniqueOrThrow({
      where: { id: parse(uuid, id) },
    });
    if (role.name === "admin" && !data.permissions.includes("*"))
      bad("El rol administrador debe conservar acceso completo.");
    return this.db.$transaction(async (tx) => {
      const updated = await tx.role.update({ where: { id }, data });
      await audit(tx, actor, "permissions", "role", id, role, updated);
      return updated;
    });
  }
  @Get("audit-log") @Permit("*") auditLog(@CurrentUser() actor: Actor) {
    return this.db.auditLog.findMany({
      // La actividad de GV no desplaza los eventos de Macgen de esta lista.
      where: {
        branchId: actor.branchId,
        NOT: { action: { startsWith: "gv_" } },
      },
      orderBy: { createdAt: "desc" },
      take: 300,
    });
  }
  @Get("promotions") @Permit("catalog:read") promotions(
    @CurrentUser() actor: Actor,
  ) {
    return this.db.promotion.findMany({
      where: { branchId: actor.branchId },
      orderBy: { createdAt: "desc" },
    });
  }
  @Post("promotions")
  @Permit("promotions:write")
  async promotion(@Body() body: unknown, @CurrentUser() actor: Actor) {
    const data = parse(
      z.object({
        name: z.string().min(2).max(150),
        type: z.enum([
          "percent",
          "amount",
          "nxm",
          "second_half",
          "special_price",
        ]),
        value: amount,
        startsAt: z.string().datetime(),
        endsAt: z.string().datetime(),
        scope: z.object({
          variantId: uuid.optional(),
          productId: uuid.optional(),
          categoryId: uuid.optional(),
          brand: z.string().optional(),
          buy: z.number().int().min(2).max(20).optional(),
          pay: z.number().int().min(1).max(19).optional(),
        }),
        isClearance: z.boolean().default(false),
      }),
      body,
    );
    if (new Date(data.endsAt) <= new Date(data.startsAt))
      bad("La fecha final debe ser posterior al inicio.");
    if (data.type === "percent" && data.value > 100)
      bad("El descuento máximo es 100%.");
    if (data.type === "nxm" && (data.scope.pay ?? 1) >= (data.scope.buy ?? 2))
      bad("La promoción debe regalar al menos una unidad.");
    if (data.isClearance && (data.type !== "percent" || !data.scope.variantId))
      bad("La oferta de liquidación requiere una variante y descuento porcentual.");
    if (data.scope.variantId) {
      const variant = await this.db.variant.findFirst({
        where: { id: data.scope.variantId, branchId: actor.branchId, active: true },
        include: { product: { include: { category: true } }, lots: { where: { qty: { gt: 0 } } }, kitComponents: { include: { componentVariant: true } } },
      });
      if (!variant) bad("Variante no encontrada en esta tienda.");
      const settings = await this.db.settings.findUnique({ where: tenantUnique("id", actor.branchId) });
      const limit = clearanceDiscountLimit(Number(variant.price), Math.max(promotionCostFloor(variant), kitCostOf((variant.kitComponents ?? []).map((c: any) => ({ qty: c.qty, costAvg: c.componentVariant.costAvg })))), Number(variant.product.taxRate), (settings?.data as any)?.taxIncluded !== false);
      const requested = data.type === "percent" ? data.value
        : data.type === "amount" ? Math.min(100, data.value / Number(variant.price) * 100)
        : data.type === "special_price" ? Math.max(0, (1 - data.value / Number(variant.price)) * 100)
        : data.type === "nxm" ? (1 - (data.scope.pay ?? 1) / (data.scope.buy ?? 2)) * 100
        : 25;
      if (requested > limit)
        bad(`La promoción supera el descuento máximo de ${limit}% que conserva 15% de margen.`);
    }
    const row = await this.db.promotion.create({
      data: {
        ...data,
        startsAt: new Date(data.startsAt),
        endsAt: new Date(data.endsAt),
        createdBy: actor.id,
        branchId: actor.branchId,
      },
    });
    await audit(this.db, actor, "create", "promotion", row.id, undefined, row);
    return row;
  }
  @Patch("promotions/:id")
  @Permit("promotions:write")
  async deactivate(
    @Param("id") id: string,
    @Body() body: unknown,
    @CurrentUser() actor: Actor,
  ) {
    const data = parse(z.object({ active: z.boolean() }), body);
    await this.db.promotion.findFirstOrThrow({
      where: { id: parse(uuid, id), branchId: actor.branchId },
    });
    const row = await this.db.promotion.update({ where: { id }, data });
    await audit(this.db, actor, "state", "promotion", id, undefined, data);
    return row;
  }
}
