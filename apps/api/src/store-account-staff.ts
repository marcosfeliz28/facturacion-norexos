import {
  Body,
  Controller,
  Get,
  Inject,
  NotFoundException,
  Param,
  Post,
  Query,
} from "@nestjs/common";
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
import { loyaltyTenantId } from "./loyalty";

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

const releaseSchema = z
  .object({
    reason: z
      .string()
      .trim()
      .max(500)
      .refine(
        (v) => (v.match(/\p{L}/gu) ?? []).length >= 10,
        "Explica el motivo con al menos diez letras.",
      ),
  })
  .strict();

// Mismos permisos que la administración de usuarios en admin.ts. No hay
// sesión de tienda ni rutas públicas para buscar o desvincular un número.
@Controller("store-accounts")
export class StoreAccountStaffController {
  constructor(@Inject(Database) private db: Database) {}

  @Get()
  @Permit("*")
  @RequireTerminal()
  async lookup(@CurrentUser() actor: Actor, @Query("last4") raw: unknown) {
    const where = scope(actor);
    const last4 = parse(z.string().regex(/^\d{4}$/), raw);
    const items = await this.db.storeAccount.findMany({
      where: { ...where, phoneKey: { endsWith: last4 } },
      select: { id: true, createdAt: true },
      orderBy: [{ createdAt: "desc" }, { id: "asc" }],
      take: 25,
    });
    return { items: items.map((item) => ({ ...item, last4 })) };
  }

  @Post(":id/release-phone")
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
          // store_account_has_identifier exige un identificador. Sin correo
          // previo se reserva un valor único imposible de validar como email.
          email: rows[0].email ?? "!released:" + id,
        },
      });
      await tx.storeAccountSession.deleteMany({
        where: { accountId: id, ...where },
      });
      await tx.storeAccountToken.deleteMany({
        where: { accountId: id, ...where },
      });
      // Nunca copiar la cuenta ni los dígitos escritos en el motivo.
      await audit(tx, actor, "release_phone", "store_account", id, undefined, {
        reason: reason.replace(/\p{N}+/gu, "•••"),
      });
      return { id, released: true };
    });
  }
}
