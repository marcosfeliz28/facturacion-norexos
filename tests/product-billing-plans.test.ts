import { afterEach, expect, it } from "vitest";
import { BILLING_PLANS, enforcePlanQuota } from "../apps/api/src/billing-plans";
import { tenantScope } from "../apps/api/src/tenant-context";
import { expectedPayment } from "../apps/api/src/platform-billing";

const previous = process.env.PRODUCT_TENANCY;
afterEach(() => {
  if (previous === undefined) delete process.env.PRODUCT_TENANCY;
  else process.env.PRODUCT_TENANCY = previous;
});

it("tiene los cuatro precios y límites mensuales acordados", () => {
  expect(Object.fromEntries(Object.entries(BILLING_PLANS).map(([key, value]) =>
    [key, [value.monthlyDop, value.branches, value.boxes, value.users, value.aiQueries]])))
    .toEqual({
      autoservicio: [1250, 1, 1, 2, 100],
      basico: [2000, 1, 2, 3, 250],
      pro: [4000, 2, 6, 10, 600],
      premium: [7000, 5, 20, 30, 1500],
    });
});

it("cobra con descuento 3 meses −5 %, 6 meses −10 % y 12 meses = 10 mensualidades", () => {
  // Decisión de Marcos (23-nov). Sin descuento en 1, 2, 4, 5 y 7 a 11 meses.
  const table = Object.fromEntries(Object.keys(BILLING_PLANS).map(plan => [plan, {
    m1: expectedPayment(plan, 1, false), m2: expectedPayment(plan, 2, false), m3: expectedPayment(plan, 3, false),
    m5: expectedPayment(plan, 5, false), m6: expectedPayment(plan, 6, false), m11: expectedPayment(plan, 11, false),
    m12: expectedPayment(plan, 12, false), year: expectedPayment(plan, 12, true),
  }]));
  expect(table).toEqual({
    autoservicio: { m1: 1250, m2: 2500, m3: 3562.5, m5: 6250, m6: 6750, m11: 13750, m12: 12500, year: 12500 },
    basico: { m1: 2000, m2: 4000, m3: 5700, m5: 10000, m6: 10800, m11: 22000, m12: 20000, year: 20000 },
    pro: { m1: 4000, m2: 8000, m3: 11400, m5: 20000, m6: 21600, m11: 44000, m12: 40000, year: 40000 },
    premium: { m1: 7000, m2: 14000, m3: 19950, m5: 35000, m6: 37800, m11: 77000, m12: 70000, year: 70000 },
  });
  expect(expectedPayment("no-existe", 3, false)).toBeNull();
});

it("impide aprobar más equipos y crear más usuarios que el plan, pero no bloquea la tienda original", async () => {
  const fake = {
    $queryRaw: async (strings: TemplateStringsArray) => strings[0].startsWith("SELECT plan") ? [{ plan: "autoservicio" }] : [],
    user: { count: async () => 2, findMany: async () => [{ branchId: "main" }] },
    terminal: { count: async () => 1, findMany: async () => [{ branchId: "main" }] },
    branch: { findMany: async () => [{ id: "main" }] },
  };
  process.env.PRODUCT_TENANCY = "required";
  await tenantScope.run({ tenantId: "00000000-0000-0000-0000-000000000002" }, async () => {
    await expect(enforcePlanQuota(fake as any, "users")).rejects.toMatchObject({ status: 409 });
    await expect(enforcePlanQuota(fake as any, "boxes")).rejects.toMatchObject({ status: 409 });
    await expect(enforcePlanQuota(fake as any, "branches", "segunda")).rejects.toMatchObject({ status: 409 });
    await expect(enforcePlanQuota(fake as any, "branches", "main")).resolves.toBeUndefined();
  });
  delete process.env.PRODUCT_TENANCY;
  await expect(enforcePlanQuota(fake as any, "boxes")).resolves.toBeUndefined();
});
