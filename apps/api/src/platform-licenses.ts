import { Body, Controller, Get, HttpException, Inject, Param, Post, Req } from "@nestjs/common";
import { timingSafeEqual } from "node:crypto";
import type { Request } from "express";
import { z } from "@fitstore/shared";
import { Public, parse } from "./common";
import { LICENSE_PLANS, LicenseIssuerService, sha256Hex } from "./license-issuer";
import { authorizePlatform } from "./platform";
import { clientIp, RequestRateLimitService } from "./rate-limit";

// Rutas del operador para las licencias del instalado (paso 2) y las del cliente (paso 3).
// Todas las del operador pasan por authorizePlatform (credencial propia, 404 si falta, límite de intentos).
// Solo caracteres imprimibles en una línea: viene del body y se escribe en la consola y en el historial.
const operadora = z.string().trim().min(2).max(80)
  .regex(/^[\p{L}\p{N} ._@'’:()+,/-]+$/u, "El nombre de la operadora tiene caracteres no permitidos.");
const safeLog = (value: string) => value.replace(/[^\p{L}\p{N} ._@'’:()+,/-]/gu, "?").slice(0, 80);
const operationId = z.string().uuid();
const installationParam = z.string().trim().regex(/^[A-Za-z0-9._:-]{1,200}$/);
const deviceHash = z.string().regex(/^[0-9a-f]{64}$/);
const plans = Object.keys(LICENSE_PLANS) as [keyof typeof LICENSE_PLANS, ...(keyof typeof LICENSE_PLANS)[]];
const limit = z.number().int().min(1).max(1000);
const limits = z.object({ branches: limit, boxes: limit, users: limit }).strict();
// Capacidad: por plan (lo normal) o con límites explícitos (capacidad editable desde la central).
const capacity = z.object({ plan: z.enum(plans).optional(), limits: limits.optional() });
const capacityOf = (v: { plan?: keyof typeof LICENSE_PLANS; limits?: z.infer<typeof limits> }) =>
  v.limits ?? (v.plan ? { ...LICENSE_PLANS[v.plan] } : undefined);
const oneCapacity = (v: { plan?: unknown; limits?: unknown }) => (v.plan === undefined) !== (v.limits === undefined);
const CAPACITY_MESSAGE = "Indica el plan o los límites, no ambos.";

const newCustomer = z.object({
  name: z.string().trim().min(2).max(120),
  contact: z.string().trim().max(200).optional(),
  notes: z.string().trim().max(1000).optional(),
}).strict();
const emitInput = capacity.extend({
  operationId, operadora,
  customerId: z.string().uuid(),
  installationId: installationParam,
  deviceHash,
  supportUntil: z.string().regex(/^\d{4}-\d{2}-\d{2}(?:T[\d:.]+Z)?$/)
    .refine(v => !Number.isNaN(Date.parse(v)) && new Date(v).toISOString().startsWith(v.slice(0, 10)), "Fecha inválida.").optional(),
}).strict().refine(oneCapacity, CAPACITY_MESSAGE);
// Renovar el soporte y mejorar el plan son cobros: el operador confirma el pago ANTES y anota la referencia.
const paid = { operationId, operadora, pagoConfirmado: z.literal(true),
  referencia: z.string().trim().min(3).max(120) };
const renewInput = z.object(paid).strict();
// Decisión 1 (28-nov): un upgrade por plan, nunca cajas sueltas; por eso aquí sólo se admite `plan`.
const upgradeInput = z.object({ ...paid, plan: z.enum(plans) }).strict();
const reissueInput = z.object({ operationId, operadora, motivo: z.string().trim().min(3).max(300).optional() }).strict();
const revokeInput = z.object({ operationId, operadora, motivo: z.string().trim().min(3).max(300), confirmar: z.literal(true) }).strict();
const rotateInput = z.object({ operadora }).strict();

@Controller("platform")
export class PlatformLicensesController {
  constructor(
    @Inject(LicenseIssuerService) private readonly issuer: LicenseIssuerService,
    @Inject(RequestRateLimitService) private readonly limits: RequestRateLimitService,
  ) {}
  private authorize(req: Request) { authorizePlatform(req, this.limits); }
  private log(action: string, operator: string, installationId?: string) {
    // Sin licencias, tokens ni claves en los registros: sólo quién hizo qué.
    console.log(`[plataforma] licencia ${action}${installationId ? ` ${installationId}` : ""} por ${safeLog(operator)}`);
  }

  @Public() @Post("licenses/customers")
  async createCustomer(@Body() body: unknown, @Req() req: Request) {
    this.authorize(req);
    return this.issuer.createCustomer(parse(newCustomer, body));
  }

  @Public() @Get("licenses/customers")
  async customers(@Req() req: Request) {
    this.authorize(req);
    return this.issuer.listCustomers();
  }

  @Public() @Get("licenses")
  async list(@Req() req: Request) {
    this.authorize(req);
    const expiring = req.query.porVencer === undefined ? undefined : 30;
    return this.issuer.list({ expiringDays: expiring });
  }

  @Public() @Get("license-keys")
  async keys(@Req() req: Request) {
    this.authorize(req);
    return this.issuer.keys();
  }

  /** Alta: la respuesta trae el texto de la licencia y, si la instalación es nueva, el token de renovación. Se muestran UNA vez. */
  @Public() @Post("licenses")
  async emit(@Body() body: unknown, @Req() req: Request) {
    this.authorize(req);
    const input = parse(emitInput, body);
    const result = await this.issuer.emit({
      operationId: input.operationId, operator: input.operadora, customerId: input.customerId,
      installationId: input.installationId, deviceHash: input.deviceHash, limits: capacityOf(input)!,
      supportUntil: input.supportUntil ? new Date(input.supportUntil) : undefined,
    });
    this.log("emitida", input.operadora, input.installationId);
    return result;
  }

  @Public() @Get("licenses/:installationId/history")
  async history(@Param("installationId") raw: string, @Req() req: Request) {
    this.authorize(req);
    return this.issuer.history(parse(installationParam, raw));
  }

  /** Soporte del año siguiente (3 mensualidades del plan): el operador confirma el pago antes de emitir. */
  @Public() @Post("licenses/:installationId/renew")
  async renew(@Param("installationId") raw: string, @Body() body: unknown, @Req() req: Request) {
    this.authorize(req);
    const id = parse(installationParam, raw);
    const input = parse(renewInput, body);
    const result = await this.issuer.change(id, { kind: "renovacion", operationId: input.operationId, operator: input.operadora,
      reason: `Pago confirmado: ${input.referencia}`, reference: input.referencia });
    this.log("renovada", input.operadora, id);
    return result;
  }

  /** Un upgrade por plan: sube la capacidad (nunca la baja) y conserva el soporte. */
  @Public() @Post("licenses/:installationId/upgrade")
  async upgrade(@Param("installationId") raw: string, @Body() body: unknown, @Req() req: Request) {
    this.authorize(req);
    const id = parse(installationParam, raw);
    const input = parse(upgradeInput, body);
    const result = await this.issuer.change(id, { kind: "mejora", operationId: input.operationId, operator: input.operadora,
      reason: `Pago confirmado: ${input.referencia}`, reference: input.referencia, limits: { ...LICENSE_PLANS[input.plan] } });
    this.log("mejorada", input.operadora, id);
    return result;
  }

  @Public() @Post("licenses/:installationId/reissue")
  async reissue(@Param("installationId") raw: string, @Body() body: unknown, @Req() req: Request) {
    this.authorize(req);
    const id = parse(installationParam, raw);
    const input = parse(reissueInput, body);
    const result = await this.issuer.change(id, { kind: "reemision", operationId: input.operationId, operator: input.operadora, reason: input.motivo });
    this.log("reemitida", input.operadora, id);
    return result;
  }

  /** Revocación: acción explícita del operador, con motivo obligatorio y doble confirmación. Bloquea el equipo por completo. */
  @Public() @Post("licenses/:installationId/revoke")
  async revoke(@Param("installationId") raw: string, @Body() body: unknown, @Req() req: Request) {
    this.authorize(req);
    const id = parse(installationParam, raw);
    const input = parse(revokeInput, body);
    const result = await this.issuer.change(id, { kind: "revocacion", operationId: input.operationId, operator: input.operadora, reason: input.motivo });
    this.log("REVOCADA", input.operadora, id);
    return result;
  }

  @Public() @Post("licenses/:installationId/renew-token")
  async rotateToken(@Param("installationId") raw: string, @Body() body: unknown, @Req() req: Request) {
    this.authorize(req);
    const id = parse(installationParam, raw);
    const input = parse(rotateInput, body);
    const result = await this.issuer.rotateRenewToken(id);
    this.log("token de renovación cambiado", input.operadora, id);
    return result;
  }
}

const renewBody = z.object({ installationId: installationParam, tenantId: z.string().uuid(), deviceHash }).strict();
// Registro abierto: formato estricto y sin fechas futuras (60 s de tolerancia por el reloj del equipo).
const trialBody = z.object({
  installationId: installationParam, tenantId: z.string().uuid(), deviceHash,
  startedAt: z.string().datetime().refine((v) => Date.parse(v) <= Date.now() + 60000, "La fecha de inicio no puede ser futura.").optional(),
}).strict();

/** Rutas que llama el producto local con internet (sin credencial de operador). */
@Controller("license")
export class LicenseClientController {
  constructor(
    @Inject(LicenseIssuerService) private readonly issuer: LicenseIssuerService,
    @Inject(RequestRateLimitService) private readonly limits: RequestRateLimitService,
  ) {}

  /**
   * Renovación del cliente conectado: devuelve la última licencia vigente de ESA instalación
   * (renovaciones, mejoras o una revocación del operador). Credencial por instalación; sólo se
   * guarda su sha256. Todos los rechazos dan el mismo 401 (no revela si la instalación existe).
   */
  @Public() @Post("renew")
  async renew(@Body() body: unknown, @Req() req: Request) {
    const ip = clientIp(req);
    if (this.limits.limited("license-renew-fail", [ip], 10)) throw new HttpException("Demasiados intentos. Espera un minuto.", 429);
    const input = parse(renewBody, body);
    const token = /^Bearer (\S{32,512})$/.exec(req.headers.authorization ?? "")?.[1];
    const identity = await this.issuer.renewalIdentity(input.installationId);
    const given = Buffer.from(sha256Hex(token ?? ""), "hex");
    const stored = Buffer.from(identity?.renewTokenHash ?? "0".repeat(64), "hex");
    const authentic = !!token && !!identity?.renewTokenHash && timingSafeEqual(given, stored) &&
      identity.deviceHash === input.deviceHash && identity.customerTenantId === input.tenantId;
    if (!authentic || !identity) {
      this.limits.assert("license-renew-fail", [ip], 10);
      throw new HttpException("No autorizado.", 401);
    }
    this.limits.assert("license-renew", [input.installationId], 30);
    return this.issuer.currentLicense(identity);
  }

  /** Registro central de la prueba de 7 días, por equipo: reinstalar en el mismo equipo no reinicia el plazo. */
  @Public() @Post("trial")
  async trial(@Body() body: unknown, @Req() req: Request) {
    const ip = clientIp(req);
    this.limits.assert("license-trial", [ip], 20);
    const input = parse(trialBody, body);
    return this.issuer.registerTrial({
      installationId: input.installationId, deviceHash: input.deviceHash,
      startedAt: input.startedAt ? new Date(input.startedAt) : undefined,
    });
  }
}
