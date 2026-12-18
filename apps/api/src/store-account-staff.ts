import {
  Body,
  Controller,
  Get,
  Header,
  Inject,
  NotFoundException,
  Param,
  Post,
  Query,
} from "@nestjs/common";
import { randomUUID } from "node:crypto";
import { z } from "@fitstore/shared";
import {
  Actor,
  audit,
  CurrentUser,
  Database,
  parse,
  Permit,
  RequireTerminal,
  uuid,
} from "./common";
import { loyaltyTenantId, storeQuotesEnabled } from "./loyalty";

// La fidelización por sí sola nunca habilita las operaciones de gerencia.
function scope(actor: Actor) {
  if (
    !["true", "1", "on"].includes(
      (process.env.STORE_ACCOUNTS_ENABLED ?? "").trim().toLowerCase(),
    )
  )
    throw new NotFoundException();
  return { tenantId: loyaltyTenantId(), branchId: actor.branchId };
}

// La persona autorizada debe comprobar identidad y continuidad por otra vía.
// Esta declaración no verifica el número ni otorga acceso a la cuenta.
// Los clientes anteriores pueden adjuntar datos de contacto tras el motivo.
// A la bitácora solo llega una categoría cerrada, nunca el texto libre.
const reviewCategory =
  /^((?:Revisión manual|Verificación externa) (?:de identidad|de continuidad|de titularidad|en persona|en sucursal|en tienda|en entorno de práctica))(?: (?:[0-9()+. -]+|[^\s@]+@[^\s@]+))?$/iu;
const releaseSchema = z
  .object({
    reason: z
      .string()
      .trim()
      .max(500)
      .transform((value) => value.replace(/\s+/gu, " "))
      .refine(
        (value) => reviewCategory.test(value),
        "Comprueba la identidad y continuidad fuera del sistema antes de liberar. Indica el motivo, por ejemplo «Verificación externa de identidad», sin datos personales.",
      )
      .transform((value) => value.match(reviewCategory)![1]),
  })
  .strict();

// Mismos permisos que la administración de usuarios en admin.ts. No hay
// sesión de tienda ni rutas públicas para buscar o desvincular un número.
@Controller("store-accounts")
export class StoreAccountStaffController {
  constructor(@Inject(Database) private db: Database) {}

  @Get()
  @Header("Cache-Control", "private, no-store")
  @Permit("*")
  @RequireTerminal()
  async lookup(@CurrentUser() actor: Actor, @Query("last4") raw: unknown) {
    const where = scope(actor);
    const last4 = parse(z.string().regex(/^\d{4}$/), raw);
    const items = await this.db.$queryRaw<{ id: string; createdAt: Date }[]>`
      SELECT id, "createdAt"
      FROM "StoreAccount"
      WHERE "tenantId" = ${where.tenantId} AND "branchId" = ${where.branchId}
        AND right("phoneKey", 4) = ${last4}
      ORDER BY "createdAt" DESC, id ASC
      LIMIT 25
    `;
    return { items: items.map((item) => ({ ...item, last4 })) };
  }

  @Get("quotes/:number")
  @Header("Cache-Control", "private, no-store")
  @Permit("*")
  @RequireTerminal()
  async quote(@CurrentUser() actor: Actor, @Param("number") raw: string) {
    const where = scope(actor);
    if (!storeQuotesEnabled()) throw new NotFoundException();
    const number = parse(
      z
        .string()
        .trim()
        .regex(/^WEB-\d{6}-\d{6}$/),
      raw,
    );
    const row = await this.db.storeQuote.findFirst({
      where: {
        ...where,
        number,
        account: { is: where },
        lines: { every: where },
      },
      select: {
        number: true,
        area: true,
        total: true,
        lines: {
          where,
          orderBy: [{ position: "asc" }, { id: "asc" }],
          select: {
            name: true,
            variantLabel: true,
            quantity: true,
            unitPrice: true,
          },
        },
      },
    });
    if (!row) throw new NotFoundException();
    return {
      ...row,
      total: Number(row.total),
      lines: row.lines.map((line) => ({
        ...line,
        unitPrice: Number(line.unitPrice),
      })),
    };
  }

  @Post(":id/release-phone")
  @Header("Cache-Control", "private, no-store")
  @Permit("*")
  @RequireTerminal()
  async release(
    @CurrentUser() actor: Actor,
    @Param("id") raw: string,
    @Body() body: unknown,
  ) {
    const where = scope(actor);
    const id = parse(uuid, raw);
    const { reason } = parse(releaseSchema, body);
    return this.db.$transaction(async (tx) => {
      const rows = await tx.$queryRaw<{ email: string | null }[]>`
        SELECT email FROM "StoreAccount"
         WHERE id=${id}::uuid AND "tenantId"=${where.tenantId}
           AND "branchId"=${where.branchId} AND "phoneKey" IS NOT NULL
         FOR UPDATE`;
      if (!rows.length) throw new NotFoundException();
      await tx.storeAccount.update({
        where: { id, ...where },
        data: {
          phone: null,
          phoneKey: null,
          // Sin correo no hay otro medio de acceso. Se inutiliza la clave y
          // se desvincula el perfil sin reasignar el historial ni el consentimiento.
          // El marcador único satisface store_account_has_identifier y no es un correo.
          ...(rows[0].email === null
            ? {
                email: "!released:" + randomUUID(),
                name: "Cuenta desvinculada",
                passwordHash: randomUUID(),
                customerId: null,
                emailVerifiedAt: null,
                lastLoginAt: null,
                lockedUntil: null,
                failedAttempts: 0,
              }
            : {}),
        },
      });
      await tx.storeAccountSession.deleteMany({
        where: { accountId: id, ...where },
      });
      await tx.storeAccountToken.deleteMany({
        where: { accountId: id, ...where },
      });
      await audit(tx, actor, "release_phone", "store_account", id, undefined, {
        reason,
      });
      return { id, released: true };
    });
  }
}
