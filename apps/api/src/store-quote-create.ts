import {
  HttpException,
  NotFoundException,
  UnauthorizedException,
} from "@nestjs/common";
import type { Prisma, StoreAccountSession } from "@prisma/client";
import { createHash, randomInt } from "node:crypto";
import { businessDate, z } from "@fitstore/shared";
import { bad, Database } from "./common";
import { expiredQty } from "./inventory";
import { loyaltyBranchId, loyaltyTenantId } from "./loyalty";
import { PUBLIC_PRODUCT_SELECT, toPublicItem } from "./public-catalog-core";

const duplicateVariant =
  "Hay una variante repetida. Usa una sola línea por variante y revisa la cantidad.";
const distinctVariants = (lines: { variantId: string }[]) =>
  new Set(lines.map(({ variantId }) => variantId.toLowerCase())).size ===
  lines.length;

// Solo estas claves determinan qué se cotiza. El total es una comprobación
// opcional para detectar una vista desactualizada, nunca una fuente de precio.
export const quoteSchema = z.object({
  area: z.enum(["maquillaje", "suplementos", "fajas-tenis"]),
  total: z.number().finite().min(0).max(9_999_999_999.99).optional(),
  lines: z
    .array(
      z.object({
        variantId: z.string().uuid(),
        quantity: z.number().int().min(1).max(99),
      }),
    )
    .min(1)
    .max(50)
    .refine(distinctVariants, duplicateVariant),
});
type Request =
  z.infer<typeof quoteSchema> | { sourceId: string; confirmation?: string };
type Session = Pick<
  StoreAccountSession,
  "id" | "accountId" | "tenantId" | "branchId"
>;
const quoteNumber = () => {
  const day = businessDate().slice(2, 10).replace(/-/g, "");
  return `WEB-${day}-${String(randomInt(0, 1_000_000)).padStart(6, "0")}`;
};
const unavailable =
  "Hay productos que ya no están disponibles en esta sección. Revisa la selección.";

async function prepare(
  tx: Prisma.TransactionClient,
  session: Session,
  input: Request,
) {
  const { accountId, tenantId, branchId } = session;
  const scope = { accountId, tenantId, branchId };
  const source =
    "sourceId" in input
      ? await tx.storeQuote.findFirst({
          where: { ...scope, id: input.sourceId },
          include: {
            lines: {
              where: { tenantId, branchId },
              orderBy: [{ position: "asc" }, { id: "asc" }],
            },
          },
        })
      : null;
  if ("sourceId" in input && !source) throw new NotFoundException();
  // Los registros anteriores no pasaron por la validación del esquema actual.
  if (source && !distinctVariants(source.lines)) bad(duplicateVariant);
  const requested = "lines" in input ? input.lines : source!.lines;
  const area = "area" in input ? input.area : source!.area;
  const ids = requested.map((l) => l.variantId);
  const variantFilter = { active: true, branchId, id: { in: ids } };
  // Misma proyección, área pública, filtro de texto y caducidad que public-catalog.
  // Product y Variant se aíslan por sucursal, StoreAccount además por tenant.
  const rows = await tx.product.findMany({
    where: {
      active: true,
      branchId,
      isKit: false,
      unit: { not: "servicio" },
      variants: { some: variantFilter },
    },
    select: {
      ...PUBLIC_PRODUCT_SELECT,
      variants: { ...PUBLIC_PRODUCT_SELECT.variants, where: variantFilter },
    },
  });
  const available = new Map<
    string,
    { productId: string; name: string; variantLabel: string; unitPrice: number }
  >();
  for (const row of rows) {
    const item = toPublicItem(row, (lots, category) =>
      Number(expiredQty(lots, category)),
    );
    if (!item || item.area !== area) continue;
    for (const v of item.variants) {
      if (v.availability !== "agotado")
        available.set(v.id, {
          productId: item.id,
          name: item.name,
          variantLabel: v.label,
          unitPrice: v.price,
        });
    }
  }
  const omitted: { name: string; variantId: string; reason: string }[] = [];
  const changes: {
    name: string;
    variantId: string;
    before: number;
    after: number;
  }[] = [];
  let cents = 0;
  const lines = requested.flatMap(({ variantId, quantity }, index) => {
    const current = available.get(variantId.toLowerCase());
    const original = source?.lines[index];
    if (!current) {
      if (!original) bad(unavailable);
      omitted.push({
        variantId,
        name: original.name,
        reason: "Ya no está disponible.",
      });
      return [];
    }
    if (original && !original.unitPrice.eq(current.unitPrice)) {
      changes.push({
        variantId,
        name: current.name,
        before: Number(original.unitPrice),
        after: current.unitPrice,
      });
    }
    cents += Math.round(current.unitPrice * 100) * quantity;
    return [{ variantId, quantity, ...current }];
  });
  if (!lines.length)
    bad("Ningún producto está disponible para cotizar en esta sección.");
  if (!Number.isSafeInteger(cents) || cents > 999_999_999_999)
    bad("El importe supera el máximo para una cotización.");
  if (
    "total" in input &&
    input.total !== undefined &&
    Math.round(input.total * 100) !== cents
  )
    bad("El total cambió. Actualiza la selección antes de guardar.");
  const details = { area, lines, total: cents / 100, changes, omitted };
  if (
    "sourceId" in input &&
    (omitted.length || changes.length || input.confirmation)
  ) {
    // La aceptación solo sirve para esta cuenta, origen y versión completa.
    // Releer el catálogo evita guardar un segundo cambio sin confirmación.
    const confirmation = createHash("sha256")
      .update(JSON.stringify([scope, input.sourceId, details]))
      .digest("hex");
    if (input.confirmation !== confirmation)
      return { needsConfirmation: true as const, confirmation, ...details };
  }
  return { needsConfirmation: false as const, ...details };
}

export async function createQuote(
  db: Database,
  session: Session,
  input: Request,
) {
  const { accountId, tenantId, branchId } = session;
  if (tenantId !== loyaltyTenantId() || branchId !== loyaltyBranchId())
    bad(unavailable);
  for (let attempt = 0; attempt < 20; attempt++) {
    try {
      return await db.$transaction(
        async (tx) => {
          // El segundo solicitante espera esta fila y con READ COMMITTED ve
          // el alta previa en los conteos. Sin bloqueo global entre clientes.
          await tx.$queryRaw`SELECT id FROM "StoreAccount" WHERE id=${accountId}::uuid AND "tenantId"=${tenantId} AND "branchId"=${branchId} FOR UPDATE`;
          const current = await tx.storeAccountSession.findFirst({
            where: {
              id: session.id,
              accountId,
              tenantId,
              branchId,
              expiresAt: { gt: new Date() },
              account: { tenantId, branchId },
            },
            select: {
              account: {
                select: {
                  consentAt: true,
                  consentText: true,
                  consentVersion: true,
                },
              },
            },
          });
          if (!current) throw new UnauthorizedException();
          const consent = current.account;
          if (
            !consent.consentAt ||
            !consent.consentText ||
            !consent.consentVersion
          )
            throw new HttpException(
              "Acepta el uso de tus datos desde Mi espacio antes de guardar cotizaciones.",
              403,
            );
          const details = await prepare(tx, session, input);
          if (details.needsConfirmation) return details;
          const scope = { accountId, tenantId };
          // El corte se toma tras adquirir el bloqueo. now() fijaría la hora
          // al iniciar la transacción, antes de esperar a la otra solicitud.
          const since = new Date(Date.now() - 86_400_000);
          const [counts] = await tx.$queryRaw<
            { total: bigint; recent: bigint }[]
          >`
            SELECT COUNT(*) AS total,
                   COUNT(*) FILTER (WHERE "createdAt" >= ${since}) AS recent
            FROM "StoreQuote"
            WHERE "accountId" = ${accountId}::uuid AND "tenantId" = ${tenantId}
          `;
          if (counts.total >= 200)
            throw new HttpException(
              "Alcanzaste el máximo de 200 cotizaciones guardadas.",
              429,
            );
          if (counts.recent >= 20)
            throw new HttpException(
              "Puedes guardar hasta 20 cotizaciones en 24 horas. Inténtalo más tarde.",
              429,
            );
          const quote = await tx.storeQuote.create({
            data: {
              ...scope,
              branchId,
              ...consent,
              number: quoteNumber(),
              area: details.area,
              total: details.total,
              lines: {
                createMany: {
                  data: details.lines.map((line, position) => ({
                    ...line,
                    tenantId,
                    branchId,
                    position,
                  })),
                },
              },
            },
            include: {
              lines: { orderBy: [{ position: "asc" }, { id: "asc" }] },
            },
          });
          return {
            needsConfirmation: false as const,
            quote,
            changes: details.changes,
            omitted: details.omitted,
          };
        },
        { isolationLevel: "ReadCommitted", maxWait: 5000, timeout: 10000 },
      );
    } catch (error) {
      const code = (error as { code?: string })?.code;
      if (code === "P2034" && attempt < 3) continue;
      if (code !== "P2002") throw error;
    }
  }
  throw new HttpException("No se pudo asignar un número de cotización.", 503);
}
