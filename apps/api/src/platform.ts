import { Body, Controller, Get, HttpException, Inject, Logger, Param, Post, Req } from "@nestjs/common";
import { hash } from "bcryptjs";
import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import type { Request } from "express";
import { z } from "@fitstore/shared";
import { BILLING_PLANS } from "./billing-plans";
import { Public, parse } from "./common";
import { clientIp, RequestRateLimitService } from "./rate-limit";
import { createTenantWithOwner, invitationDigest, RegistrationService, TRIAL_DAYS } from "./registration";
import { consumeTotp, issueSession, totpConfig, verifySession } from "./platform-totp";
import { effectiveTenantStatus, tenantDueAt } from "./tenant-lifecycle";

const DAY = 86400000;
const plans = Object.keys(BILLING_PLANS) as [keyof typeof BILLING_PLANS, ...(keyof typeof BILLING_PLANS)[]];
const slugParam = z.string().trim().toLowerCase().regex(/^[a-z0-9][a-z0-9-]{1,62}$/);
// INV-01/INV-02: quien opera se identifica (la credencial es compartida) y el
// acuerdo de servicio en papel queda con versión, fecha y referencia verificable.
const operadora = z.string().trim().min(2).max(80);
const paperAgreement = z.object({
  version: z.string().trim().regex(/^[A-Za-z0-9._-]{1,40}$/),
  fecha: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  referencia: z.string().trim().min(3).max(120),
}).strict();
const invitationAction = z.object({ operadora, acuerdo: paperAgreement.optional() }).strict();
const invitedTenant = z.object({
  businessName: z.string().trim().min(2).max(120),
  companyCode: z.string().trim().toLowerCase().regex(/^[a-z0-9][a-z0-9-]{1,62}$/),
  businessType: z.enum(["general", "retail", "beauty", "fitness", "services"]),
  plan: z.enum(plans),
  trialDays: z.number().int().min(1).max(365).default(TRIAL_DAYS),
  adminName: z.string().trim().min(2).max(120),
  adminEmail: z.string().trim().email().max(254),
  operadora,
  acuerdo: paperAgreement,
}).strict();

// H5: prorrogar la prueba o fijar el plan sin tocar la base, con bitácora.
const planUpdate = z.object({
  operadora,
  motivo: z.string().trim().min(3).max(300),
  plan: z.enum(plans).optional(),
  prorrogarDias: z.number().int().min(1).max(365).optional(),
}).strict().refine(v => v.plan !== undefined || v.prorrogarDias !== undefined, "Indica el plan o los días de prórroga.");

/** Ciclo de vida durable de la invitación en la bitácora de la empresa (sin el token). */
const invitationEvent = (db: any, tenantId: string, action: string, req: Request, after: object) =>
  db.auditLog.create({ data: {
    tenantId, userId: "platform", action, entity: "invitation", entityId: tenantId, ip: clientIp(req), after,
  } });
const paperVersion = (acuerdo: z.infer<typeof paperAgreement>) => `papel:${acuerdo.version}`;

const sha256Hex = (value: string | undefined) => {
  const hex = value?.trim().toLowerCase();
  return hex && /^[a-f0-9]{64}$/.test(hex) ? hex : null;
};

const audit = new Logger("PlatformAuth");
/** Bitácora del segundo factor: solo evento, IP y motivo; nunca códigos, sesiones ni credenciales. */
const auditSecondFactor = (event: "session_opened" | "code_accepted" | "failed", req: Request, reason?: string) =>
  (event === "failed" ? audit.warn : audit.log).call(
    audit, `platform.2fa.${event} ip=${clientIp(req)}${reason ? ` reason=${reason}` : ""}`);
const authorized = new WeakSet<object>();

function check(req: Request, limits: RequestRateLimitService, mode: "route" | "open-session") {
  const expected = sha256Hex(process.env.PLATFORM_ADMIN_TOKEN_SHA256);
  const second = totpConfig();
  if (process.env.PRODUCT_TENANCY !== "required" || !expected || second.mode === "unavailable")
    throw new HttpException("No disponible.", 404);
  if (mode === "open-session" && second.mode !== "on") throw new HttpException("No disponible.", 404);
  if (mode === "route" && authorized.has(req)) return { digest: "", second };
  const accepted = [expected, sha256Hex(process.env.PLATFORM_ADMIN_TOKEN_SHA256_NEXT)].filter((hex): hex is string => !!hex);
  const ip = clientIp(req);
  if (limits.limited("platform-auth-fail", [ip], 5)) throw new HttpException("Demasiados intentos. Espera un minuto.", 429);
  const token = /^Platform (\S{64,512})$/.exec(req.headers.authorization ?? "")?.[1];
  const given = createHash("sha256").update(token ?? "").digest();
  // Compara contra todas, sin cortar en la primera, para no delatar cuál coincide.
  const matches = accepted.map(hex => timingSafeEqual(given, Buffer.from(hex, "hex")));
  const fail = (reason: string): never => {
    // Credencial y segundo factor comparten contador de fallos y respuesta: no se distingue cuál falló.
    limits.assert("platform-auth-fail", [ip], 5);
    if (second.mode === "on") auditSecondFactor("failed", req, reason);
    throw new HttpException("No autorizado.", 401);
  };
  if (!token || !matches.includes(true)) return fail("credential");
  const digest = given.toString("hex");
  if (second.mode === "on") {
    const header = (name: string) => {
      const value = req.headers[name];
      return typeof value === "string" ? value.trim() : "";
    };
    const session = mode === "route" ? header("x-platform-session") : "";
    if (session) {
      if (!verifySession(second.secret, digest, session)) return fail("session");
    } else if (!consumeTotp(second.secret, header("x-platform-totp"))) {
      return fail("code");
    } else if (mode === "route") auditSecondFactor("code_accepted", req);
  }
  if (mode === "route") authorized.add(req);
  return { digest, second };
}

/**
 * Sin PLATFORM_ADMIN_TOKEN_SHA256 válido, las rutas del operador no existen (404).
 * PLA-01: PLATFORM_ADMIN_TOKEN_SHA256_NEXT (opcional) también vale, para rotar
 * la credencial sin corte: se publica la nueva, se cambia el cliente y luego
 * se mueve a la principal y se borra la vieja.
 * Segundo factor: con PLATFORM_TOTP_SECRET exige además un código TOTP de un
 * solo uso (cabecera x-platform-totp) o una sesión canjeada con él
 * (x-platform-session, ver openPlatformSession). Con PLATFORM_REQUIRE_TOTP=true
 * y sin secreto válido, el panel queda apagado (404).
 */
export function authorizePlatform(req: Request, limits: RequestRateLimitService) {
  check(req, limits, "route");
}

/** Canjea credencial + código TOTP (un solo uso) por una sesión corta para el panel web. */
export function openPlatformSession(req: Request, limits: RequestRateLimitService) {
  const { digest, second } = check(req, limits, "open-session");
  if (second.mode !== "on") throw new HttpException("No disponible.", 404);
  auditSecondFactor("session_opened", req);
  return issueSession(second.secret, digest);
}

/** Enlace de invitación; el token va en el fragmento: no llega a logs HTTP ni Referer. */
function invitationLink(req: Request, token: string) {
  const base = process.env.APP_PUBLIC_URL?.trim() || process.env.WEB_ORIGIN?.trim().split(",")[0]
    || `${req.protocol}://${req.get("host")}`;
  const url = new URL("/aceptar-invitacion", base);
  url.hash = `token=${token}`;
  return url.toString();
}

@Controller("platform")
export class PlatformController {
  constructor(
    @Inject(RegistrationService) private readonly registration: RegistrationService,
    @Inject(RequestRateLimitService) private readonly limits: RequestRateLimitService,
  ) {}

  private authorize(req: Request) { authorizePlatform(req, this.limits); }

  /** Canje de credencial + código por una sesión corta (solo con segundo factor activo). */
  @Public() @Post("session")
  openSession(@Req() req: Request) { return openPlatformSession(req, this.limits); }

  @Public() @Get("tenants")
  async list(@Req() req: Request) {
    this.authorize(req);
    const rows = await this.registration.db.tenant.findMany({
      select: { id: true, slug: true, name: true, plan: true, status: true, trialEndsAt: true, paidThroughAt: true, pastDueAt: true, createdAt: true },
      orderBy: { createdAt: "desc" },
    });
    // Estado de cobro calculado con el reloj, aunque el trabajador no haya corrido.
    return rows.map(({ pastDueAt, paidThroughAt, ...row }) => ({
      ...row, paidUntil: paidThroughAt, status: effectiveTenantStatus({ ...row, paidThroughAt, pastDueAt }),
    }));
  }

  @Public() @Post("tenants")
  async create(@Body() body: unknown, @Req() req: Request) {
    this.authorize(req);
    const input = parse(invitedTenant, body);
    const email = input.adminEmail.toLowerCase();
    const token = randomBytes(32).toString("hex");
    // Clave y PIN aleatorios descartados: nadie los conoce hasta aceptar la invitación.
    const unusable = await hash(randomBytes(32).toString("hex"), 12);
    try {
      // Piloto con acuerdo en papel: la versión queda en la empresa y la
      // dueña confirma al aceptar la invitación (fecha de aceptación).
      const expiresAt = new Date(Date.now() + 7 * DAY);
      const tenant = await this.registration.db.$transaction(async tx => {
        const tenant = await createTenantWithOwner(tx, {
          slug: input.companyCode, name: input.businessName, businessType: input.businessType,
          plan: input.plan, status: "trial", trialEndsAt: new Date(Date.now() + input.trialDays * DAY),
          termsVersion: paperVersion(input.acuerdo), privacyVersion: paperVersion(input.acuerdo),
        }, {
          name: input.adminName, email, passwordHash: unusable, pinHash: unusable,
          verificationHash: invitationDigest(token), verificationExpiresAt: expiresAt,
        });
        await invitationEvent(tx, tenant.id, "invitation.created", req,
          { operadora: input.operadora, acuerdo: input.acuerdo, expiresAt });
        return tenant;
      });
      return { id: tenant.id, slug: tenant.slug, plan: tenant.plan, status: tenant.status, trialEndsAt: tenant.trialEndsAt, invitationUrl: invitationLink(req, token) };
    } catch (error: any) {
      if (error?.code === "P2002") throw new HttpException("Este código de empresa ya está ocupado.", 409);
      throw error;
    }
  }

  /** Solo conteos y montos: ningún dato de negocio de las empresas. */
  @Public() @Get("summary")
  async summary(@Req() req: Request) {
    this.authorize(req);
    const now = new Date();
    const rows = await this.registration.db.tenant.findMany({
      select: { status: true, trialEndsAt: true, paidThroughAt: true, pastDueAt: true },
    });
    // Cada tarjeta cuenta lo mismo que su filtro en «Mis clientes»: un estado
    // por empresa; «Por vencer» se superpone (pruebas o al día a ≤ 7 días).
    const out = { total: rows.length, alDia: 0, enPrueba: 0, porVencer: 0, atrasados: 0, suspendidos: 0 };
    for (const tenant of rows) {
      const status = effectiveTenantStatus(tenant, now);
      if (status === "suspended") out.suspendidos++;
      else if (status === "past_due") out.atrasados++;
      else if (status === "trial") out.enPrueba++;
      else out.alDia++;
      if ((status === "trial" || status === "active") &&
        (tenantDueAt({ ...tenant, status })?.getTime() ?? Infinity) - now.getTime() <= 7 * DAY) out.porVencer++;
    }
    // Mes calendario de la operadora (República Dominicana, UTC-4 sin horario de verano).
    // Planes (las anulaciones restan en el mes en que se anulan) y paquetes IA.
    const [income] = await this.registration.db.$queryRaw<{ month: string; payments: string; packs: string }[]>`
      WITH start AS (SELECT (date_trunc('month', now() AT TIME ZONE 'America/Santo_Domingo')
        AT TIME ZONE 'America/Santo_Domingo' AT TIME ZONE 'UTC') AS at)
      SELECT to_char(now() AT TIME ZONE 'America/Santo_Domingo', 'YYYY-MM') AS month,
        (SELECT coalesce(sum(CASE WHEN "voidsPaymentId" IS NULL THEN amount ELSE -amount END), 0)
          FROM "PlatformPayment", start WHERE "createdAt" >= start.at)::text AS payments,
        (SELECT coalesce(sum("priceDop"), 0) FROM "AiPackCredit", start WHERE "createdAt" >= start.at)::text AS packs`;
    const monthPayments = Number(income.payments), monthAiPacks = Number(income.packs);
    return {
      ...out, month: income.month, monthPayments, monthAiPacks,
      monthIncome: Math.round((monthPayments + monthAiPacks) * 100) / 100,
    };
  }

  @Public() @Get("tenants/:slug")
  async detail(@Param("slug") rawSlug: string, @Req() req: Request) {
    this.authorize(req);
    const tenant = await this.registration.db.tenant.findUnique({
      where: { slug: parse(slugParam, rawSlug) },
      select: { id: true, slug: true, name: true, plan: true, status: true, businessType: true, trialEndsAt: true, paidThroughAt: true, pastDueAt: true, createdAt: true },
    });
    if (!tenant) throw new HttpException("Empresa no encontrada.", 404);
    // Dueña de la empresa: la primera cuenta admin (la del alta), para contacto de soporte.
    const owner = await this.registration.db.user.findFirst({
      where: { tenantId: tenant.id, role: { name: "admin" } }, orderBy: { createdAt: "asc" },
      select: { name: true, email: true, emailVerifiedAt: true, emailVerificationHash: true, emailVerificationExpiresAt: true },
    });
    const pending = !!owner && !owner.emailVerifiedAt && !!owner.emailVerificationHash?.startsWith("invite:");
    const { pastDueAt, paidThroughAt, ...row } = tenant;
    return {
      ...row, paidUntil: paidThroughAt, status: effectiveTenantStatus({ ...row, paidThroughAt, pastDueAt }),
      admin: owner && { name: owner.name, email: owner.email, invitationPending: pending, invitationExpiresAt: pending ? owner.emailVerificationExpiresAt : null },
    };
  }

  /** La administradora olvidó su clave: enlace de un solo uso (24 h) para
   * crear contraseña y PIN nuevos. La clave anterior deja de servir y se
   * cierran sus sesiones. Queda en la bitácora de la empresa. */
  @Public() @Post("tenants/:slug/password-reset")
  async passwordReset(@Param("slug") rawSlug: string, @Req() req: Request) {
    this.authorize(req);
    const code = parse(slugParam, rawSlug);
    const tenant = await this.registration.db.tenant.findUnique({ where: { slug: code }, select: { id: true } });
    if (!tenant) throw new HttpException("Empresa no encontrada.", 404);
    const owner = await this.registration.db.user.findFirst({
      where: { tenantId: tenant.id, role: { name: "admin" }, active: true }, orderBy: { createdAt: "asc" },
      select: { id: true, email: true },
    });
    if (!owner) throw new HttpException("La empresa no tiene una cuenta de administración activa.", 409);
    const token = randomBytes(32).toString("hex");
    const expiresAt = new Date(Date.now() + DAY);
    const operator = process.env.PLATFORM_OPERATOR_LABEL?.trim().slice(0, 100) || "operador-plataforma";
    await this.registration.db.$transaction([
      this.registration.db.user.update({ where: { id: owner.id }, data: {
        emailVerifiedAt: null, emailVerificationHash: invitationDigest(token), emailVerificationExpiresAt: expiresAt,
      } }),
      this.registration.db.refreshToken.deleteMany({ where: { userId: owner.id } }),
      this.registration.db.authSession.deleteMany({ where: { userId: owner.id } }),
      this.registration.db.auditLog.create({ data: {
        tenantId: tenant.id, userId: "plataforma", action: "platform_password_reset",
        entity: "user", entityId: owner.id, after: { email: owner.email, expiresAt: expiresAt.toISOString() },
      } }),
    ]);
    console.log(`[plataforma] enlace para restablecer clave: ${code} por ${operator}`);
    return { slug: code, email: owner.email, invitationUrl: invitationLink(req, token), expiresAt };
  }

  /** H5: prorroga la prueba (solo si nunca pagó) y/o fija el plan, en una transacción y con bitácora. */
  @Public() @Post("tenants/:slug/plan")
  async updatePlan(@Param("slug") rawSlug: string, @Body() body: unknown, @Req() req: Request) {
    this.authorize(req);
    const code = parse(slugParam, rawSlug);
    const input = parse(planUpdate, body);
    const result = await this.registration.db.$transaction(async tx => {
      const [tenant] = await tx.$queryRaw<{ id: string; plan: string; status: string; trialEndsAt: Date | null; paidThroughAt: Date | null; pastDueAt: Date | null; suspendedAt: Date | null }[]>`
        SELECT id, plan, status, "trialEndsAt", "paidThroughAt", "pastDueAt", "suspendedAt" FROM "Tenant" WHERE slug=${code} FOR UPDATE`;
      if (!tenant) throw new HttpException("Empresa no encontrada.", 404);
      const data: { plan?: string; status?: string; trialEndsAt?: Date; pastDueAt?: null; suspendedAt?: null } = {};
      if (input.plan !== undefined && input.plan !== tenant.plan) {
        const limits = BILLING_PLANS[input.plan];
        // Mismo candado que enforcePlanQuota: no se cuela un alta mientras se baja el plan.
        await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtext(${`plan:${tenant.id}`}))::text`;
        const [users, boxes, branches] = await Promise.all([
          tx.user.count({ where: { tenantId: tenant.id, active: true, role: { name: { not: "support" } } } }),
          tx.terminal.count({ where: { tenantId: tenant.id, approvedAt: { not: null }, revokedAt: null } }),
          tx.branch.count({ where: { tenantId: tenant.id, active: true } }),
        ]);
        if (users > limits.users) throw new HttpException(`La empresa tiene ${users} usuarios activos; el plan ${limits.label} permite ${limits.users}.`, 409);
        if (boxes > limits.boxes) throw new HttpException(`La empresa tiene ${boxes} equipos aprobados; el plan ${limits.label} permite ${limits.boxes}.`, 409);
        if (branches > limits.branches) throw new HttpException(`La empresa tiene ${branches} sucursales activas; el plan ${limits.label} permite ${limits.branches}. Desactiva las que sobran antes de bajar el plan.`, 409);
        data.plan = input.plan;
      }
      if (input.prorrogarDias !== undefined) {
        // Una empresa que ya pagó no vuelve a prueba: se le registra un cobro.
        if (tenant.paidThroughAt)
          throw new HttpException("La empresa ya pagó un período: registra un cobro en vez de prorrogar la prueba.", 409);
        const from = Math.max(Date.now(), tenant.trialEndsAt?.getTime() ?? 0);
        Object.assign(data, { status: "trial", trialEndsAt: new Date(from + input.prorrogarDias * DAY), pastDueAt: null, suspendedAt: null });
      }
      const updated = await tx.tenant.update({
        where: { id: tenant.id }, data,
        select: { slug: true, plan: true, status: true, trialEndsAt: true, paidThroughAt: true, pastDueAt: true },
      });
      await tx.auditLog.create({ data: {
        tenantId: tenant.id, userId: "plataforma", action: "platform_plan_update", entity: "tenant", entityId: tenant.id, ip: clientIp(req),
        before: { plan: tenant.plan, status: tenant.status, trialEndsAt: tenant.trialEndsAt?.toISOString() ?? null },
        after: { operadora: input.operadora, motivo: input.motivo, plan: updated.plan, status: updated.status,
          trialEndsAt: updated.trialEndsAt?.toISOString() ?? null, prorrogarDias: input.prorrogarDias ?? null },
      } });
      return updated;
    });
    const { pastDueAt, paidThroughAt, ...row } = result;
    console.log(`[plataforma] plan/prueba actualizado: ${code} por ${input.operadora}`);
    return { ...row, paidUntil: paidThroughAt, status: effectiveTenantStatus({ ...row, paidThroughAt, pastDueAt }) };
  }

  /**
   * INI-09: cambia solo la invitación pendiente de la dueña, con el hash que
   * se leyó; si se acepta a la vez, solo uno de los dos gana.
   */
  private async replaceInvitation(rawSlug: string, body: unknown, req: Request, hash: string, expiresAt: Date, action: string) {
    this.authorize(req);
    const code = parse(slugParam, rawSlug);
    const input = parse(invitationAction, body ?? {});
    const db = this.registration.db;
    const tenant = await db.tenant.findUnique({ where: { slug: code }, select: { id: true, termsAcceptedAt: true } });
    if (!tenant) throw new HttpException("Empresa no encontrada.", 404);
    const accepted = () => new HttpException("La invitación ya se aceptó: la empresa entra con su propia clave.", 409);
    const owner = await db.user.findFirst({
      where: { tenantId: tenant.id, emailVerifiedAt: null, emailVerificationHash: { startsWith: "invite:" } },
      orderBy: { createdAt: "asc" }, select: { id: true, emailVerificationHash: true },
    });
    if (!owner) throw accepted();
    await db.$transaction(async (tx) => {
      const result = await tx.user.updateMany({
        where: { id: owner.id, emailVerifiedAt: null, emailVerificationHash: owner.emailVerificationHash },
        data: { emailVerificationHash: hash, emailVerificationExpiresAt: expiresAt },
      });
      if (result.count !== 1) throw accepted();
      if (input.acuerdo && !tenant.termsAcceptedAt)
        await tx.tenant.update({ where: { id: tenant.id }, data: {
          termsVersion: paperVersion(input.acuerdo), privacyVersion: paperVersion(input.acuerdo),
        } });
      await invitationEvent(tx, tenant.id, action, req, { ...input, expiresAt });
    });
    return code;
  }

  /** Enlace nuevo: el anterior deja de servir. Solo mientras la invitación no se haya aceptado. */
  @Public() @Post("tenants/:slug/reinvite")
  async reinvite(@Param("slug") rawSlug: string, @Body() body: unknown, @Req() req: Request) {
    const token = randomBytes(32).toString("hex");
    const expiresAt = new Date(Date.now() + 7 * DAY);
    const code = await this.replaceInvitation(rawSlug, body, req, invitationDigest(token), expiresAt, "invitation.reissued");
    return { slug: code, invitationUrl: invitationLink(req, token), expiresAt };
  }

  /** INV-02: cancela el enlace pendiente; «Reenviar invitación» puede emitir otro. */
  @Public() @Post("tenants/:slug/revoke-invitation")
  async revokeInvitation(@Param("slug") rawSlug: string, @Body() body: unknown, @Req() req: Request) {
    // `invite:revocada` nunca coincide con el hash de un token y ya venció.
    const code = await this.replaceInvitation(rawSlug, body, req, "invite:revocada", new Date(), "invitation.revoked");
    return { slug: code, revoked: true };
  }
}
