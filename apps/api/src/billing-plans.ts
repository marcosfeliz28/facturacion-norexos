import { HttpException } from "@nestjs/common";
import { currentTenantId } from "./tenant-context";
import {
  LICENSE_DEVICE_CODE,
  LICENSE_LIMIT_CODE,
  licenseDeviceMessage,
  licenseLimitMessage,
  localLicense,
  perpetualLimits,
  type LicenseLimitResource,
  type LocalLicense,
} from "./local-license";

// Precios de la dueña (25-oct). Pago anual = 10 meses (2 gratis).
export const BILLING_PLANS = {
  autoservicio: { label: "Autoservicio", monthlyDop: 1250, branches: 1, boxes: 1, users: 2, aiQueries: 100 },
  basico: { label: "Básico", monthlyDop: 2000, branches: 1, boxes: 2, users: 3, aiQueries: 250 },
  pro: { label: "Pro", monthlyDop: 4000, branches: 2, boxes: 6, users: 10, aiQueries: 600 },
  premium: { label: "Premium", monthlyDop: 7000, branches: 5, boxes: 20, users: 30, aiQueries: 1500 },
} as const;
export type BillingPlan = keyof typeof BILLING_PLANS;

export function billingPlan(value: string): BillingPlan {
  return Object.prototype.hasOwnProperty.call(BILLING_PLANS, value)
    ? value as BillingPlan
    : "autoservicio";
}

type QuotaDb = {
  user: { count(args: unknown): Promise<number>; findMany(args: unknown): Promise<{ branchId: string }[]> };
  terminal: { count(args: unknown): Promise<number>; findMany(args: unknown): Promise<{ branchId: string }[]> };
  cashSession: { count(args: unknown): Promise<number> };
  branch: { findMany(args: unknown): Promise<{ id: string }[]> };
  $queryRaw: (strings: TemplateStringsArray, ...values: unknown[]) => Promise<unknown>;
};

/** Must run inside the same transaction as the create/approval it protects. */
export async function enforcePlanQuota(
  tx: QuotaDb,
  resource: "users" | "boxes" | "cashBoxes" | "branches",
  newBranch?: string,
) {
  await enforceCloudPlanQuota(tx, resource, newBranch);
  await enforceLicenseLimit(tx as LicenseDb, resource, newBranch);
}

async function enforceCloudPlanQuota(
  tx: QuotaDb,
  resource: "users" | "boxes" | "cashBoxes" | "branches",
  newBranch?: string,
) {
  if (process.env.PRODUCT_TENANCY !== "required") return;
  const tenantId = currentTenantId();
  await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtext(${`plan:${tenantId}`}))::text`;
  // Tenant has no tenantId column, so the generic tenant database proxy cannot
  // build a Prisma tenant.findUnique query. PostgreSQL RLS still scopes this read.
  const tenants = await tx.$queryRaw`SELECT plan FROM "Tenant" WHERE id=${tenantId}::uuid` as { plan: string }[];
  if (tenants.length !== 1) throw new HttpException("Empresa no disponible.", 403);
  const plan = BILLING_PLANS[billingPlan(tenants[0].plan)];
  if (resource === "users") {
    const active = await tx.user.count({ where: { tenantId, active: true, role: { name: { not: "support" } } } });
    if (active >= plan.users) throw new HttpException(`El plan ${plan.label} permite ${plan.users} usuarios activos.`, 409);
  } else if (resource === "boxes") {
    const approved = await tx.terminal.count({ where: { tenantId, approvedAt: { not: null }, revokedAt: null } });
    if (approved >= plan.boxes) throw new HttpException(
      `El plan ${plan.label} permite ${plan.boxes} ${plan.boxes === 1 ? "equipo aprobado" : "equipos aprobados"}. Ve a Configuración → Equipos y quita uno que ya no uses, o cambia de plan en «Plan y facturación».`, 409,
    );
  } else if (resource === "cashBoxes") {
    // Un equipo puede compartirlo más de un cajero (W6). Limitar sólo
    // Terminal aprobados no limita el número de cajas operando a la vez.
    const open = await tx.cashSession.count({ where: { tenantId, closedAt: null } });
    if (open >= plan.boxes) throw new HttpException(
      `El plan ${plan.label} permite ${plan.boxes} ${plan.boxes === 1 ? "caja abierta" : "cajas abiertas"} simultáneamente.`, 409,
    );
  } else {
    // Sucursales activas registradas en "Branch" (la principal siempre cuenta).
    const rows = await tx.branch.findMany({ where: { tenantId, active: true }, select: { id: true } });
    const branches = new Set(["main", ...rows.map(row => row.id)]);
    if (newBranch && !branches.has(newBranch) && branches.size >= plan.branches)
      throw new HttpException(`El plan ${plan.label} permite ${plan.branches} sucursales.`, 409);
  }
}

type LicenseDb = {
  user: { count(args: unknown): Promise<number> };
  terminal: { count(args: unknown): Promise<number> };
  branch: { findMany(args: unknown): Promise<{ id: string }[]> };
};
/** Uso actual de la licencia de pago único (mismo criterio que los cupos del plan). */
export async function licenseUsage(tx: LicenseDb) {
  const users = await tx.user.count({ where: { active: true, role: { name: { not: "support" } } } });
  const boxes = await tx.terminal.count({ where: { approvedAt: { not: null }, revokedAt: null } });
  const rows = await tx.branch.findMany({ where: { active: true }, select: { id: true } });
  const branchIds = [...new Set(["main", ...rows.map((row) => row.id)])];
  return { users, boxes, branches: branchIds.length, branchIds };
}
/**
 * Altas que la licencia de pago único limita: usuarios activos, cajas (equipos
 * aprobados) y sucursales. Sin `newBranch` se trata como alta de sucursal nueva;
 * con uno ya existente no cuenta. Sin licencia v3 no hace nada.
 */
export async function enforceLicenseLimit(
  tx: LicenseDb,
  resource: "users" | "boxes" | "cashBoxes" | "branches",
  newBranch?: string,
  license: LocalLicense | undefined = localLicense(),
) {
  if (resource === "cashBoxes") return;
  const aviso = licenseDeviceMessage(license);
  if (aviso) throw new HttpException({ message: aviso, code: LICENSE_DEVICE_CODE }, 409);
  const limits = perpetualLimits(license);
  if (!limits) return;
  const usage = await licenseUsage(tx);
  if (resource === "branches" && newBranch && usage.branchIds.includes(newBranch)) return;
  const message = licenseLimitMessage(limits, resource as LicenseLimitResource, usage[resource]);
  if (message) throw new HttpException({ message, code: LICENSE_LIMIT_CODE }, 409);
}
