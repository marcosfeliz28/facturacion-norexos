import { tenantUnique } from "./tenant-context";
import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
  Injectable,
  CanActivate,
  ExecutionContext,
  Inject,
  createParamDecorator,
  SetMetadata,
} from "@nestjs/common";
import { Reflector } from "@nestjs/core";
import { JwtService } from "@nestjs/jwt";
import { PrismaClient, type Prisma } from "@prisma/client";
import { databaseUrlWithPool } from "./database-pool";
import { can, moneyAmount, permissions, stockQty, z, ZodError } from "@fitstore/shared";
import { randomUUID } from "node:crypto";
import type { Request, Response } from "express";
import { captureApiException } from "./monitoring";
import { isSerializationConflict } from "./inventory-resilience";
import {
  constraintConflictMessage,
  constraintViolation,
  databaseUnavailable,
  isDatabaseUnavailable,
  isDeadlock,
} from "./database-errors";
import {
  ACTIVITY_WRITE_INTERVAL_MS,
  sessionActivityGraceMs,
} from "./session-activity";
import { clientIp } from "./rate-limit";
import { checkDatabaseTimeZone } from "./database-timezone";
import { tenantDatabaseProxy } from "./tenant-database";
import { DEMO_TENANT_ID, tenantScope } from "./tenant-context";
import { effectiveTenantStatus, TenantLifecycleService } from "./tenant-lifecycle";

@Injectable()
export class Database extends PrismaClient {
  // Pool explícito (connection_limit, pool_timeout): ver database-pool.ts.
  constructor() {
    const url = databaseUrlWithPool(process.env.DATABASE_URL);
    super(url ? { datasources: { db: { url } } } : undefined);
    return tenantDatabaseProxy(this);
  }
  async onModuleInit() {
    await this.$connect();
    if (process.env.PRODUCT_TENANCY === "required") {
      const role = await tenantScope.run(
        { tenantId: DEMO_TENANT_ID },
        () => tenantDatabaseProxy(this).$queryRawUnsafe<{ role: string }[]>("SELECT current_user AS role"),
      );
      if (role[0]?.role !== "nexora_tenant_runtime")
        throw new Error("RLS de producto no está activo; se cancela el arranque.");
    } else if (process.env.NODE_ENV === "production") {
      // B6: sin PRODUCT_TENANCY la API corre como tienda (sin RLS, empresa Demo).
      // Si la base ya tiene otras empresas es el servicio del producto con la
      // variable perdida: no arranca. La tienda sólo tiene la Demo (o no tiene
      // la tabla): cualquier error de la consulta deja arrancar.
      const others = await this.$queryRawUnsafe<{ n: number }[]>(
        `SELECT count(*)::int AS n FROM "Tenant" WHERE id <> $1::uuid`, DEMO_TENANT_ID,
      ).catch(() => [{ n: 0 }]);
      if ((others[0]?.n ?? 0) > 0)
        throw new Error("Base multiempresa sin PRODUCT_TENANCY=required; se cancela el arranque.");
    }
    // D-B7: avisa (sin impedir el arranque) si la sesión no está en UTC.
    await checkDatabaseTimeZone(this);
  }
  async onModuleDestroy() {
    await this.$disconnect();
  }
  // Estas tres consultas de infraestructura nunca leen datos de negocio.
  // El proxy sólo permite estas operaciones explícitas fuera de tenantScope.
  async healthCheck() {
    await this.$queryRawUnsafe("SELECT 1");
  }
  async resolveTenantSlug(slug: string): Promise<string | null> {
    const row = await this.tenant.findUnique({
      where: { slug }, select: { id: true, status: true },
    });
    // Una empresa suspendida todavía entra para consultar y exportar.
    return row?.id ?? null;
  }
  async activeTenantIds(): Promise<string[]> {
    const rows = await this.tenant.findMany({
      where: { status: { in: ["trial", "active", "past_due"] } },
      select: { id: true, status: true, trialEndsAt: true, paidThroughAt: true, pastDueAt: true },
      orderBy: { id: "asc" },
    });
    // CPC-8: una prueba vencida fuera de gracia ya cuenta como suspendida
    // aunque el trabajador de ciclo de vida todavía no la haya marcado.
    return rows
      .filter((row) => effectiveTenantStatus(row) !== "suspended")
      .map((row) => row.id);
  }
  async loginTenantIds(): Promise<string[]> {
    // Incluso las cuentas suspendidas pueden iniciar sesión para exportar.
    const rows = await this.tenant.findMany({ select: { id: true }, orderBy: { id: "asc" } });
    return rows.map((row) => row.id);
  }
}
export type Actor = {
  id: string;
  authVersion?: number;
  sessionId?: string;
  terminalId?: string;
  terminalApproved?: boolean;
  // IP del cliente según el proxy de confianza (clientIp); sólo para la
  // bitácora (AuditLog.ip) y los contadores de intentos.
  ip?: string;
  name: string;
  username?: string | null;
  email: string;
  role: string;
  permissions: string[];
  branchId: string;
  tenantId: string;
};
export type ActorRequest = Request & { actor: Actor };
// Una misma política protege todos los caminos que pueden revelar el arqueo:
// caja, reportes genéricos y alertas. `reports:read`/`alerts:write` por sí solos
// no autorizan a conocer los importes esperados ni sus diferencias.
export const canViewCashExpected = (actor: Actor) =>
  can(actor.permissions, "profit:read") ||
  can(actor.permissions, "sale:manage");
export const CurrentUser = createParamDecorator(
  (_data: unknown, ctx: ExecutionContext) =>
    ctx.switchToHttp().getRequest<ActorRequest>().actor,
);
// "authenticated" declara rutas cuya autorización por recurso se comprueba
// dentro del controlador (por ejemplo, caja dueña o gerente).
export const Permit = (permission: string) =>
  SetMetadata("permission", permission);
export const Public = () => SetMetadata("public", true);
// Únicamente para exportaciones sin mutación, incluso cuando la empresa está suspendida.
export const AllowSuspendedExport = () => SetMetadata("suspendedExport", true);
// H4 (dueña, 19-nov): un negocio suspendido puede pedir el pago y subir el
// comprobante. Solo en POST /billing/requests y su /proof: escriben BillingRequest.
export const AllowSuspendedBilling = () => SetMetadata("suspendedBilling", true);
// Rutas que mueven inventario o dinero: exigen un equipo registrado, aprobado
// por un gerente y no revocado (Configuración › Equipos).
export const RequireTerminal = () => SetMetadata("terminal", true);
export function bad(message: string): never {
  throw new HttpException(message, 400);
}
/** Nombre repetido sin importar mayúsculas, acentos de caso (Ñ/ñ) ni espacios. */
export const sameName = <T extends { name: string }>(rows: T[], name: string) =>
  rows.find((r) => r.name.trim().toLocaleLowerCase("es") === name.trim().toLocaleLowerCase("es"));
/** Las fajas y todo lo que no es kg/lb/litro se mueven en unidades enteras
 * (Product.soldByUnit). Sólo consulta la base si hay alguna fracción. */
export async function assertWholeUnits(
  db: { variant: { findFirst: (args: any) => Promise<any> } },
  branchId: string,
  items: { variantId: string; qty: unknown }[],
) {
  const fractional = items.filter((i) => !Number.isInteger(Number(i.qty)));
  if (!fractional.length) return;
  const whole = await db.variant.findFirst({
    where: { id: { in: fractional.map((i) => i.variantId) }, branchId, product: { soldByUnit: true } },
    select: { product: { select: { name: true } } },
  });
  if (whole)
    bad(`«${whole.product.name}» se vende por unidad: usa unidades enteras, sin decimales.`);
}
export function denied(
  message = "No tienes permiso para realizar esta acción.",
): never {
  throw new HttpException(message, 403);
}
// SEC-03 / A2-01: el cambio rápido de usuario con PIN solo mantiene o baja
// privilegios: cada permiso del destino debe tenerlo ya quien cambia. También
// la gerencia: un gerente no puede pasar a una cuenta de administración.
export const canSwitchUserTo = (actor: string[], target: string[]) =>
  target.every((p) => can(actor, p));
export function conflict(message: string): never {
  throw new HttpException(message, 409);
}
// N-M1: gerencia descartó esta venta sin conexión; si la caja la reenvía, el
// servidor la rechaza siempre igual (idempotente) y nunca crea la venta.
export class OfflineSaleDiscardedError extends HttpException {
  constructor() {
    super(
      "Gerencia descartó esta venta sin conexión; no se registrará. Elimínala de la cola de la caja.",
      409,
    );
  }
}
// Mensajes de validación en español y con nombres de campo comprensibles.
const FIELD_NAMES: Record<string, string> = {
  lines: "línea",
  items: "línea",
  payments: "pago",
  variants: "variante",
  qty: "cantidad",
  unitCost: "costo unitario",
  cost: "costo",
  costAvg: "costo",
  price: "precio",
  amount: "monto",
  name: "nombre",
  email: "correo",
  password: "contraseña",
  pin: "PIN",
  managerPin: "PIN del gerente",
  reason: "motivo",
  description: "descripción",
  code: "código",
  barcode: "código de barras",
  sku: "SKU",
  expiryDate: "vencimiento",
  lotNumber: "lote",
  openingAmount: "efectivo inicial",
  countedCash: "efectivo contado",
  countedCard: "tarjetas contadas",
  countedTransfer: "transferencias contadas",
  customerId: "cliente",
  categoryId: "categoría",
  supplierId: "proveedor",
  total: "total",
  freight: "flete",
  taxes: "impuestos",
  offlineUuid: "identificador de la operación",
  id: "identificador",
  cashSessionId: "caja",
  variantId: "producto",
  productId: "producto",
  saleId: "venta",
  saleItemId: "artículo vendido",
  globalDiscount: "descuento global",
  discountPercent: "descuento %",
  discountAmount: "descuento",
  method: "forma de pago",
  reference: "referencia",
  bank: "banco",
  approvalCode: "número de aprobación",
  cardLast4: "últimos 4 dígitos",
  expectedTotal: "total esperado",
  phone: "teléfono",
  legalId: "cédula/RNC",
  creditLimit: "límite de crédito",
  stock: "existencias",
  minStock: "stock mínimo",
  maxStock: "stock máximo",
  attributes: "atributos",
  mapping: "columnas",
  login: "usuario",
  username: "usuario",
  currentPassword: "contraseña actual",
  newPassword: "contraseña nueva",
  confirmPassword: "confirmación de la contraseña",
};
// A5 (auditoría 19-nov): campos de inicio de sesión vacíos se piden con una
// frase directa en vez de «login debe tener al menos 1 caracteres».
const REQUIRED_TEXT: Record<string, string> = {
  login: "Escribe tu usuario",
  username: "Escribe tu usuario",
  password: "Escribe tu contraseña",
  currentPassword: "Escribe tu contraseña actual",
};
const plural = (n: unknown, one: string, many: string) =>
  `${n} ${Number(n) === 1 ? one : many}`;
// Una frase de validación por problema. Las que ya son oraciones completas
// (empiezan con mayúscula, p. ej. «Escribe tu usuario.») van solas; las demás
// llevan delante el nombre del campo («cantidad debe ser un número»).
function issueText(issue: any): { own: boolean; text: string } {
  const field = issue.path.length === 1 ? issue.path[0] : undefined;
  const empty =
    (issue.code === "invalid_type" &&
      (issue.received === "undefined" || issue.received === "null")) ||
    (issue.code === "too_small" &&
      issue.type === "string" &&
      Number(issue.minimum) === 1);
  if (empty && typeof field === "string" && REQUIRED_TEXT[field])
    return { own: true, text: REQUIRED_TEXT[field] };
  const message = String(issue.message ?? "");
  if (/^[A-ZÁÉÍÓÚÑ¿¡]/.test(message))
    return { own: true, text: message.replace(/\.$/, "") };
  return { own: false, text: fieldLabel(issue.path) + " " + message };
}
export function validationMessage(issues: any[]) {
  const parts = issues.slice(0, 5).map(issueText);
  return parts.every((p) => p.own)
    ? parts.map((p) => p.text).join(". ") + "."
    : "Revisa los campos: " + parts.map((p) => p.text).join("; ") + ".";
}
export function fieldLabel(path: (string | number)[]) {
  const parts: string[] = [];
  for (const p of path) {
    if (typeof p === "number") {
      if (parts.length) parts[parts.length - 1] += " " + (p + 1);
      else parts.push("elemento " + (p + 1));
    } else parts.push(FIELD_NAMES[p] ?? p);
  }
  return parts.join(" · ") || "datos";
}
z.setErrorMap((issue, ctx) => {
  switch (issue.code) {
    case "invalid_type":
      if (issue.received === "undefined" || issue.received === "null")
        return { message: "es obligatorio" };
      return {
        message:
          issue.expected === "number"
            ? "debe ser un número"
            : issue.expected === "string"
              ? "debe ser texto"
              : "tiene un formato inválido",
      };
    case "too_small":
      return {
        message:
          issue.type === "string"
            ? Number(issue.minimum) === 1
              ? "es obligatorio"
              : `debe tener al menos ${plural(issue.minimum, "carácter", "caracteres")}`
            : issue.type === "array"
              ? `debe tener al menos ${plural(issue.minimum, "elemento", "elementos")}`
              : issue.inclusive
                ? `debe ser mayor o igual a ${issue.minimum}`
                : `debe ser mayor que ${issue.minimum}`,
      };
    case "too_big":
      return {
        message:
          issue.type === "string"
            ? `admite como máximo ${plural(issue.maximum, "carácter", "caracteres")}`
            : issue.type === "array"
              ? `admite como máximo ${plural(issue.maximum, "elemento", "elementos")}`
              : `debe ser como máximo ${issue.maximum}`,
      };
    case "invalid_string":
      return { message: "tiene un formato inválido" };
    case "invalid_enum_value":
      return { message: "no es una opción válida" };
    case "invalid_date":
      return { message: "no es una fecha válida" };
    default:
      // Zod 4 llama sin `ctx` (formatos como regex/uuid/hex): antes eso daba un 500 en vez de un 400.
      return { message: ctx?.defaultError ?? "tiene un formato inválido" };
  }
});
// Reconoce el error de validación por su forma y no sólo por instanceof: así
// sigue siendo 400 aunque otro paquete cargue una copia distinta de zod (R4-08).
const isZodError = (e: any): e is ZodError =>
  e instanceof ZodError ||
  (e?.name === "ZodError" &&
    Array.isArray(e.issues) &&
    e.issues.every((i: any) => Array.isArray(i?.path)));
export const parse = <T extends z.ZodTypeAny>(
  schema: T,
  input: unknown,
): z.infer<T> => schema.parse(input);
// PostgreSQL acepta un UUID en mayúsculas y lo guarda en minúsculas: se
// normaliza al validar para que toda comparación con ids de la base (por
// ejemplo, «¿es mi propia cuenta?») vea el mismo texto.
export const uuid = z
  .string()
  .uuid()
  .transform((value) => value.toLowerCase());
// Importes de dinero: como máximo 2 decimales, porque terminan en Decimal(14,2)
// y un tercer decimal hacía que orden y recepción no cuadraran (R9-A04).
export const amount = moneyAmount(100000000, true);
export const cost = moneyAmount(1000000);
// Cantidades físicas (no dinero): hasta 3 decimales, como las existencias.
export const positive = z.number().positive().max(1000000);
// Toda cantidad que mueve o reserva existencias usa esta validación (R4-03).
export const qty = stockQty();
export const reason = z.string().trim().min(3).max(1000);
export const json = (value: unknown) => JSON.parse(JSON.stringify(value));
export const scoped = (actor: Actor) => ({ branchId: actor.branchId });
// Toda operación que vaya a asociar una venta o cotización a un cliente toma
// el mismo bloqueo que la anonimización. El segundo en llegar relee el estado:
// así nunca puede recrear PII después de que el borrado fue confirmado.
export async function lockActiveCustomer(
  tx: any,
  actor: Actor,
  customerId: string,
) {
  await tx.$queryRaw`SELECT id FROM "Customer" WHERE id = ${customerId}::uuid AND "branchId" = ${actor.branchId} FOR UPDATE`;
  const customer = await tx.customer.findFirst({
    where: {
      id: customerId,
      branchId: actor.branchId,
      active: true,
      anonymizedAt: null,
    },
  });
  if (!customer)
    conflict("El cliente fue anonimizado o ya no está disponible.");
  return customer;
}

// SEC-05 (Ley 172-13, minimización): la caja necesita elegir al cliente por
// su nombre para vender, no su cédula/RNC, teléfono ni su gasto histórico.
// Sólo gerencia (sale:manage), quien puede borrar clientes (customers:erase)
// y la administración ven estos datos completos. Esta función es la única
// que decide cómo sale un cliente en cualquier respuesta de la API.
export const canViewCustomerPii = (actor: Actor) =>
  can(actor.permissions, "sale:manage") ||
  can(actor.permissions, "customers:erase");
export const PII_MASK = "•";
/** Deja ver sólo los últimos 3 caracteres: «•••••••123». */
export function maskTail(value: string | null | undefined, visible = 3) {
  if (value === null || value === undefined || value === "") return value;
  const clean = String(value).replace(/[\s\-().]/g, "");
  return (
    PII_MASK.repeat(7) + (clean.length > visible ? clean.slice(-visible) : "")
  );
}
/** «m•••@dominio.com»: identifica el buzón sin revelarlo. */
export function maskEmail(value: string | null | undefined) {
  if (value === null || value === undefined || value === "") return value;
  const at = value.lastIndexOf("@");
  if (at < 1) return PII_MASK.repeat(3);
  return value[0] + PII_MASK.repeat(3) + value.slice(at);
}
/** Un valor enmascarado devuelto tal cual por un formulario no es un dato nuevo. */
export const isMaskedPii = (value: unknown) =>
  typeof value === "string" && value.includes(PII_MASK);
const CUSTOMER_HISTORY_FIELDS = ["totalSpent", "purchases", "lastPurchase"];
export function customerForActor<T>(customer: T, actor: Actor): T {
  if (!customer || typeof customer !== "object" || canViewCustomerPii(actor))
    return customer;
  const out: Record<string, unknown> = { ...(customer as any) };
  for (const key of CUSTOMER_HISTORY_FIELDS) delete out[key];
  if ("phone" in out) out.phone = maskTail(out.phone as string);
  if ("legalId" in out) out.legalId = maskTail(out.legalId as string);
  if ("email" in out) out.email = maskEmail(out.email as string);
  return out as T;
}

// La bitácora nunca guarda imágenes (auditoría 03, A2): verificar o rechazar
// un abono registraba la fila Payment completa con la foto del comprobante
// (data URL base64), que quedaba para siempre aunque se anonimizara al
// cliente. Cualquier data URL de imagen se reemplaza por un marcador.
const IMAGE_DATA_URL = /^data:image\/[^;,]+;base64,/i;
export function withoutImages(value: unknown): unknown {
  if (typeof value === "string")
    return IMAGE_DATA_URL.test(value) ? "(imagen)" : value;
  if (Array.isArray(value)) return value.map(withoutImages);
  if (value && typeof value === "object")
    return Object.fromEntries(
      Object.entries(value).map(([key, nested]) => [
        key,
        withoutImages(nested),
      ]),
    );
  return value;
}
/** SOP-02: marca fija de la cuenta técnica de soporte; no depende de su rol. */
export const SUPPORT_EMAIL = "soporte-nexora@nexora.local";
export const isSupportAccount = (user: { email?: string | null; role?: { name: string } | null }) =>
  user.email === SUPPORT_EMAIL || user.role?.name === "support";

// ── Plazo de inactividad en el AuthGuard (rendimiento, port de 915dbdbb) ────
// Cada petición leía Settings sólo para sessionTimeoutMinutes. Se guarda ese
// número (nada más: ni usuario, ni sesión, ni equipo, ni estado de la empresa)
// durante AUTH_SETTINGS_TTL_MS, con clave «empresa:sucursal»: «main» existe en
// todas las empresas. Usuario, sesión, equipo y suspensión se siguen leyendo
// en cada petición.
//
// Al guardar los ajustes (admin.ts: PUT /settings y el logo; onboarding) la
// bitácora se escribe con entity "settings" mediante audit(): eso marca la
// clave y, durante AUTH_SETTINGS_BYPASS_MS, el guard lee de la base sin
// guardar (la transacción puede no haber confirmado aún). Una lectura que
// empezó antes de la marca nunca vuelve a llenar la caché. Un fallo de la base
// no deja valor viejo: el error sube y el guard responde 503. Una escritura
// desde otro proceso se ve a más tardar en AUTH_SETTINGS_TTL_MS.
export const AUTH_SETTINGS_TTL_MS = 30_000;
export const AUTH_SETTINGS_BYPASS_MS = 15_000;
const settingsChangedAt = new Map<string, number>();
const settingsKey = (tenantId: string, branchId: string) => `${tenantId}:${branchId}`;
/** Los ajustes de esa sucursal de esa empresa cambiaron (o cambiarán al confirmar). */
export function settingsChanged(tenantId: string, branchId: string, at = Date.now()) {
  settingsChangedAt.set(settingsKey(tenantId, branchId), at);
}
type TimeoutEntry = { startedAt: number; value?: number | null; pending?: Promise<number | null> };
/** Minutos de inactividad de Settings para el guard (null = sin fila o sin dato). */
export class AuthSettingsCache {
  private readonly entries = new Map<string, TimeoutEntry>();
  constructor(
    private readonly now: () => number = () => Date.now(),
    private readonly ttlMs = AUTH_SETTINGS_TTL_MS,
    private readonly bypassMs = AUTH_SETTINGS_BYPASS_MS,
  ) {}
  async get(tenantId: string, branchId: string, load: () => Promise<number | null>) {
    const key = settingsKey(tenantId, branchId);
    const now = this.now();
    const changed = settingsChangedAt.get(key);
    if (changed !== undefined && now - changed < this.bypassMs) {
      this.entries.delete(key);
      return load();
    }
    let entry = this.entries.get(key);
    if (
      entry &&
      ((changed !== undefined && entry.startedAt <= changed) ||
        (!entry.pending && now - entry.startedAt >= this.ttlMs))
    ) {
      this.entries.delete(key);
      entry = undefined;
    }
    if (entry) return entry.pending ?? entry.value!;
    // Una sola lectura por clave a la vez; el plazo cuenta desde que empezó.
    const fresh: TimeoutEntry = { startedAt: now };
    this.entries.set(key, fresh);
    fresh.pending = load().then(
      (value) => {
        fresh.pending = undefined;
        fresh.value = value;
        const mark = settingsChangedAt.get(key);
        if (mark !== undefined && fresh.startedAt <= mark && this.entries.get(key) === fresh)
          this.entries.delete(key);
        return value;
      },
      (error) => {
        if (this.entries.get(key) === fresh) this.entries.delete(key);
        throw error;
      },
    );
    return fresh.pending;
  }
}
export const audit = (
  db: any,
  actor: Actor,
  action: string,
  entity: string,
  entityId: string,
  before?: unknown,
  after?: unknown,
) => {
  if (entity === "settings") settingsChanged(actor.tenantId, entityId || actor.branchId);
  return auditWrite(db, actor, action, entity, entityId, before, after);
};
const auditWrite = (
  db: any,
  actor: Actor,
  action: string,
  entity: string,
  entityId: string,
  before?: unknown,
  after?: unknown,
) =>
  db.auditLog.create({
    data: {
      userId: actor.id,
      terminalId: actor.terminalId,
      ip: actor.ip,
      action,
      entity,
      entityId,
      branchId: actor.branchId,
      ...(before === undefined ? {} : { before: withoutImages(json(before)) }),
      ...(after === undefined ? {} : { after: withoutImages(json(after)) }),
    },
  });
// Tipo real de una imagen por sus primeros bytes: no se guarda otra cosa
// como logo ni como foto de evidencia.
export function imageType(bytes: Buffer) {
  if (bytes.subarray(0, 8).equals(Buffer.from("89504e470d0a1a0a", "hex")))
    return "png";
  if (bytes.subarray(0, 3).equals(Buffer.from("ffd8ff", "hex"))) return "jpeg";
  if (bytes.subarray(0, 4).toString("latin1") === "GIF8") return "gif";
  if (
    bytes.subarray(0, 4).toString("latin1") === "RIFF" &&
    bytes.subarray(8, 12).toString("latin1") === "WEBP"
  )
    return "webp";
  return null;
}
export function safe<T>(value: T, actor: Actor): T {
  // La vendedora nunca ve costos aunque su rol reciba profit:read, igual que
  // seesCost (inventory.ts) y los informes de utilidad (reports.ts).
  if (actor.role !== "seller" && can(actor.permissions, "profit:read"))
    return json(value);

  // Lista blanca deliberada para respuestas operativas. Antes se eliminaban
  // sólo nombres conocidos de costos; una columna nueva (por ejemplo,
  // `wasteCostTotal`) podía llegar a la caja hasta que alguien la añadiera a
  // la lista negra. Ahora todo campo nuevo queda privado por omisión.
  const publicFields = new Set([
    // Estructura y paginación.
    "id",
    "items",
    "lines",
    "variants",
    "variant",
    "product",
    "category",
    "lots",
    "movements",
    "receipts",
    "order",
    "supplier",
    "payments",
    "returns",
    "sale",
    "alerts",
    "total",
    "belowCost",
    "page",
    "limit",
    // Identificadores que los clientes usan para navegar o relacionar filas.
    "branchId",
    "productId",
    "categoryId",
    "supplierId",
    "variantId",
    "lotId",
    "refId",
    "userId",
    "saleId",
    "sellerId",
    "customerId",
    "cashSessionId",
    "discountApprovedBy",
    "voidedBy",
    "creditNoteId",
    "returnId",
    "itemId",
    "orderId",
    "operationId",
    "attachmentId",
    "entityId",
    "sessionId",
    "terminalId",
    "roleId",
    "createdBy",
    // Fechas públicas conocidas; una fecha futura no se publica por accidente.
    "createdAt",
    "updatedAt",
    "expiryDate",
    "expectedDate",
    "creditDueDate",
    "invoiceDate",
    "startsAt",
    "endsAt",
    "openedAt",
    "closedAt",
    // Identidad y presentación de catálogo/inventario.
    "name",
    "number",
    "sku",
    "barcode",
    "attributes",
    "brand",
    "description",
    "imageUrl",
    "color",
    "unit",
    "location",
    "active",
    "isKit",
    "requiresLot",
    "requiresExpiry",
    "price",
    "taxRate",
    "minStock",
    "maxStock",
    "stock",
    "homeStock",
    "totalStock",
    "warehouseStocks",
    "warehouse",
    "warehouseId",
    "sellable",
    "kind",
    "home",
    "store",
    "expiredStock",
    "sellableStock",
    "allowNegativeStock",
    "qty",
    "receivedQty",
    "damagedQty",
    "damageReason",
    "balanceAfter",
    "lotNumber",
    "lotNumberNormalized",
    // Ventas, cobros y devoluciones: importes cobrados no son costo/utilidad.
    "status",
    "type",
    "subtotal",
    "discount",
    "discountTotal",
    "discountReason",
    "discountRule",
    "discountApprovedName",
    "discountApprovedRole",
    "tax",
    "taxTotal",
    "taxIncluded",
    "lineTotal",
    "unitPrice",
    "returnedQty",
    "creditBalance",
    "ncf",
    "ncfType",
    "recipientLegalId",
    "fiscalStatus",
    "notes",
    "voidedReason",
    "method",
    "amount",
    "tendered",
    "change",
    "bank",
    "reference",
    "cardBrand",
    "cardLast4",
    "approvalCode",
    "cardType",
    "entryType",
    "hasProof",
    "proofContentType",
    "proofBytes",
    "reason",
    "refundAmount",
    "refundMethod",
    "restock",
    // Compras y documentos, conservando cantidades pero nunca sus costos.
    "supplierInvoice",
    "supplierNcf",
    "paymentType",
    "creditDays",
    "supplierName",
    "supplierLegalId",
    "orderNumber",
    "userName",
    "paymentLabel",
    // Resumen operativo sin costo, utilidad, margen, capital ni comisiones.
    "revenue",
    "previousYearRevenue",
    "yearOverYear",
    "peakHours",
    "netSales",
    "expenses",
    "invoices",
    "ticketAverage",
    "trend",
    "inventoryRetail",
    "daily",
    "top",
    "categories",
    "topByCategory",
    "byUnits",
    "byAmount",
    "sellers",
    "from",
    "to",
    "day",
    "hour",
    "units",
    // Unidades dañadas de una recepción: cantidad, no costo (Compras).
    "damagedUnits",
    "value",
    "severity",
    "message",
    "key",
    // Encabezados públicos de exportes/reportes en español.
    "Fecha",
    "Factura",
    "NCF",
    "Producto",
    "Cantidad",
    "Precio",
    "Descuento",
    "ITBIS",
    "Total",
    "Cajero",
    "Cliente",
    "Método",
    "Referencia",
    "Estado",
    "Motivo",
    "Detalle",
    "Tipo",
    "Categoría",
    "Unidades",
    "Ventas",
    "Devoluciones",
    "Neto",
    "SKU",
    "Stock",
    "Sugerido",
    "Lote",
    "Vencimiento",
    "Descripción",
    "Usuario",
    "Saldo_crédito",
    "Tipo_NCF",
    "Estado_fiscal",
    "Mes_Producto",
    "Vendedor",
    "Cobros_de_crédito",
    "Clasificación",
    "Evento",
    "Saldo",
    // Informe «cash»: sólo llega a quien canViewCashExpected autoriza
    // (profit:read o sale:manage); sin estas columnas quedaba vacío.
    "Esperado",
    "Contado",
    "Diferencia_efectivo",
    "Diferencia_tarjeta",
    "Diferencia_transferencia",
  ]);
  const publicKey = (key: string) => publicFields.has(key);
  const financialKey = (key: string) =>
    /(?:cost|costo|margin|margen|capital|profit|utilidad|wholesale|fee|valor)/i.test(
      key,
    );
  const sanitizeAttributes = (v: any): any =>
    Array.isArray(v)
      ? v.map(sanitizeAttributes)
      : v && typeof v === "object"
        ? Object.fromEntries(
            Object.entries(v)
              .filter(([key]) => !financialKey(key))
              .map(([key, item]) => [key, sanitizeAttributes(item)]),
          )
        : v;
  const sanitize = (v: any, container?: string): any => {
    if (Array.isArray(v)) return v.map((item) => sanitize(item, container));
    if (!v || typeof v !== "object") return v;
    // Los atributos de variantes/categorías son definidos por la tienda; sus
    // claves (Color, Talla, etc.) no son columnas del servidor ni importes.
    if (container === "attributes") return sanitizeAttributes(v);
    const procurementRecord =
      Object.hasOwn(v, "supplierId") &&
      ["expectedDate", "freight", "supplierInvoice", "goods", "orderId"].some(
        (key) => Object.hasOwn(v, key),
      );
    return Object.fromEntries(
      Object.entries(v)
        .filter(
          ([key]) => publicKey(key) && !(procurementRecord && key === "total"),
        )
        .map(([key, item]) => [key, sanitize(item, key)]),
    );
  };
  return sanitize(json(value));
}
@Injectable()
export class AuthGuard implements CanActivate {
  private readonly settingsCache = new AuthSettingsCache();
  constructor(
    @Inject(Database) private db: Database,
    @Inject(JwtService) private jwt: JwtService,
    @Inject(Reflector) private reflector: Reflector,
    @Inject(TenantLifecycleService) private lifecycle: TenantLifecycleService,
  ) {}
  async canActivate(context: ExecutionContext) {
    if (
      this.reflector.getAllAndOverride("public", [
        context.getHandler(),
        context.getClass(),
      ])
    )
      return true;
    const req = context.switchToHttp().getRequest<ActorRequest>();
    try {
      const token = req.headers.authorization?.replace(/^Bearer /, "");
      if (!token) throw new Error();
      const payload = this.jwt.verify(token);
      if (payload.type !== "access") throw new Error();
      if (!payload.tenantId || payload.tenantId !== tenantScope.getStore()?.tenantId)
        throw new Error();
      const user = await this.db.user.findUnique({
        where: { id: payload.sub },
        include: { role: true },
      });
      // El bloqueo por contraseñas erróneas sólo impide iniciar sesión: si
      // cerrara las sesiones abiertas, cualquiera que conozca el correo
      // dejaría la caja sin cobrar (R9-seguridad-1).
      if (!user?.active || user.mustChangePassword || user.tenantId !== payload.tenantId)
        throw new Error();
      const support = isSupportAccount(user);
      if (support && (!user.supportExpiresAt || user.supportExpiresAt <= new Date()))
        throw new Error();
      if (payload.version !== user.authVersion || !payload.sid)
        throw new Error();
      const minutes = await this.settingsCache.get(user.tenantId, user.branchId, async () => {
        const settings = await this.db.settings.findUnique({
          where: tenantUnique("id", user.branchId),
        });
        const value = (settings?.data as any)?.sessionTimeoutMinutes;
        return value == null ? null : Number(value);
      });
      const now = Date.now();
      const timeout = Number(minutes ?? 30) * 60000;
      const cutoff = new Date(now - timeout - sessionActivityGraceMs(timeout));
      const session = await this.db.authSession.findUnique({
        where: { id: payload.sid },
      });
      if (!session || session.userId !== user.id) throw new Error();
      if (session.lastActivityAt < cutoff) throw new Error();
      // La actividad se escribe como mucho una vez por intervalo: escribir en
      // cada petición bloqueaba la fila de la sesión bajo carga.
      if (
        now - session.lastActivityAt.getTime() >=
        sessionActivityGraceMs(timeout)
      ) {
        const touched = await this.db.authSession.updateMany({
          where: {
            id: payload.sid,
            userId: user.id,
            lastActivityAt: { gte: cutoff },
          },
          data: { lastActivityAt: new Date(now) },
        });
        if (!touched.count) throw new Error();
      }
      let terminalApproved = false;
      if (session?.terminalId) {
        const terminal = await this.db.terminal.findUnique({
          where: { id: session.terminalId },
        });
        if (
          !terminal ||
          terminal.revokedAt ||
          terminal.branchId !== user.branchId
        )
          throw new Error();
        if (
          terminal.lastUserId !== user.id ||
          now - terminal.lastActivityAt.getTime() >= ACTIVITY_WRITE_INTERVAL_MS
        )
          await this.db.terminal.update({
            where: { id: terminal.id },
            data: { lastActivityAt: new Date(now), lastUserId: user.id },
          });
        // Un equipo sin secreto (anterior a la ronda 4) nunca opera.
        terminalApproved = !!terminal.approvedAt && !!terminal.secretHash;
      }
      req.actor = {
        ip: clientIp(req),
        authVersion: payload.version,
        sessionId: payload.sid,
        terminalId: session?.terminalId ?? undefined,
        terminalApproved,
        id: user.id,
        name: user.name,
        email: user.email,
        role: support ? "support" : user.role.name,
        // Nunca se confía en privilegios editables del rol para soporte.
        permissions: support ? permissions.support : user.role.permissions,
        branchId: user.branchId,
        tenantId: user.tenantId,
      };
    } catch (error) {
      // Un fallo de la base (pool lleno, tiempo agotado, conexión) no dice
      // nada de la sesión: 503 para que la web reintente sin cerrarla.
      if (isDatabaseUnavailable(error)) throw databaseUnavailable();
      throw new HttpException("Inicia sesión para continuar.", 401);
    }
    if (req.actor.role === "support" && req.method !== "GET" &&
        !(req.method === "POST" && req.path === "/api/auth/logout")) {
      // CPC-6 punto 5: el intento de escritura de soporte queda en la bitácora.
      await tenantScope.run({ tenantId: req.actor.tenantId }, () =>
        audit(this.db, req.actor, "support.write_denied", "route", randomUUID(), undefined, {
          metodo: req.method, ruta: req.route?.path ?? req.path,
        }));
      denied();
    }
    const permission = this.reflector.getAllAndOverride<string>("permission", [
      context.getHandler(),
      context.getClass(),
    ]);
    // Seguridad (dueña, 23-oct): ruta sin permiso declarado = denegada.
    if (
      !permission ||
      (permission !== "authenticated" &&
        !can(req.actor.permissions, permission))
    )
      denied();
    if (process.env.PRODUCT_TENANCY === "required") {
      const status = (await this.lifecycle.statusForTenant(req.actor.tenantId)).status;
      if (status === "suspended") {
        const exportAllowed = this.reflector.getAllAndOverride<boolean>("suspendedExport", [
          context.getHandler(), context.getClass(),
        ]);
        const logout = req.method === "POST" && req.path === "/api/auth/logout";
        const billing = this.reflector.getAllAndOverride<boolean>("suspendedBilling", [
          context.getHandler(), context.getClass(),
        ]) === true;
        if (!(["GET", "HEAD"].includes(req.method) || exportAllowed || logout || billing))
          throw new HttpException("Plan suspendido. Puedes consultar y exportar tus datos, pero no modificar ni vender. Para seguir, paga en «Plan y facturación».", 403);
        // Revocar la sesión y pedir el pago son las únicas escrituras permitidas por la API.
        if (!logout && !billing) {
          const scope = tenantScope.getStore();
          if (scope) scope.readOnly = true;
        }
      }
    }
    if (
      this.reflector.getAllAndOverride("terminal", [
        context.getHandler(),
        context.getClass(),
      ])
    ) {
      if (!req.actor.terminalId)
        throw new HttpException(
          {
            code: "TERMINAL_REQUIRED",
            message:
              "Este equipo no está registrado. Recarga la página para registrarlo.",
          },
          403,
        );
      if (!req.actor.terminalApproved)
        throw new HttpException(
          {
            code: "TERMINAL_PENDING",
            message:
              "Este equipo espera aprobación de un gerente (Configuración › Equipos o PIN de gerente en este equipo).",
          },
          403,
        );
    }
    if (req.actor.role === "support" && req.method === "GET") {
      // Bitácora en transacción separada, antes de activar READ ONLY para las
      // consultas de negocio. SOP-04: sesión (enlaza con la operadora que la
      // abrió), ids de la ruta y solo los NOMBRES de los filtros, sin valores.
      await tenantScope.run({ tenantId: req.actor.tenantId }, () =>
        audit(this.db, req.actor, "support.read", "route", randomUUID(), undefined, {
          ruta: req.route?.path ?? req.path,
          sesion: req.actor.sessionId,
          recurso: { ...(req.params ?? {}) },
          filtros: Object.keys(req.query ?? {}).sort().slice(0, 20),
        }));
      const scope = tenantScope.getStore();
      if (!scope) denied(); // sin contexto no hay READ ONLY: falla cerrado
      scope.readOnly = true;
    }
    return true;
  }
}
@Catch()
export class ApiExceptionFilter implements ExceptionFilter {
  catch(exception: any, host: ArgumentsHost) {
    const http = host.switchToHttp();
    const res = http.getResponse<Response>();
    const req = http.getRequest<Request>();
    let status = 500,
      code: string | undefined,
      message = "No se pudo completar la operación. Intenta de nuevo.";
    if (exception instanceof HttpException) {
      status = exception.getStatus();
      const response = exception.getResponse();
      message =
        typeof response === "string"
          ? response
          : String((response as any).message);
      if (typeof response === "object" && (response as any).code)
        code = String((response as any).code);
    } else if (isZodError(exception)) {
      status = 400;
      message = validationMessage(exception.issues);
    } else if (exception?.code === "P2002") {
      status = 409;
      message = "Ya existe un registro con esos datos.";
    } else if (exception?.code === "P2025") {
      status = 404;
      message = "El registro no existe.";
    } else if (constraintViolation(exception)) {
      // 23514/23503 sobre una fila antigua que viola una restricción NOT VALID
      // (o un dato nuevo que la viola): conflicto explicado, no 500 genérico.
      // Va antes de «base no disponible»: Prisma lo entrega como error
      // desconocido, el mismo tipo que usa una conexión cortada.
      status = 409;
      code = "CONSTRAINT_VIOLATION";
      message = constraintConflictMessage(constraintViolation(exception)!);
    } else if (isSerializationConflict(exception) || isDeadlock(exception)) {
      status = 409;
      message = "Otra operación modificó estos datos. Reintenta.";
    } else if (isDatabaseUnavailable(exception)) {
      // P1001/P1017/P2024/P2028…: pool lleno, transacción vencida o conexión
      // cortada a mitad de petición. Reintentable, igual que en AuthGuard.
      const unavailable = databaseUnavailable().getResponse() as {
        code: string;
        message: string;
      };
      status = 503;
      code = unavailable.code;
      message = unavailable.message;
    }
    if (status === 503 && code === "DB_UNAVAILABLE")
      res.setHeader("Retry-After", "5");
    if (status >= 500) {
      const path = String(req.path ?? "")
        .split(/[?#]/, 1)[0]
        .replace(/^\/api(?=\/)/i, "")
        .toLowerCase();
      const area =
        path.startsWith("/sales/") || path === "/sales"
          ? "sales"
          : path.startsWith("/cash-sessions/") || path === "/cash-sessions"
            ? "cash"
            : "api";
      captureApiException(exception, area);
    }
    if (status === 500) console.error(exception);
    res
      .status(status)
      .json({ statusCode: status, message, ...(code ? { code } : {}) });
  }
}

/**
 * Un error que no es de negocio (regla, permiso o conflicto de datos que el
 * cliente puede corregir) sino de programación o de infraestructura. La
 * sincronización offline lo devuelve como conflicto igual que a los demás, pero
 * éste además se registra (consola y Sentry) para que alguien reciba el stack.
 */
export function isUnexpectedError(error: any): boolean {
  if (error instanceof HttpException) return error.getStatus() >= 500;
  if (error?.code === "P2025" || error?.code === "P2002") return false;
  return !(isSerializationConflict(error) || isDeadlock(error));
}

export function safeErrorMessage(error: any): string {
  if (error instanceof HttpException) {
    const response = error.getResponse();
    return typeof response === "string"
      ? response
      : "Revisa los datos de la operación.";
  }
  if (error?.code === "P2025")
    return "El registro no existe o ya no está disponible.";
  if (error?.code === "P2002") return "Ya existe un registro con esos datos.";
  if (isSerializationConflict(error) || isDeadlock(error))
    return "Otra operación modificó estos datos. Reintenta.";
  return "No se pudo completar la operación. Revisa la venta e intenta de nuevo.";
}

// Ediciones de factura de la administración (orden 18-oct): solo ventas
// vigentes y hasta 7 días después de hechas. Bloquea la venta.
export const EDIT_DAYS = 7;
export async function editableSale(tx: any, saleId: string, actor: Actor) {
  await tx.$queryRaw`SELECT id FROM "Sale" WHERE id=${saleId}::uuid FOR UPDATE`;
  const sale = await tx.sale.findFirst({
    where: { id: saleId, branchId: actor.branchId },
    include: { cashSession: { select: { closedAt: true } } },
  });
  if (!sale) bad("Venta no encontrada.");
  if (sale.status !== "completed")
    bad("Solo se puede editar una venta vigente.");
  if (Date.now() - new Date(sale.createdAt).getTime() > EDIT_DAYS * 86400000)
    bad("Solo se puede editar una factura hasta 7 días después de la venta.");
  return sale;
}

// Pago que deja una cuenta por cobrar: crédito, contraentrega o una
// transferencia de venta rechazada (M-3, pasó a deuda del cliente).
export const RECEIVABLE_PAYMENT: Prisma.PaymentWhereInput = {
  entryType: "sale",
  OR: [
    { method: { in: ["credit", "cod"] } },
    { method: "transfer", status: "rejected" },
  ],
};

// El mismo criterio de RECEIVABLE_PAYMENT, para un pago ya leído.
export const isReceivableSalePayment = (p: {
  entryType: string;
  method: string;
  status?: string | null;
}) =>
  p.entryType === "sale" &&
  (["credit", "cod"].includes(p.method) ||
    (p.method === "transfer" && p.status === "rejected"));
