// Fidelidad: arreglos de la revisión (30-nov-2026) contra PostgreSQL real.
//  - M2: la vista previa de la caja y la venta usan UNA sola función de precio
//    (`priceSaleLine`): mismo descuento por línea y mismo total, y errores 400
//    limpios (nunca TypeError/500).
//  - M4: una venta con 10 % en unas líneas y promoción/manual en otras no queda
//    marcada «loyalty» completa: la parte que no es fidelidad cuenta para
//    «muchos descuentos del día».
//  - Casos que faltaban: venta offline con applyLoyalty, pago mixto
//    efectivo+tarjeta, transferencia pendiente mezclada con efectivo y combos
//    con costo.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import { createRequire } from "node:module";
import { join, resolve } from "node:path";
import { startTiendaApp } from "./setup/tienda-pg-app";

const root = resolve(import.meta.dirname, "..");
const { hash } = createRequire(join(root, "apps/api/package.json"))(
  "bcryptjs",
) as { hash: (s: string, n: number) => Promise<string> };

const id = (n: number) =>
  `72000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const OWNER = "30000000-0000-4000-8000-000000000002";
const TERMINAL = "30000000-0000-4000-8000-000000000004";
const SELLER = id(10);
const SELLER2 = id(11);

const V = {
  normal: { n: 1, price: 2000, cost: 800, name: "Creatina 300 g" },
  cap: { n: 3, price: 2000, cost: 1600, name: "Producto margen 20" },
  protein5: {
    n: 4,
    price: 2000,
    cost: 800,
    name: "Isoflex - ALLMAX - Vanilla / 5 lb",
  },
  combo: { n: 7, price: 3000, cost: 0, name: "Combo Creatina + Margen 20" },
  orphan: { n: 8, price: 3000, cost: 0, name: "Combo con componente ajeno" },
  foreign: {
    n: 9,
    price: 1000,
    cost: 500,
    name: "Componente de otra sucursal",
  },
} as const;
const vid = (k: keyof typeof V) => id(900 + V[k].n);

let t: Awaited<ReturnType<typeof startTiendaApp>>;
let seq = 0;
let bearer = "";
let bearer2 = "";
let cashSession = "";
let cashSession2 = "";
let ownerCash = "";
let benefit = ""; // cliente con el beneficio
const unique = () => id(5000 + ++seq);

const customer = async (name: string) => {
  const cid = unique();
  await t.q(
    `INSERT INTO "Customer" (id,name,"updatedAt") VALUES ($1::uuid,$2,now())`,
    cid,
    name,
  );
  return cid;
};
const account = async (customerId: string) => {
  await t.q(
    `INSERT INTO "StoreAccount" (id,email,name,"passwordHash","emailVerifiedAt","customerId","createdAt","updatedAt")
     VALUES ($1::uuid,$2,'Cuenta',$3,now(),$4::uuid,now() - interval '1 hour',now())`,
    unique(),
    `c${seq}@example.invalid`,
    "no-se-usa",
    customerId,
  );
};
const post = (path: string, body: unknown, token = bearer) =>
  t.http
    .post("/api" + path)
    .set("Authorization", token)
    .send(body);
const qualifying = async (customerId: string, payments?: any[]) => {
  const r = await post("/sales", {
    offlineUuid: randomUUID(),
    customerId,
    cashSessionId: cashSession,
    items: [{ variantId: vid("normal"), qty: 3 }],
    payments: payments ?? [{ method: "cash", amount: 6000 }],
  });
  expect(r.status, JSON.stringify(r.body)).toBe(201);
  return r.body;
};
const five = async (customerId: string) => {
  for (let i = 0; i < 5; i++) await qualifying(customerId);
};
const setSettings = (patch: Record<string, unknown>) =>
  t.q(
    `UPDATE "Settings" SET data = data || $1::jsonb WHERE id='main'`,
    JSON.stringify(patch),
  );
const eligibleNow = async (customerId: string) =>
  (
    await t.http
      .get("/api/loyalty/customers/" + customerId)
      .set("Authorization", bearer)
  ).body.eligible as boolean;

beforeAll(async () => {
  process.env.LOYALTY_ENABLED = "true";
  t = await startTiendaApp("nexora_fidelidad_vista");
  const role = id(100);
  await t.q(
    `INSERT INTO "Role" (id,name,permissions,"updatedAt") VALUES ($1::uuid,'Caja',$2::text[],now())`,
    role,
    ["catalog:read", "sale:write", "cash:write", "customers:write"],
  );
  for (const [n, user, session] of [
    [SELLER, "uno", id(101)],
    [SELLER2, "dos", id(102)],
  ] as const) {
    await t.q(
      `INSERT INTO "User" (id,name,email,"passwordHash","pinHash","roleId","branchId","updatedAt")
       VALUES ($1::uuid,$2,$3,'test-only',$4,$5::uuid,'main',now())`,
      n,
      "Cajera " + user,
      `cajera-${user}-vista@example.invalid`,
      await hash("111111", 4),
      role,
    );
    await t.q(
      `INSERT INTO "AuthSession" (id,"userId","terminalId") VALUES ($1::uuid,$2::uuid,$3::uuid)`,
      session,
      n,
      TERMINAL,
    );
  }
  bearer = t.sign(SELLER, id(101));
  bearer2 = t.sign(SELLER2, id(102));
  await t.q(
    `INSERT INTO "Settings" (id,data,"updatedAt") VALUES ('main',$1::jsonb,now())`,
    JSON.stringify({
      name: "Negocio Fidelidad",
      legalId: "",
      address: "Calle 1",
      phone: "8095550000",
      currency: "DOP",
      taxIncluded: true,
      sellerDiscountLimit: 10,
      cardFeePercent: 0,
      returnDays: 30,
      idleDays: 60,
      expiryDays: 60,
      lowMargin: 15,
      cashDifferenceLimit: 100,
      receiptWidth: "80",
      sessionTimeoutMinutes: 30,
    }),
  );
  await t.q(
    `INSERT INTO "Category" (id,name,"updatedAt") VALUES ($1::uuid,'Suplementos',now())`,
    id(800),
  );
  for (const [k, v] of Object.entries(V)) {
    await t.q(
      `INSERT INTO "Product" (id,name,sku,"categoryId","taxRate","updatedAt") VALUES ($1::uuid,$2,$3,$4::uuid,18,now())`,
      id(850 + v.n),
      v.name,
      "P-" + k,
      id(800),
    );
    await t.q(
      `INSERT INTO "Variant" (id,"productId",sku,barcode,"costAvg",price,stock,"branchId","updatedAt") VALUES ($1::uuid,$2::uuid,$3,$3,$4,$5,100000,$6,now())`,
      id(900 + v.n),
      id(850 + v.n),
      "V-" + k,
      v.cost,
      v.price,
      k === "foreign" ? "otra" : "main",
    );
  }
  // Combo: Creatina (costo 800) + Producto margen 20 (costo 1,600) = costo 2,400.
  for (const [kit, comp] of [
    ["combo", "normal"],
    ["combo", "cap"],
    ["orphan", "normal"],
    ["orphan", "foreign"],
  ] as const)
    await t.q(
      `INSERT INTO "KitComponent" (id,"kitVariantId","componentVariantId",qty) VALUES ($1::uuid,$2::uuid,$3::uuid,1)`,
      unique(),
      vid(kit),
      vid(comp),
    );
  for (const [sid, user, reg] of [
    [id(300), SELLER, TERMINAL],
    [id(301), SELLER2, TERMINAL],
    [id(302), OWNER, TERMINAL],
  ] as const)
    await t.q(
      `INSERT INTO "CashSession" (id,"userId","registerId","openingAmount") VALUES ($1::uuid,$2,$3,0)`,
      sid,
      user,
      reg,
    );
  [cashSession, cashSession2, ownerCash] = [id(300), id(301), id(302)];
  benefit = await customer("Cliente con beneficio");
  await account(benefit);
  await five(benefit);
}, 240_000);
afterAll(async () => {
  delete process.env.LOYALTY_ENABLED;
  await t?.stop();
});

type Scenario = {
  items: any[];
  globalDiscount?: number;
  taxIncluded?: boolean;
  promo?: { variant: keyof typeof V; percent: number };
};
// Vista previa y venta del mismo carrito: mismo descuento por línea y mismo total.
const parity = async (s: Scenario) => {
  const promo = unique();
  if (s.taxIncluded === false) await setSettings({ taxIncluded: false });
  if (s.promo)
    await t.q(
      `INSERT INTO "Promotion" (id,name,type,value,"startsAt","endsAt",scope,"updatedAt") VALUES ($1::uuid,'Promo prueba','percent',$2,now() - interval '1 day',now() + interval '1 day',$3::jsonb,now())`,
      promo,
      s.promo.percent,
      JSON.stringify({ variantId: vid(s.promo.variant) }),
    );
  try {
    const globalDiscount = s.globalDiscount ?? 0;
    const preview = await post("/loyalty/preview", {
      customerId: benefit,
      items: s.items,
      globalDiscount,
    });
    expect(preview.status, JSON.stringify(preview.body)).toBe(201);
    const real = await post(
      "/sales",
      {
        offlineUuid: randomUUID(),
        customerId: benefit,
        cashSessionId: ownerCash,
        items: s.items,
        globalDiscount,
        ...(globalDiscount || s.items.some((i) => i.discountPercent)
          ? { discountReason: "Prueba de igualdad" }
          : {}),
        applyLoyalty: true,
        expectedTotal: preview.body.total,
        payments: [{ method: "cash", amount: preview.body.total }],
      },
      t.token,
    );
    expect(real.status, JSON.stringify(real.body)).toBe(201);
    expect(Number(real.body.total)).toBe(preview.body.total);
    expect(preview.body.lines).toHaveLength(real.body.items.length);
    preview.body.lines.forEach((l: any, i: number) => {
      expect(real.body.items[i].variantId).toBe(l.variantId);
      expect(Number(real.body.items[i].discount)).toBe(l.discount);
    });
    return { preview: preview.body, real: real.body };
  } finally {
    if (s.promo) await t.q(`DELETE FROM "Promotion" WHERE id=$1::uuid`, promo);
    if (s.taxIncluded === false) await setSettings({ taxIncluded: true });
  }
};

describe("M2: vista previa = venta (una sola función de precio)", () => {
  // Pruebas de caracterización: el cálculo ya coincidía; ahora lo garantiza el
  // código compartido.
  it("descuento global + manual por línea (ITBIS incluido)", async () => {
    await parity({
      globalDiscount: 2,
      items: [
        { variantId: vid("normal"), qty: 2 },
        { variantId: vid("cap"), qty: 1, discountPercent: 3 },
        { variantId: vid("protein5"), qty: 1, discountAmount: 50 },
      ],
    });
  });
  it("promoción mayor que el 10 % en una línea y menor en otra", async () => {
    const { real } = await parity({
      promo: { variant: "normal", percent: 12 },
      items: [
        { variantId: vid("normal"), qty: 2 },
        { variantId: vid("cap"), qty: 1 },
      ],
    });
    expect(Number(real.items[0].discount)).toBe(480); // 12 % de 4,000
  });
  it("combo con costo: el tope usa la suma del costo de sus componentes", async () => {
    const { real } = await parity({
      items: [{ variantId: vid("combo"), qty: 2 }],
    });
    // Precio 3,000 y costo 2,400: margen 20 %; con 10 % quedaría 11 %.
    const per = Number(real.items[0].discount) / 2;
    expect(per).toBeGreaterThan(0);
    expect(per).toBeLessThan(300);
    expect((3000 - per - 2400) / (3000 - per)).toBeGreaterThanOrEqual(0.15);
  });
  it("ITBIS no incluido: igual y el tope mide antes del ITBIS", async () => {
    const { real } = await parity({
      taxIncluded: false,
      items: [
        { variantId: vid("cap"), qty: 1 },
        { variantId: vid("normal"), qty: 1 },
        { variantId: vid("combo"), qty: 1 },
      ],
    });
    // cap: precio 2,000 sin ITBIS y costo 1,600 (margen real 20 %).
    const cap = Number(real.items[0].discount);
    expect((2000 - cap - 1600) / (2000 - cap)).toBeGreaterThanOrEqual(0.15);
    expect(cap).toBeCloseTo(117.6, 1); // con el defecto daba 200 (10 %)
    expect(Number(real.items[1].discount)).toBe(200);
  });
  it("descuento por monto mayor que el importe de la línea: 400 limpio (como la venta)", async () => {
    const items = [{ variantId: vid("normal"), qty: 1, discountAmount: 5000 }];
    const preview = await post("/loyalty/preview", {
      customerId: benefit,
      items,
    });
    expect(preview.status, JSON.stringify(preview.body)).toBe(400);
    expect(String(preview.body.message)).toMatch(/supera el importe/i);
    const real = await post("/sales", {
      offlineUuid: randomUUID(),
      customerId: benefit,
      cashSessionId: cashSession,
      items,
      payments: [{ method: "cash", amount: 100 }],
    });
    expect(real.status).toBe(400);
  });
  it("combo al que le falta un componente: 400 limpio, no 500", async () => {
    const preview = await post("/loyalty/preview", {
      customerId: benefit,
      items: [{ variantId: vid("orphan"), qty: 1 }],
    });
    expect(preview.status, JSON.stringify(preview.body)).toBe(400);
    expect(String(preview.body.message)).toMatch(/componente/i);
  });
});

describe("M4: descuento de fidelidad mezclado con otros descuentos", () => {
  const countAlerts = async () =>
    (
      await t.q(
        `SELECT key FROM "Alert" WHERE key LIKE $1`,
        "discount-count:" + SELLER2 + ":%",
      )
    ).length;
  const dry = async (items: any[]) => {
    const preview = await post("/loyalty/preview", {
      customerId: benefit,
      items,
    });
    expect(preview.status, JSON.stringify(preview.body)).toBe(201);
    return preview.body.total as number;
  };
  const sell = async (items: any[], extra: Record<string, unknown> = {}) => {
    const total = await dry(items);
    return post(
      "/sales",
      {
        offlineUuid: randomUUID(),
        customerId: benefit,
        cashSessionId: cashSession2,
        items,
        applyLoyalty: true,
        expectedTotal: total,
        payments: [{ method: "cash", amount: total }],
        ...extra,
      },
      bearer2,
    );
  };
  it("solo fidelidad: queda «loyalty» y no cuenta; con fidelidad + promoción cuenta la parte que no es fidelidad", async () => {
    await setSettings({ unusualDiscountCount: 1 });
    const promo = unique();
    try {
      // Solo fidelidad.
      const pure = await sell([{ variantId: vid("normal"), qty: 1 }]);
      expect(pure.status, JSON.stringify(pure.body)).toBe(201);
      expect(pure.body.discountRule).toBe("loyalty");
      expect(await countAlerts()).toBe(0);
      // Fidelidad en una línea y promoción (la proteína de 5 lb queda fuera de
      // la fidelidad pero sí lleva la promoción).
      await t.q(
        `INSERT INTO "Promotion" (id,name,type,value,"startsAt","endsAt",scope,"updatedAt") VALUES ($1::uuid,'Promo 12','percent',12,now() - interval '1 day',now() + interval '1 day',$2::jsonb,now())`,
        promo,
        JSON.stringify({ variantId: vid("protein5") }),
      );
      const mixed = await sell([
        { variantId: vid("normal"), qty: 1 },
        { variantId: vid("protein5"), qty: 1 },
      ]);
      expect(mixed.status, JSON.stringify(mixed.body)).toBe(201);
      expect(Number(mixed.body.items[0].discount)).toBe(200); // fidelidad
      expect(Number(mixed.body.items[1].discount)).toBe(240); // promoción
      expect(mixed.body.discountRule).not.toBe("loyalty");
      expect(await countAlerts()).toBe(1);
    } finally {
      await t.q(`DELETE FROM "Promotion" WHERE id=$1::uuid`, promo);
      await setSettings({ unusualDiscountCount: 10 });
    }
  });
  it("manual pedido que la fidelidad desplaza en todas las líneas: sigue contando como descuento pedido", async () => {
    // Decisión documentada: la cajera pidió un descuento (con motivo), así que
    // la regla es la del descuento pedido, nunca «loyalty».
    const r = await sell(
      [{ variantId: vid("normal"), qty: 1, discountPercent: 4 }],
      {
        discountReason: "Cliente frecuente",
      },
    );
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    expect(Number(r.body.items[0].discount)).toBe(200);
    expect(r.body.discountRule).toBe("cashier_limit");
  });
});

describe("casos que faltaban", () => {
  it("venta offline con applyLoyalty: rechazada (no se puede comprobar el beneficio)", async () => {
    await setSettings({ allowOfflineSales: true });
    try {
      const r = await post("/sales/sync", {
        sales: [
          {
            offlineUuid: randomUUID(),
            customerId: benefit,
            cashSessionId: cashSession,
            capturedAt: new Date().toISOString(),
            items: [{ variantId: vid("normal"), qty: 1 }],
            applyLoyalty: true,
            payments: [{ method: "cash", amount: 1800 }],
          },
        ],
      });
      expect(r.status, JSON.stringify(r.body)).toBe(201);
      expect(r.body.results[0].status).toBe("conflict");
      expect(String(r.body.results[0].message)).toMatch(
        /beneficio de fidelidad/i,
      );
    } finally {
      await setSettings({ allowOfflineSales: false });
    }
  });

  it("pago mixto efectivo + tarjeta a nivel de venta no cuenta para las 5", async () => {
    const c = await customer("Cliente mixto tarjeta");
    await account(c);
    for (let i = 0; i < 4; i++) await qualifying(c);
    await qualifying(c, [
      { method: "cash", amount: 3000 },
      { method: "card", amount: 3000, cardLast4: "4242", approvalCode: "M1" },
    ]);
    expect(await eligibleNow(c)).toBe(false);
    await qualifying(c); // la 5.ª válida
    expect(await eligibleNow(c)).toBe(true);
  });

  it("transferencia pendiente mezclada con efectivo no cuenta hasta que se verifica", async () => {
    const c = await customer("Cliente transferencia pendiente");
    await account(c);
    for (let i = 0; i < 4; i++) await qualifying(c);
    const mixed = await qualifying(c, [
      { method: "cash", amount: 3000 },
      {
        method: "transfer",
        amount: 3000,
        bank: "Banco Prueba",
        reference: "R-1",
      },
    ]);
    const pending = mixed.payments.find((p: any) => p.method === "transfer");
    expect(pending.status).not.toBe("ok");
    expect(await eligibleNow(c)).toBe(false);
    const verify = await post(
      "/payments/" + pending.id + "/verify",
      {},
      t.token,
    );
    expect(verify.status, JSON.stringify(verify.body)).toBe(201);
    expect(await eligibleNow(c)).toBe(true);
  });

  it("combos con costo: sin costo en un componente, el combo no recibe el 10 %", async () => {
    await t.q(`UPDATE "Variant" SET "costAvg"=0 WHERE id=$1::uuid`, vid("cap"));
    try {
      const preview = await post("/loyalty/preview", {
        customerId: benefit,
        items: [{ variantId: vid("combo"), qty: 1 }],
      });
      expect(preview.status, JSON.stringify(preview.body)).toBe(201);
      expect(preview.body.lines[0].loyaltyPercent).toBe(0);
      expect(preview.body.total).toBe(3000);
    } finally {
      await t.q(
        `UPDATE "Variant" SET "costAvg"=1600 WHERE id=$1::uuid`,
        vid("cap"),
      );
    }
  });
});
