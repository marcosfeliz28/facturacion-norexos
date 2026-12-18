import {
  Body,
  CanActivate,
  Controller,
  Delete,
  ExecutionContext,
  Get,
  HttpCode,
  HttpException,
  Inject,
  Injectable,
  NotFoundException,
  Post,
  Req,
  UnauthorizedException,
  UseGuards,
} from "@nestjs/common";
import type { Request, Response } from "express";
import { randomBytes } from "node:crypto";
import { LOYALTY_DISCOUNT_PERCENT, z } from "@fitstore/shared";
import { Database, Public, bad, parse } from "./common";
import { compare, hash } from "./password-hash";
import { clientIp, ValidatedRateLimitStore } from "./rate-limit";
import { applyPublicCors } from "./public-catalog";
import { limitKey, parseOrigins } from "./public-catalog-core";
import { deliverAccountMail } from "./mailer";
import {
  accountsPhoneMode,
  loyaltyBranchId,
  loyaltyContextFor,
  loyaltyEnabled,
  storeAccountsEnabled,
  loyaltyTenantId,
} from "./loyalty";
import {
  LOCK_MS,
  MAX_FAILED_LOGINS,
  RESET_TTL_MS,
  SESSION_TTL_MS,
  VERIFY_TTL_MS,
  emailKey,
  hashToken,
  isEmail,
  newToken,
  normalizeEmail,
  passwordProblem,
  phoneKey,
  rdPhoneKey,
} from "./store-account-core";

// Cuentas de la tienda en línea (pedido de Marcos, 30-nov-2026). Rutas públicas
// (excepción a seguridad-20 punto 3, ver docs/auditoria/TIENDA_PUBLICA_EXCEPCION.md)
// y apagadas por completo (404) si ambas funciones se desactivan.
//
// Privacidad y seguridad:
//  - Ningún correo, contraseña ni token se escribe en logs ni en la bitácora.
//  - Los tokens y las sesiones se guardan solo como huella SHA-256.
//  - Registro y recuperación contestan siempre lo mismo exista o no el correo.
//  - Tope de intentos por IP y por correo, y bloqueo de la cuenta tras 5 fallos.
//  - La sesión es un token Bearer propio, no una cookie: no sirve en rutas de
//    personal y no hay CSRF.

const GENERIC_SENT =
  "Si el correo es válido, te enviamos un mensaje. Revisa tu bandeja de entrada.";
const LOGIN_FAILED = "Correo o contraseña incorrectos.";
const PHONE_SENT =
  "Si el número es nuevo, tu cuenta quedó creada. Entra con tu teléfono y tu contraseña.";
const PHONE_LOGIN_FAILED = "Teléfono o contraseña incorrectos.";
const PHONE_INVALID =
  "Escribe un teléfono de República Dominicana (809, 829 o 849) con sus 10 dígitos.";
const TOO_MANY = "Demasiados intentos. Espera unos minutos.";

const minute = () => new ValidatedRateLimitStore({ windowMs: 60_000 });
const hour = () => new ValidatedRateLimitStore({ windowMs: 3_600_000 });
const quarter = () => new ValidatedRateLimitStore({ windowMs: 900_000 });
/** Cubos de tasa en memoria (por proceso). Solo para pruebas: `resetAccountLimits`. */
let limits = makeLimits();
function makeLimits() {
  return {
    anyIp: minute(),
    registerIp: minute(),
    registerEmail: hour(),
    loginIp: minute(),
    loginEmail: quarter(),
    registerPhone: hour(),
    loginPhone: quarter(),
    forgotIp: minute(),
    forgotEmail: hour(),
    tokenIp: minute(),
    meIp: minute(),
  };
}
export const resetAccountLimits = () => {
  limits = makeLimits();
};
const tooMany = (): never => {
  throw new HttpException(TOO_MANY, 429);
};
const hit = (
  store: ValidatedRateLimitStore,
  scope: string,
  key: string,
  max: number,
) => {
  if (store.exceeds(scope, [key], max)) tooMany();
};

let decoy: Promise<string> | null = null;
/** Hash falso para que un correo desconocido tarde lo mismo que uno conocido. */
const decoyHash = () =>
  (decoy ??= hash("decoy-" + randomBytes(16).toString("hex"), 12));

const storeUrl = () =>
  (
    process.env.STORE_PUBLIC_URL?.trim() ||
    parseOrigins(process.env.PUBLIC_CATALOG_ORIGINS)[0] ||
    ""
  ).replace(/\/+$/, "");

/** Compuerta de las rutas públicas de cuentas: apagadas, CORS propio y tope por IP. */
@Injectable()
export class StoreAccountsGuard implements CanActivate {
  canActivate(context: ExecutionContext) {
    const http = context.switchToHttp();
    const req = http.getRequest<Request>();
    // Apagado: la ruta no existe (ni CORS ni tasa), como antes de este cambio.
    if (!storeAccountsEnabled()) throw new NotFoundException();
    applyPublicCors(req, http.getResponse<Response>());
    hit(limits.anyIp, "accounts-any", limitKey(clientIp(req)), 300);
    return true;
  }
}

const registerSchema = z.object({
  name: z.string().trim().min(2, "Escribe tu nombre.").max(80),
  email: z.string().max(254).optional(),
  password: z.string().max(200),
  phone: z.string().trim().max(30).optional(),
});
const loginSchema = z.object({
  email: z.string().max(254).optional(),
  phone: z.string().max(30).optional(),
  password: z.string().max(200),
});
const emailOnly = z.object({ email: z.string().max(254) });
/** Verificar y recuperar son por correo: con ACCOUNTS_LOGIN_MODE=phone no existen (404). */
const emailFlowOnly = () => {
  if (accountsPhoneMode()) throw new NotFoundException();
};
const tokenOnly = z.object({ token: z.string().min(20).max(200) });
const resetSchema = z.object({
  token: z.string().min(20).max(200),
  password: z.string().max(200),
});
const deleteSchema = z.object({ password: z.string().max(200) });

@Controller("public/accounts")
@UseGuards(StoreAccountsGuard)
export class StoreAccountsController {
  constructor(@Inject(Database) private readonly db: Database) {}

  private async sendToken(
    accountId: string,
    email: string,
    purpose: "verify" | "reset",
  ) {
    const ttl = purpose === "verify" ? VERIFY_TTL_MS : RESET_TTL_MS;
    const { token, hash: tokenHash } = newToken();
    // Un solo enlace vigente por propósito: el anterior deja de servir.
    await this.db.storeAccountToken.deleteMany({
      where: { accountId, purpose, usedAt: null },
    });
    await this.db.storeAccountToken.create({
      data: {
        tenantId: loyaltyTenantId(),
        branchId: loyaltyBranchId(),
        accountId,
        purpose,
        tokenHash,
        expiresAt: new Date(Date.now() + ttl),
      },
    });
    const fragment = purpose === "verify" ? "verificar" : "recuperar";
    const link = `${storeUrl()}/mi-espacio#${fragment}=${token}`;
    await deliverAccountMail({
      kind: purpose,
      to: email,
      subject:
        purpose === "verify"
          ? "Confirma tu correo en MACGEN"
          : "Recupera tu contraseña de MACGEN",
      text:
        purpose === "verify"
          ? `Para activar tu cuenta abre este enlace (vale 24 horas, un solo uso):\n${link}\n\nSi no fuiste tú, ignora este mensaje.`
          : `Para elegir una contraseña nueva abre este enlace (vale 1 hora, un solo uso):\n${link}\n\nSi no fuiste tú, ignora este mensaje: tu contraseña no cambia.`,
    });
  }

  @Public()
  @Post("register")
  @HttpCode(202)
  async register(@Body() body: unknown, @Req() req: Request) {
    const ip = limitKey(clientIp(req));
    hit(limits.registerIp, "accounts-register", ip, 5);
    const data = parse(registerSchema, body);
    if (accountsPhoneMode()) return this.registerByPhone(data);
    const email = normalizeEmail(data.email);
    if (!isEmail(email)) bad("Escribe un correo válido.");
    const problem = passwordProblem(data.password, email);
    if (problem) bad(problem);
    const wanted = data.phone ? phoneKey(data.phone) : null;
    if (data.phone && !wanted) bad("Escribe el teléfono con sus 10 dígitos.");
    hit(limits.registerEmail, "accounts-register-email", emailKey(email), 3);
    // Mismo trabajo (y mismo tiempo) exista o no el correo.
    const passwordHash = await hash(data.password, 12);
    const tenantId = loyaltyTenantId();
    const existing = await this.db.storeAccount.findUnique({
      where: { tenantId_email: { tenantId, email } },
      select: { id: true, emailVerifiedAt: true },
    });
    // phoneKey es único: si otra cuenta ya lo tiene, esta guarda el teléfono sin llave.
    const taken = wanted
      ? await this.db.storeAccount.findFirst({
          where: {
            tenantId,
            phoneKey: wanted,
            ...(existing ? { id: { not: existing.id } } : {}),
          },
          select: { id: true },
        })
      : null;
    const key = taken ? null : wanted;
    if (!existing) {
      try {
        const account = await this.db.storeAccount.create({
          data: {
            tenantId,
            branchId: loyaltyBranchId(),
            email,
            name: data.name,
            phone: data.phone || null,
            phoneKey: key,
            passwordHash,
          },
        });
        await this.sendToken(account.id, email, "verify");
        await this.db.auditLog.create({
          data: {
            userId: "store-account:" + account.id,
            action: "store_account_created",
            entity: "store_account",
            entityId: account.id,
            branchId: loyaltyBranchId(),
          },
        });
      } catch (e: any) {
        // Dos registros a la vez con el mismo correo: gana uno; el otro calla.
        if (e?.code !== "P2002") throw e;
      }
    } else if (!existing.emailVerifiedAt) {
      // Cuenta sin verificar: manda lo que se envió ahora (clave, nombre y
      // teléfono). Si no, alguien podría registrar el correo de otra persona
      // con su propia clave y quedarse con la cuenta cuando ella verifique.
      await this.db.storeAccount.update({
        where: { id: existing.id },
        data: {
          passwordHash,
          name: data.name,
          phone: data.phone || null,
          phoneKey: key,
          failedAttempts: 0,
          lockedUntil: null,
        },
      });
      await this.sendToken(existing.id, email, "verify");
    } else {
      await deliverAccountMail({
        kind: "already_registered",
        to: email,
        subject: "Ya tienes una cuenta en MACGEN",
        text: "Alguien intentó crear una cuenta con este correo, pero ya existe. Si fuiste tú, entra con tu contraseña o usa «Olvidé mi contraseña». Si no, ignora este mensaje.",
      });
    }
    return { ok: true, message: GENERIC_SENT };
  }

  /** Registro por teléfono: sin correo, sin verificación; contesta lo mismo exista o no el número. */
  private async registerByPhone(data: z.infer<typeof registerSchema>) {
    const key = rdPhoneKey(data.phone);
    if (!key) bad(PHONE_INVALID);
    const problem = passwordProblem(data.password);
    if (problem) bad(problem);
    hit(limits.registerPhone, "accounts-register-phone", emailKey("phone:" + key), 3);
    const passwordHash = await hash(data.password, 12);
    const tenantId = loyaltyTenantId();
    const existing = await this.db.storeAccount.findUnique({
      where: { tenantId_phoneKey: { tenantId, phoneKey: key! } },
      select: { id: true },
    });
    if (!existing) {
      try {
        const account = await this.db.storeAccount.create({
          data: {
            tenantId,
            branchId: loyaltyBranchId(),
            name: data.name,
            phone: data.phone!,
            phoneKey: key,
            passwordHash,
          },
        });
        await this.db.auditLog.create({
          data: {
            userId: "store-account:" + account.id,
            action: "store_account_created",
            entity: "store_account",
            entityId: account.id,
            branchId: loyaltyBranchId(),
          },
        });
      } catch (e: any) {
        // Dos registros a la vez con el mismo número: gana uno; el otro calla.
        if (e?.code !== "P2002") throw e;
      }
    }
    return { ok: true, message: PHONE_SENT };
  }

  @Public()
  @Post("verify")
  @HttpCode(200)
  async verify(@Body() body: unknown, @Req() req: Request) {
    emailFlowOnly();
    hit(limits.tokenIp, "accounts-token", limitKey(clientIp(req)), 20);
    const { token } = parse(tokenOnly, body);
    const tokenHash = hashToken(token);
    await this.db.$transaction(async (tx) => {
      // Un solo uso: el que marca usedAt primero gana.
      const claimed = await tx.storeAccountToken.updateMany({
        where: {
          tokenHash,
          purpose: "verify",
          usedAt: null,
          expiresAt: { gt: new Date() },
        },
        data: { usedAt: new Date() },
      });
      if (claimed.count !== 1) bad("El enlace no es válido o ya venció.");
      const row = await tx.storeAccountToken.findUniqueOrThrow({
        where: { tokenHash },
        include: { account: true },
      });
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${"store-link:" + row.account.branchId}))`;
      const account = row.account;
      if (!account.email) bad("El enlace no es válido o ya venció.");
      let customerId = account.customerId;
      let linkedBy = "existing";
      if (!customerId) {
        const linked = await linkCustomer(tx, account as any);
        customerId = linked.id;
        linkedBy = linked.by;
        // El teléfono no vincula solo: si hay UN cliente del POS con ese
        // teléfono, queda una marca para que gerencia confirme (o no) que es
        // la misma persona. Ver docs/operacion/FIDELIDAD_CUENTAS.md.
        if (linked.phoneCandidate)
          await tx.auditLog.create({
            data: {
              userId: "store-account:" + account.id,
              action: "store_account_phone_match_pending",
              entity: "store_account",
              entityId: account.id,
              after: {
                accountId: account.id,
                candidateCustomerId: linked.phoneCandidate,
                newCustomerId: linked.id,
              },
              branchId: account.branchId,
            },
          });
      }
      await tx.storeAccount.update({
        where: { id: account.id },
        data: {
          emailVerifiedAt: account.emailVerifiedAt ?? new Date(),
          customerId,
        },
      });
      await tx.auditLog.create({
        data: {
          userId: "store-account:" + account.id,
          action: "store_account_verified",
          entity: "customer",
          entityId: customerId,
          after: { accountId: account.id, linkedBy },
          branchId: account.branchId,
        },
      });
    });
    return { ok: true };
  }

  @Public()
  @Post("login")
  @HttpCode(200)
  async login(@Body() body: unknown, @Req() req: Request) {
    hit(limits.loginIp, "accounts-login", limitKey(clientIp(req)), 10);
    const data = parse(loginSchema, body);
    const byPhone = accountsPhoneMode();
    const email = normalizeEmail(data.email);
    const pKey = byPhone ? rdPhoneKey(data.phone) : null;
    // El mismo cupo para correos/números que existen y que no: no delata cuentas.
    hit(
      byPhone ? limits.loginPhone : limits.loginEmail,
      byPhone ? "accounts-login-phone" : "accounts-login-email",
      emailKey(byPhone ? "phone:" + (pKey ?? String(data.phone ?? "")) : email),
      10,
    );
    const tenantId = loyaltyTenantId();
    const account = byPhone
      ? pKey
        ? await this.db.storeAccount.findUnique({
            where: { tenantId_phoneKey: { tenantId, phoneKey: pKey } },
          })
        : null
      : isEmail(email)
        ? await this.db.storeAccount.findUnique({
            where: { tenantId_email: { tenantId, email } },
          })
        : null;
    const matches = await compare(
      String(data.password),
      account?.passwordHash ?? (await decoyHash()),
    );
    const locked = !!account?.lockedUntil && account.lockedUntil > new Date();
    if (!account || locked || !matches) {
      if (account && !locked) {
        const failed = account.failedAttempts + 1;
        await this.db.storeAccount.update({
          where: { id: account.id },
          data:
            failed >= MAX_FAILED_LOGINS
              ? {
                  failedAttempts: 0,
                  lockedUntil: new Date(Date.now() + LOCK_MS),
                }
              : { failedAttempts: failed },
        });
      }
      throw new UnauthorizedException(
        byPhone ? PHONE_LOGIN_FAILED : LOGIN_FAILED,
      );
    }
    if (account.email && !account.emailVerifiedAt)
      throw new HttpException(
        "Confirma tu correo antes de entrar: revisa tu bandeja.",
        403,
      );
    const { token, hash: tokenHash } = newToken();
    const expiresAt = new Date(Date.now() + SESSION_TTL_MS);
    await this.db.$transaction([
      this.db.storeAccount.update({
        where: { id: account.id },
        data: { failedAttempts: 0, lockedUntil: null, lastLoginAt: new Date() },
      }),
      this.db.storeAccountSession.create({
        data: {
          tenantId: account.tenantId,
          branchId: account.branchId,
          accountId: account.id,
          tokenHash,
          expiresAt,
        },
      }),
    ]);
    return { token, expiresAt: expiresAt.toISOString() };
  }

  private async session(req: Request) {
    hit(limits.meIp, "accounts-me", limitKey(clientIp(req)), 120);
    const raw = String(req.headers.authorization ?? "");
    const token = /^Bearer (\S{20,200})$/.exec(raw)?.[1];
    if (!token) throw new UnauthorizedException();
    const row = await this.db.storeAccountSession.findUnique({
      where: { tokenHash: hashToken(token) },
      include: { account: true },
    });
    if (!row || row.expiresAt <= new Date()) throw new UnauthorizedException();
    if (Date.now() - row.lastUsedAt.getTime() > 3_600_000)
      await this.db.storeAccountSession.update({
        where: { id: row.id },
        data: { lastUsedAt: new Date() },
      });
    return row;
  }

  @Public()
  @Get("me")
  async me(@Req() req: Request) {
    const { account } = await this.session(req);
    if (!loyaltyEnabled()) {
      return { name: account.name, email: account.email ?? null, emailVerified: !!account.emailVerifiedAt, loyalty: null };
    }
    const progress = account.customerId
      ? await loyaltyContextFor(this.db, account.customerId, account.branchId)
      : null;
    return {
      name: account.name,
      email: account.email ?? null,
      emailVerified: !!account.emailVerifiedAt,
      loyalty: {
        counted: progress?.counted ?? 0,
        required: progress?.required ?? 5,
        remaining: progress?.remaining ?? 5,
        eligible: progress?.eligible ?? false,
        percent: LOYALTY_DISCOUNT_PERCENT,
      },
    };
  }

  @Public()
  @Post("logout")
  @HttpCode(200)
  async logout(@Req() req: Request) {
    const { id } = await this.session(req);
    await this.db.storeAccountSession.deleteMany({ where: { id } });
    return { ok: true };
  }

  @Public()
  @Post("forgot")
  @HttpCode(202)
  async forgot(@Body() body: unknown, @Req() req: Request) {
    emailFlowOnly();
    hit(limits.forgotIp, "accounts-forgot", limitKey(clientIp(req)), 5);
    const email = normalizeEmail(parse(emailOnly, body).email);
    hit(limits.forgotEmail, "accounts-forgot-email", emailKey(email), 3);
    if (isEmail(email)) {
      const account = await this.db.storeAccount.findUnique({
        where: { tenantId_email: { tenantId: loyaltyTenantId(), email } },
        select: { id: true, emailVerifiedAt: true },
      });
      if (account?.emailVerifiedAt)
        await this.sendToken(account.id, email, "reset");
    }
    return { ok: true, message: GENERIC_SENT };
  }

  @Public()
  @Post("reset")
  @HttpCode(200)
  async reset(@Body() body: unknown, @Req() req: Request) {
    emailFlowOnly();
    hit(limits.tokenIp, "accounts-token", limitKey(clientIp(req)), 20);
    const data = parse(resetSchema, body);
    const tokenHash = hashToken(data.token);
    const current = await this.db.storeAccountToken.findUnique({
      where: { tokenHash },
      include: { account: { select: { email: true } } },
    });
    if (
      !current ||
      current.purpose !== "reset" ||
      current.usedAt ||
      current.expiresAt <= new Date()
    )
      bad("El enlace no es válido o ya venció.");
    const problem = passwordProblem(data.password, current!.account.email ?? "");
    if (problem) bad(problem);
    const passwordHash = await hash(data.password, 12);
    await this.db.$transaction(async (tx) => {
      const claimed = await tx.storeAccountToken.updateMany({
        where: {
          tokenHash,
          purpose: "reset",
          usedAt: null,
          // También aquí: el hash de la clave tarda y el enlace pudo vencer.
          expiresAt: { gt: new Date() },
        },
        data: { usedAt: new Date() },
      });
      if (claimed.count !== 1) bad("El enlace no es válido o ya venció.");
      await tx.storeAccount.update({
        where: { id: current!.accountId },
        data: { passwordHash, failedAttempts: 0, lockedUntil: null },
      });
      // Cambiar la contraseña cierra todas las sesiones abiertas.
      await tx.storeAccountSession.deleteMany({
        where: { accountId: current!.accountId },
      });
      await tx.auditLog.create({
        data: {
          userId: "store-account:" + current!.accountId,
          action: "store_account_password_reset",
          entity: "store_account",
          entityId: current!.accountId,
          branchId: current!.branchId,
        },
      });
    });
    return { ok: true };
  }

  /** Derecho de supresión: la persona borra su cuenta (el cliente del POS queda). */
  @Public()
  @Delete("me")
  @HttpCode(200)
  async remove(@Body() body: unknown, @Req() req: Request) {
    const { account } = await this.session(req);
    const { password } = parse(deleteSchema, body);
    if (!(await compare(password, account.passwordHash)))
      throw new UnauthorizedException(
        account.email ? LOGIN_FAILED : PHONE_LOGIN_FAILED,
      );
    await this.db.$transaction([
      this.db.storeAccount.delete({ where: { id: account.id } }),
      this.db.auditLog.create({
        data: {
          userId: "store-account:" + account.id,
          action: "store_account_deleted",
          entity: "store_account",
          entityId: account.id,
          branchId: account.branchId,
        },
      }),
    ]);
    return { ok: true };
  }
}

/**
 * Vincula la cuenta a un cliente del POS. Solo después de verificar el correo:
 *  1. cliente activo con el MISMO correo (la persona lo demostró) y sin cuenta;
 *  2. con cero o varias coincidencias, se crea un cliente nuevo.
 * El teléfono NO vincula: no se puede verificar y quien conozca el número de
 * otra persona se quedaría con su historial y su beneficio. Si hay exactamente
 * un cliente activo, sin cuenta y sin otro correo con ese teléfono, se devuelve
 * como `phoneCandidate` para dejar la marca pendiente de gerencia.
 */
async function linkCustomer(
  tx: any,
  account: {
    id: string;
    branchId: string;
    name: string;
    email: string;
    phone: string | null;
    phoneKey: string | null;
  },
): Promise<{ id: string; by: string; phoneCandidate?: string }> {
  const byEmail: { id: string }[] = await tx.$queryRaw`
    SELECT c.id FROM "Customer" c
     WHERE c."branchId" = ${account.branchId} AND c.active AND c."anonymizedAt" IS NULL
       AND lower(btrim(c.email)) = ${account.email}
       AND NOT EXISTS (SELECT 1 FROM "StoreAccount" a WHERE a."customerId" = c.id)`;
  if (byEmail.length === 1) return { id: byEmail[0].id, by: "email" };
  let phoneCandidate: string | undefined;
  if (byEmail.length === 0 && account.phoneKey) {
    const byPhone: { id: string }[] = await tx.$queryRaw`
      SELECT c.id FROM "Customer" c
       WHERE c."branchId" = ${account.branchId} AND c.active AND c."anonymizedAt" IS NULL
         AND right(regexp_replace(coalesce(c.phone, ''), '\\D', '', 'g'), 10) = ${account.phoneKey}
         AND coalesce(btrim(c.email), '') IN ('', ${account.email})
         AND NOT EXISTS (SELECT 1 FROM "StoreAccount" a WHERE a."customerId" = c.id)`;
    if (byPhone.length === 1) phoneCandidate = byPhone[0].id;
  }
  const created = await tx.customer.create({
    data: {
      name: account.name,
      phone: account.phone,
      email: account.email,
      branchId: account.branchId,
    },
  });
  return { id: created.id, by: "new", phoneCandidate };
}
