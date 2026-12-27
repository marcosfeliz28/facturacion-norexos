import { tenantUnique } from "./tenant-context";
import {
  Body,
  Controller,
  Get,
  Inject,
  Param,
  Post,
  Res,
  UploadedFile,
  UseInterceptors,
} from "@nestjs/common";
import { FileInterceptor } from "@nestjs/platform-express";
import type { Response } from "express";
import { createHash } from "node:crypto";
import { newObjectKey, tenantObjectStore, tenantObjectStoreConfigured } from "./tenant-object-store";
import { claimReservedObject, discardReservedObject, reserveTenantObject } from "./tenant-object-deletion";
import {
  can,
  countedQty,
  d,
  expired,
  money,
  weightedCost,
  z,
} from "@fitstore/shared";
import {
  Actor,
  CurrentUser,
  Database,
  Permit,
  RequireTerminal,
  amount,
  audit,
  bad,
  cost,
  denied,
  json,
  parse,
  uuid,
  assertWholeUnits,
} from "./common";
import { reserveAiInvoiceRead } from "./ai-daily-limit";
import { recordAiUsage } from "./ai-usage";
import { assertCodesFree, explainCodeConflict } from "./catalog";
import {
  checkDamage,
  damageFields,
  damagedCostOf,
  documentData,
  documentSchema,
  lockVariant,
  receiptCosts,
  stockChange,
  inventoryLossAlert,
  supplierReturnAlert,
} from "./inventory";
import {
  isSerializationConflict,
  lotIdentity,
  reconcileLotExpiry,
  retrySerializable,
} from "./inventory-resilience";
import {
  DEFAULT_INVOICE_MODEL,
  assertInvoiceSupplierFiscalMatch,
  extractAnthropic,
  matchInvoiceLines,
  readInvoiceTable,
} from "./invoice";
// Compatibilidad: las pruebas y otros módulos importaban desde aquí.
export {
  extractAnthropic,
  extractedSchema,
  nameConfidence,
  parseExtraction,
  readInvoiceTable,
} from "./invoice";
// Los borradores sin confirmar se conservan 7 días con su archivo.
export const STALE_DRAFT_MS = 7 * 24 * 3600000;
// D-M5: la lectura previa no bloquea, así que una confirmación simultánea
// (merchandise/operations: bloquea el borrador, crea la recepción con su
// attachmentId y marca confirmedOperationId) podía terminar entre la lectura
// y el borrado. Ahora el DELETE repite la condición: si espera el bloqueo de
// la confirmación, PostgreSQL vuelve a evaluarla con la fila confirmada y la
// omite. El archivo sólo se borra si ningún borrador ni recepción lo usa; la
// clave GoodsReceipt_attachmentId_fkey (RESTRICT) lo garantiza en la base.
export async function purgeStaleInvoiceDrafts(
  tx: any,
  branchId: string,
  now = new Date(),
) {
  const cutoff = new Date(now.getTime() - STALE_DRAFT_MS);
  const deleted: { attachmentId: string | null }[] = await tx.$queryRaw`
    DELETE FROM "InvoiceDraft"
     WHERE "branchId" = ${branchId}
       AND "confirmedOperationId" IS NULL
       AND "createdAt" < (${cutoff}::timestamptz AT TIME ZONE 'UTC')
    RETURNING "attachmentId"::text AS "attachmentId"`;
  const attachmentIds = [
    ...new Set(deleted.map((d) => d.attachmentId).filter(Boolean)),
  ] as string[];
  if (attachmentIds.length)
    await tx.$executeRaw`
      DELETE FROM "InvoiceAttachment" a
       WHERE a.id = ANY(${attachmentIds}::uuid[])
         AND NOT EXISTS (SELECT 1 FROM "GoodsReceipt" r WHERE r."attachmentId" = a.id)
         AND NOT EXISTS (SELECT 1 FROM "InvoiceDraft" d WHERE d."attachmentId" = a.id)`;
  return deleted.length;
}
const quickSchema = z.object({
  name: z.string().trim().min(2).max(200),
  categoryId: uuid,
  price: cost,
  cost,
  barcode: z.string().trim().min(1).max(100),
  variant: z.string().trim().min(1).max(100),
});
const lineSchema = z
  .object({
    variantId: uuid.optional(),
    quick: quickSchema.optional(),
    // En una entrada, 0 si toda la línea llegó dañada o rechazada.
    qty: countedQty(),
    ...damageFields,
    unitCost: cost,
    lotId: uuid.optional(),
    lotNumber: z.string().trim().min(1).max(100).optional(),
    expiryDate: z.string().datetime().optional(),
    supplierCode: z.string().max(100).optional(),
    itemId: uuid.optional(),
  })
  .refine(
    (l) => !!l.variantId !== !!l.quick,
    "Elige un producto o crea uno rápido.",
  );
// Documento del proveedor y condición de pago en la entrada (opcionales).
const operationSchema = documentSchema.extend({
  id: uuid,
  direction: z.enum(["entry", "exit"]),
  supplierId: uuid.optional(),
  orderId: uuid.optional(),
  draftId: uuid.optional(),
  reason: z
    .enum([
      "merma",
      "dañado",
      "vencido",
      "muestra",
      "uso interno",
      "devolución a proveedor",
    ])
    .optional(),
  freight: amount.default(0),
  taxes: amount.default(0),
  allocation: z.enum(["value", "units"]).default("value"),
  invoiceTotal: amount.optional(),
  acknowledgeMismatch: z.boolean().default(false),
  items: z.array(lineSchema).min(1).max(200),
});
function merchandiseAccess(actor: Actor) {
  if (actor.role === "seller") denied();
}
@Controller()
export class MerchandiseController {
  constructor(@Inject(Database) private db: Database) {}
  @Get("merchandise/options")
  @Permit("inventory:write")
  options(@CurrentUser() actor: Actor) {
    merchandiseAccess(actor);
    return { aiEnabled: !!process.env.ANTHROPIC_API_KEY };
  }
  @Get("merchandise/profiles/:id")
  @Permit("inventory:write")
  profile(@Param("id") id: string, @CurrentUser() actor: Actor) {
    merchandiseAccess(actor);
    return this.db.supplierImportProfile.findUnique({
      where: {
        supplierId_branchId: {
          supplierId: parse(uuid, id),
          branchId: actor.branchId,
        },
      },
    });
  }
  @Get("merchandise/attachments/:id")
  @Permit("inventory:write")
  async attachment(
    @Param("id") id: string,
    @CurrentUser() actor: Actor,
    @Res() res: Response,
  ) {
    merchandiseAccess(actor);
    const a = await this.db.invoiceAttachment.findFirstOrThrow({
      where: { id: parse(uuid, id), branchId: actor.branchId },
    });
    const bytes = a.objectKey
      ? await tenantObjectStore().get(actor.tenantId, a.objectKey)
      : a.data ? Buffer.from(a.data) : bad("El archivo de la factura no está disponible.");
    res.setHeader("Content-Type", a.mime);
    res.setHeader("Content-Disposition", 'attachment; filename="comprobante"');
    res.setHeader("Cache-Control", "private, no-store");
    res.send(bytes);
  }
  @Post("merchandise/import")
  @Permit("inventory:write")
  @UseInterceptors(
    FileInterceptor("file", {
      limits: { fileSize: 5 * 1024 * 1024, files: 1 },
    }),
  )
  async importInvoice(
    @UploadedFile() file: any,
    @Body() body: any,
    @CurrentUser() actor: Actor,
  ) {
    merchandiseAccess(actor);
    if (!file) bad("Adjunta la factura.");
    const supplierId = body.supplierId
      ? parse(uuid, body.supplierId)
      : undefined;
    const supplier = supplierId
      ? await this.db.supplier.findFirstOrThrow({
          where: { id: supplierId, branchId: actor.branchId, active: true },
        })
      : null;
    const format = String(file.originalname).toLowerCase().endsWith(".csv")
      ? "csv"
      : String(file.originalname).toLowerCase().endsWith(".xlsx")
        ? "xlsx"
        : "ai";
    // Una factura en Excel/CSV pesa pocos KB: archivos grandes se rechazan antes
    // de leerlos para no bloquear el servidor.
    if (format !== "ai" && file.size > 1024 * 1024)
      bad(
        "El Excel o CSV supera 1 MB. Revisa que sea el archivo de la factura.",
      );
    const dayAgo = new Date(Date.now() - 24 * 3600000);
    const pendingDrafts = await this.db.invoiceDraft.count({
      where: {
        branchId: actor.branchId,
        userId: actor.id,
        confirmedOperationId: null,
        createdAt: { gte: dayAgo },
      },
    });
    if (pendingDrafts >= 30)
      bad("Tienes muchas facturas sin confirmar hoy. Confirma o espera.");
    // Antes de leer (y de pagar la extracción IA): sin bucket configurado la
    // factura se guarda en PostgreSQL (`data`, ≤ 5 MB) en vez de fallar con 503.
    const store = process.env.PRODUCT_TENANCY === "required" && tenantObjectStoreConfigured()
      ? tenantObjectStore()
      : null;
    let extracted;
    let mapping: Record<string, string> | undefined;
    if (format !== "ai") {
      try {
        mapping = parse(
          z.object({
            code: z.string(),
            description: z.string(),
            qty: z.string(),
            unitCost: z.string(),
          }),
          JSON.parse(body.mapping || "{}"),
        );
      } catch {
        bad("Revisa el mapeo de columnas.");
      }
      extracted = await readInvoiceTable(file.buffer, format, mapping);
    } else {
      if (!process.env.ANTHROPIC_API_KEY) bad("Extracción IA no configurada.");
      if (
        !["application/pdf", "image/jpeg", "image/png", "image/webp"].includes(
          file.mimetype,
        )
      )
        bad("Usa foto PNG/JPEG/WebP o PDF.");
      await reserveAiInvoiceRead(this.db, actor);
      extracted = await extractAnthropic(file, process.env.ANTHROPIC_API_KEY, {
        model: process.env.ANTHROPIC_MODEL || DEFAULT_INVOICE_MODEL,
        onUsage: (model, usage, ok) =>
          void recordAiUsage(this.db, actor, "factura", model, usage, ok),
      });
      // El RNC sugerido por IA no cambia el maestro de proveedores. Si el
      // usuario eligió uno cuyo RNC registrado contradice la foto, no se
      // crea un borrador que acabaría en la base fiscal del 606 equivocado.
      assertInvoiceSupplierFiscalMatch(
        extracted.fiscal.supplierLegalId,
        supplier?.legalId,
      );
    }
    const variants = await this.db.variant.findMany({
      where: {
        branchId: actor.branchId,
        active: true,
        product: { active: true },
      },
      include: { product: true },
    });
    const equivalents = supplierId
      ? await this.db.supplierCode.findMany({
          where: { supplierId, branchId: actor.branchId },
        })
      : [];
    const lines = matchInvoiceLines(extracted.lines, variants, equivalents);
    const mime = format === "csv"
      ? "text/csv"
      : format === "xlsx"
        ? "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
        : file.mimetype;
    const objectKey = store ? newObjectKey("invoice") : null;
    if (store && objectKey) await reserveTenantObject(this.db, actor.tenantId, objectKey);
    if (store && objectKey) await store.put(actor.tenantId, objectKey, file.buffer, mime);
    try {
    return await this.db.$transaction(async (tx) => {
      await purgeStaleInvoiceDrafts(tx, actor.branchId);
      if (supplierId && mapping)
        await tx.supplierImportProfile.upsert({
          where: {
            supplierId_branchId: { supplierId, branchId: actor.branchId },
          },
          create: { supplierId, branchId: actor.branchId, mapping },
          update: { mapping },
        });
      const attachment = await tx.invoiceAttachment.create({
        data: {
          branchId: actor.branchId,
          userId: actor.id,
          mime,
          data: objectKey ? null : file.buffer,
          objectKey,
        },
      });
      const draft = await tx.invoiceDraft.create({
        data: {
          branchId: actor.branchId,
          userId: actor.id,
          supplierId,
          attachmentId: attachment.id,
          lines: json(lines),
          total:
            extracted.total ??
            (body.total ? parse(amount, Number(body.total)) : null),
        },
      });
      await audit(
        tx,
        actor,
        "invoice_import_review",
        "invoice",
        draft.id,
        undefined,
        { attachmentId: attachment.id, lineCount: lines.length },
      );
      if (objectKey) await claimReservedObject(tx, actor.tenantId, objectKey);
      return {
        ...json(draft),
        skipped: "skipped" in extracted ? extracted.skipped : 0,
        // Solo sugerencias para revisión humana; nunca se guardan en el
        // proveedor ni se presentan como validación oficial de DGII.
        fiscal: "fiscal" in extracted ? extracted.fiscal : null,
        supplierLegalId: supplier?.legalId ?? null,
      };
    });
    } catch (error) {
      if (objectKey) await discardReservedObject(this.db, actor.tenantId, objectKey).catch(() => undefined);
      throw error;
    }
  }
  @Get("merchandise/operations")
  @Permit("inventory:write")
  async history(@CurrentUser() actor: Actor) {
    merchandiseAccess(actor);
    return this.db.merchandiseOperation.findMany({
      where: { branchId: actor.branchId, userId: actor.id },
      select: { id: true, result: true, createdAt: true },
      orderBy: { createdAt: "desc" },
      take: 30,
    });
  }
  @Post("merchandise/operations")
  @RequireTerminal()
  @Permit("inventory:write")
  async operation(@Body() body: unknown, @CurrentUser() actor: Actor) {
    merchandiseAccess(actor);
    const parsed = parse(operationSchema, body);
    const data = {
      ...parsed,
      items: parsed.items.map((item) => {
        if (!item.lotNumber) return item;
        const identity = lotIdentity(item.lotNumber, item.expiryDate);
        return {
          ...item,
          lotNumber: identity.lotNumber,
          expiryDate: identity.expiryDate?.toISOString(),
        };
      }),
    };
    if (!actor.terminalId)
      bad("Registra este equipo antes de mover mercancía.");
    if (data.direction === "exit" && !data.reason)
      bad("Elige el motivo de salida.");
    // N-1: una devolución a proveedor necesita proveedor y documento; sin ellos
    // es una merma disfrazada.
    if (
      data.direction === "exit" &&
      data.reason === "devolución a proveedor" &&
      (!data.supplierId || !data.supplierInvoice?.trim())
    )
      bad(
        "Elige el proveedor y escribe la referencia de la devolución (documento o nota de crédito).",
      );
    if (data.direction === "exit" && data.items.some((i) => i.quick))
      bad("No puedes crear productos en una salida.");
    await assertWholeUnits(this.db, actor.branchId, data.items.filter((i): i is typeof i & { variantId: string } => !!i.variantId));
    // En una entrada el lote se indica por número (se crea o se incrementa);
    // un lotId sin validar quedaría en el kardex apuntando a otro lote.
    if (data.direction === "entry" && data.items.some((i) => i.lotId))
      bad("En una entrada indica el número de lote, no un lote existente.");
    if (data.direction === "exit" && data.items.some((i) => i.lotNumber))
      bad("En una salida elige el lote de la lista.");
    if (data.direction === "exit") {
      if (data.items.some((i) => i.damagedQty > 0))
        bad(
          "Las unidades dañadas se registran al recibir; usa el motivo de salida.",
        );
      if (data.items.some((i) => !(i.qty > 0)))
        bad("Cada línea necesita una cantidad mayor que 0.");
    } else data.items.forEach(checkDamage);
    const requestHash = createHash("sha256")
      .update(JSON.stringify(data))
      .digest("hex");
    const execute = () =>
      this.db.$transaction(
        async (tx) => {
          await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtext(${data.id}))::text`;
          const prior = await tx.merchandiseOperation.findUnique({
            where: { id: data.id },
          });
          if (prior) {
            if (prior.userId !== actor.id || prior.branchId !== actor.branchId)
              denied();
            if (prior.requestHash !== requestHash)
              bad("UUID usado con datos distintos.");
            return prior.result;
          }
          // El código del producto rápido no puede ser ya de otro producto con
          // otras mayúsculas o en el SKU: la mercancía entraría a un duplicado y
          // la caja dejaría de agregar los dos por código (R9-codigos-3).
          await assertCodesFree(
            tx,
            actor.branchId,
            data.items.flatMap((l) =>
              l.quick ? [{ codes: [l.quick.barcode] }] : [],
            ),
          );
          const terminal = await tx.terminal.findFirstOrThrow({
            where: {
              id: actor.terminalId,
              branchId: actor.branchId,
              revokedAt: null,
            },
          });
          const supplier = data.supplierId
            ? await tx.supplier.findFirstOrThrow({
                where: {
                  id: data.supplierId,
                  branchId: actor.branchId,
                  active: true,
                },
              })
            : null;
          let draft: any;
          if (data.draftId) {
            if (data.direction !== "entry")
              bad("Una factura sólo permite entradas.");
            await tx.$queryRaw`SELECT id FROM "InvoiceDraft" WHERE id=${data.draftId}::uuid FOR UPDATE`;
            draft = await tx.invoiceDraft.findFirstOrThrow({
              where: {
                id: data.draftId,
                branchId: actor.branchId,
                userId: actor.id,
              },
            });
            if (draft.confirmedOperationId)
              bad("La factura ya fue confirmada.");
            if (draft.supplierId !== (data.supplierId ?? null))
              bad("El proveedor debe coincidir con el de la revisión.");
          }
          // B-2 (auditoría 01): con Decimal, no con float (±1 centavo).
          const total = money(
            data.items
              .reduce((s, l) => s.plus(d(l.qty).times(l.unitCost)), d(0))
              .plus(data.freight)
              .plus(data.taxes),
          );
          const damagedCost = money(
            data.items.reduce(
              (s, l) => s.plus(damagedCostOf({ ...l, cost: l.unitCost })),
              d(0),
            ),
          );
          const invoiceTotal =
            data.invoiceTotal ??
            (draft?.total != null ? Number(draft.total) : undefined);
          // La factura puede cobrar también lo dañado: coincide con o sin ello.
          if (
            invoiceTotal !== undefined &&
            Math.abs(invoiceTotal - total) > 0.01 &&
            Math.abs(invoiceTotal - (total + damagedCost)) > 0.01 &&
            !data.acknowledgeMismatch
          )
            bad(
              "El total de las líneas, flete e impuestos no coincide con la factura. Revisa o confirma la diferencia.",
            );
          let order: any;
          if (data.orderId) {
            if (data.direction !== "entry")
              bad("La orden sólo permite entrada.");
            await tx.$queryRaw`SELECT id FROM "PurchaseOrder" WHERE id=${data.orderId}::uuid FOR UPDATE`;
            order = await tx.purchaseOrder.findFirstOrThrow({
              where: { id: data.orderId, branchId: actor.branchId },
              include: { items: true },
            });
            if (order.status === "received") bad("Orden ya recibida.");
            if (order.supplierId !== data.supplierId)
              bad("Proveedor distinto al de la orden.");
          }
          const lines: any[] = [];
          for (const line of data.items) {
            let variantId = line.variantId;
            if (line.quick) {
              const q = line.quick;
              const cat = await tx.category.findFirstOrThrow({
                where: { id: q.categoryId, branchId: actor.branchId },
              });
              // Quien no puede editar el catálogo (almacén) crea el producto
              // inactivo: no se vende hasta que un gerente revise su precio.
              const canPrice = can(actor.permissions, "catalog:write");
              const p = await tx.product.create({
                data: {
                  name: q.name,
                  sku: "Q-" + data.id + "-" + lines.length,
                  categoryId: cat.id,
                  branchId: actor.branchId,
                  createdBy: actor.id,
                  supplierId: data.supplierId,
                  ...(canPrice ? {} : { active: false }),
                  variants: {
                    create: {
                      sku: "QV-" + data.id + "-" + lines.length,
                      barcode: q.barcode,
                      price: q.price,
                      costAvg: q.cost,
                      attributes: { variante: q.variant },
                      branchId: actor.branchId,
                      createdBy: actor.id,
                    },
                  },
                },
                include: { variants: true },
              });
              variantId = p.variants[0].id;
              if (!canPrice)
                await tx.alert.upsert({
                  where: tenantUnique("key", "new-product:" + p.id),
                  create: {
                    key: "new-product:" + p.id,
                    type: "product_review",
                    severity: "medium",
                    entityId: p.id,
                    branchId: actor.branchId,
                    message:
                      p.name +
                      ": producto creado al recibir mercancía. Revisa el precio y actívalo para venderlo.",
                  },
                  update: {},
                });
            }
            if (order) {
              const item = order.items.find(
                (i: any) => i.id === line.itemId && i.variantId === variantId,
              );
              if (!item) bad("Línea ajena a la orden.");
              // Pedido = recibido bueno + dañado/rechazado + pendiente.
              item.receivedQty = Number(item.receivedQty) + line.qty;
              item.damagedQty = Number(item.damagedQty) + line.damagedQty;
              if (
                d(item.receivedQty).plus(item.damagedQty).gt(Number(item.qty))
              )
                bad("Cantidad superior a lo pendiente.");
            }
            lines.push({ ...line, variantId });
          }
          const costs =
            data.direction === "entry"
              ? receiptCosts(
                  lines.map((l) => ({ qty: l.qty, cost: l.unitCost })),
                  money(d(data.freight).plus(data.taxes)),
                  data.allocation,
                )
              : [];
          const receipt =
            data.direction === "entry"
              ? await tx.goodsReceipt.create({
                  data: {
                    orderId: data.orderId,
                    supplierId: data.supplierId,
                    total,
                    attachmentId: draft?.attachmentId,
                    operationId: data.id,
                    freight: data.freight,
                    otherCosts: data.taxes,
                    damagedCost,
                    // El total del documento se conserva aparte de lo aceptado y
                    // lo dañado; la diferencia reconocida es lo que no explica
                    // ninguno de los dos (R9-A03).
                    invoiceTotal: invoiceTotal ?? null,
                    invoiceDifference:
                      invoiceTotal === undefined
                        ? 0
                        : money(
                            d(invoiceTotal).minus(total).minus(damagedCost),
                          ),
                    // Sin condición propia, la de la orden o el plazo del proveedor.
                    ...documentData(
                      data,
                      order
                        ? {
                            paymentType: order.paymentType,
                            creditDays: order.creditDays,
                          }
                        : {},
                      supplier?.paymentTermsDays,
                    ),
                    items: json(
                      lines.map((l, i) => ({
                        ...l,
                        landedCost: costs[i],
                        damagedCost: damagedCostOf({ ...l, cost: l.unitCost }),
                        attachmentId: draft?.attachmentId,
                      })),
                    ),
                    userId: actor.id,
                    branchId: actor.branchId,
                  },
                })
              : null;
          for (const [index, line] of lines
            .map((l, i) => [i, l] as const)
            .sort((a, b) => a[1].variantId.localeCompare(b[1].variantId))) {
            // Una línea sólo con dañados no entra al stock: cierra lo pendiente.
            if (data.direction === "entry" && !(line.qty > 0)) {
              if (order)
                await tx.purchaseItem.update({
                  where: { id: line.itemId },
                  data: { damagedQty: { increment: line.damagedQty } },
                });
              continue;
            }
            const v = await lockVariant(tx, line.variantId, actor);
            let lotId = line.lotId;
            if (data.direction === "entry") {
              if (
                (v.product.category.requiresLot ||
                  v.product.category.requiresExpiry) &&
                !line.lotNumber
              )
                bad("Indica el lote.");
              if (v.product.category.requiresExpiry && !line.expiryDate)
                bad("Indica vencimiento.");
              if (expired(line.expiryDate))
                bad("No se recibe mercancía vencida.");
              v.costAvg = weightedCost(
                Math.max(0, Number(v.totalStock)),
                Number(v.costAvg),
                line.qty,
                costs[index],
              );
              await tx.variant.update({
                where: { id: v.id },
                data: { costAvg: v.costAvg },
              });
              if (line.lotNumber) {
                const identity = lotIdentity(line.lotNumber, line.expiryDate);
                const existing = await tx.lot.findUnique({
                  where: {
                    variantId_lotNumberNormalized: {
                      variantId: v.id,
                      lotNumberNormalized: identity.lotNumberNormalized,
                    },
                  },
                });
                const reconciled = reconcileLotExpiry(
                  existing?.expiryDate,
                  identity.expiryDate,
                );
                if (reconciled.conflict)
                  bad("Ese lote ya tiene un vencimiento diferente.");
                if (existing && expired(reconciled.expiryDate))
                  bad("No puedes recibir existencias en un lote vencido.");
                const lot = await tx.lot.upsert({
                  where: {
                    variantId_lotNumberNormalized: {
                      variantId: v.id,
                      lotNumberNormalized: identity.lotNumberNormalized,
                    },
                  },
                  create: {
                    variantId: v.id,
                    ...identity,
                    qty: line.qty,
                    cost: costs[index],
                    branchId: actor.branchId,
                  },
                  update: {
                    qty: { increment: line.qty },
                    expiryDate: reconciled.expiryDate,
                  },
                });
                lotId = lot.id;
              }
            } else {
              if (v.product.category.requiresLot && !lotId)
                bad("Selecciona el lote de salida.");
              if (lotId) {
                const lot = await tx.lot.findFirstOrThrow({
                  where: {
                    id: lotId,
                    variantId: v.id,
                    branchId: actor.branchId,
                  },
                });
                if (Number(lot.qty) < line.qty) bad("Lote insuficiente.");
                await tx.lot.update({
                  where: { id: lot.id },
                  data: { qty: { decrement: line.qty } },
                });
              } else {
                const untracked =
                  Number(v.stock) -
                  v.lots.reduce((s: number, l: any) => s + Number(l.qty), 0);
                if (untracked < line.qty)
                  bad("Selecciona un lote con existencias.");
              }
              if (Number(v.stock) < line.qty) bad("Stock insuficiente.");
            }
            await stockChange(
              tx,
              actor,
              v,
              data.direction === "entry" ? line.qty : -line.qty,
              data.direction === "entry" ? "purchase" : "merchandise_exit",
              data.direction === "entry"
                ? "Entrada de mercancía"
                : data.reason!,
              receipt?.id ?? data.id,
              lotId,
              data.direction === "entry" ? costs[index] : undefined,
            );
            if (order)
              await tx.purchaseItem.update({
                where: { id: line.itemId },
                data: {
                  receivedQty: { increment: line.qty },
                  damagedQty: { increment: line.damagedQty },
                },
              });
            if (data.supplierId && line.supplierCode)
              await tx.supplierCode.upsert({
                where: {
                  supplierId_branchId_code: {
                    supplierId: data.supplierId,
                    branchId: actor.branchId,
                    code: line.supplierCode,
                  },
                },
                create: {
                  supplierId: data.supplierId,
                  branchId: actor.branchId,
                  code: line.supplierCode,
                  variantId: v.id,
                },
                update: { variantId: v.id },
              });
          }
          if (order)
            await tx.purchaseOrder.update({
              where: { id: order.id },
              data: {
                status: order.items.every((i: any) =>
                  d(i.receivedQty).plus(i.damagedQty).gte(Number(i.qty)),
                )
                  ? "received"
                  : "partial",
              },
            });
          if (draft)
            await tx.invoiceDraft.update({
              where: { id: draft.id },
              data: { confirmedOperationId: data.id },
            });
          // M-5: una salida (merma, dañado, uso interno…) sin aprobación.
          if (data.direction === "exit") {
            if (data.reason === "devolución a proveedor")
              await supplierReturnAlert(tx, actor, {
                key: "supplier-return:" + data.id,
                supplierId: data.supplierId!,
                reference: data.supplierInvoice!.trim(),
                // A costo del kardex (el costo promedio, no el escrito en la línea).
                cost: (
                  await tx.inventoryMovement.findMany({
                    where: { refId: data.id, type: "merchandise_exit" },
                    select: { qty: true, unitCost: true },
                  })
                ).reduce(
                  (s: number, m: any) => s - Number(m.qty) * Number(m.unitCost),
                  0,
                ),
              });
            await inventoryLossAlert(tx, actor);
          }
          const result = {
            id: data.id,
            receiptId: receipt?.id,
            variantIds: lines.map((l) => l.variantId),
            total,
            // Total del documento y diferencia reconocida (R9-A03).
            invoiceTotal: receipt ? (invoiceTotal ?? null) : null,
            invoiceDifference: receipt ? Number(receipt.invoiceDifference) : 0,
            attachmentId: draft?.attachmentId,
          };
          await audit(
            tx,
            { ...actor, terminalId: terminal.id },
            "merchandise_" + data.direction,
            "merchandise",
            data.id,
            undefined,
            { ...data, result },
          );
          await tx.merchandiseOperation.create({
            data: {
              id: data.id,
              branchId: actor.branchId,
              userId: actor.id,
              terminalId: terminal.id,
              requestHash,
              result: json(result),
            },
          });
          return result;
        },
        { isolationLevel: "Serializable", timeout: 30000 },
      );
    try {
      return await retrySerializable(execute);
    } catch (error: any) {
      // La transacción perdedora puede conservar una instantánea anterior al
      // advisory lock y chocar con el UUID ya confirmado. La recuperación se
      // hace después del rollback, mediante una consulta nueva: nunca dentro de
      // la instantánea serializable que produjo P2002/40001.
      const exhaustedSerialization =
        error?.getStatus?.() === 409 && isSerializationConflict(error?.cause);
      if (
        error?.code !== "P2002" &&
        !isSerializationConflict(error) &&
        !exhaustedSerialization
      )
        throw error;
      const prior = await this.db.merchandiseOperation.findUnique({
        where: { id: data.id },
      });
      // K2: sin operación previa, un P2002 puede ser el índice de códigos.
      if (!prior)
        return explainCodeConflict(
          this.db,
          actor.branchId,
          data.items.flatMap((l) =>
            l.quick ? [{ codes: [l.quick.barcode] }] : [],
          ),
          error,
        );
      if (prior.userId !== actor.id || prior.branchId !== actor.branchId)
        denied();
      if (prior.requestHash !== requestHash)
        bad("UUID usado con datos distintos.");
      return prior.result;
    }
  }
}
