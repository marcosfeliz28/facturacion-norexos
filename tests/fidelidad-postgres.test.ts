// Fidelidad en la caja (pedido de Marcos, 30-nov-2026) contra PostgreSQL real:
// el 10 % se aplica en el servidor como descuento de línea, solo a quien tiene
// cuenta verificada con 5 compras que cuentan, sin tocar precios, sin bajar
// del 15 % de margen, sin sumarse a otro descuento y sin alertas de margen.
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
  `71000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const OWNER = "30000000-0000-4000-8000-000000000002";
const TERMINAL = "30000000-0000-4000-8000-000000000004";
const SELLER = id(10);

// Variantes: precio (con ITBIS) y costo.
const V = {
  normal: { n: 1, price: 2000, cost: 800, name: "Creatina 300 g" },
  floor: { n: 2, price: 2000, cost: 1700, name: "Producto margen 15" },
  cap: { n: 3, price: 2000, cost: 1600, name: "Producto margen 20" },
  protein5: {
    n: 4,
    price: 2000,
    cost: 800,
    name: "Isoflex - ALLMAX - Vanilla / 5 lb",
  },
  protein2: {
    n: 5,
    price: 2000,
    cost: 800,
    name: "Gold Standard 100% Whey - Vanilla / 2 lb",
  },
  nocost: { n: 6, price: 2000, cost: 0, name: "Producto sin costo" },
} as const;
const vid = (k: keyof typeof V) => id(900 + V[k].n);

let t: Awaited<ReturnType<typeof startTiendaApp>>;
let seq = 0;
let bearer = "";
let cashSession = "";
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
// Cuenta verificada creada hace una hora (las compras de la prueba son después).
const account = async (customerId: string, verified = true) => {
  await t.q(
    `INSERT INTO "StoreAccount" (id,email,name,"passwordHash","emailVerifiedAt","customerId","createdAt","updatedAt")
     VALUES ($1::uuid,$2,'Cuenta',$3,$4,$5::uuid,now() - interval '1 hour',now())`,
    unique(),
    `c${seq}@example.invalid`,
    "no-se-usa",
    verified ? new Date() : null,
    customerId,
  );
};
const post = (path: string, body: unknown, token = bearer) =>
  t.http
    .post("/api" + path)
    .set("Authorization", token)
    .send(body);
// Venta que cuenta: 3 × 2,000 (normal) = 6,000 en efectivo.
const qualifying = async (customerId: string) => {
  const r = await post("/sales", {
    offlineUuid: randomUUID(),
    customerId,
    cashSessionId: cashSession,
    items: [{ variantId: vid("normal"), qty: 3 }],
    payments: [{ method: "cash", amount: 6000 }],
  });
  expect(r.status, JSON.stringify(r.body)).toBe(201);
  return r.body;
};
const noBenefit = (r: any) => {
  expect(r.status, JSON.stringify(r.body)).toBe(400);
  expect(String(r.body.message)).toMatch(/beneficio de fidelidad/i);
};
const five = async (customerId: string) => {
  const sales = [];
  for (let i = 0; i < 5; i++) sales.push(await qualifying(customerId));
  return sales;
};
const auditOf = (saleId: string, action: string) =>
  t.q(
    `SELECT * FROM "AuditLog" WHERE entity='sale' AND "entityId"=$1 AND action=$2`,
    saleId,
    action,
  );
const alerts = (saleId: string) =>
  t.q(`SELECT type FROM "Alert" WHERE "entityId"=$1`, saleId);
const priceOf = async (k: keyof typeof V) =>
  Number(
    (await t.q(`SELECT price FROM "Variant" WHERE id=$1::uuid`, vid(k)))[0]
      .price,
  );

beforeAll(async () => {
  process.env.LOYALTY_ENABLED = "true";
  t = await startTiendaApp("nexora_fidelidad");
  const role = id(100);
  await t.q(
    `INSERT INTO "Role" (id,name,permissions,"updatedAt") VALUES ($1::uuid,'Caja',$2::text[],now())`,
    role,
    ["catalog:read", "sale:write", "cash:write", "customers:write"],
  );
  await t.q(
    `INSERT INTO "User" (id,name,email,"passwordHash","pinHash","roleId","branchId","updatedAt")
     VALUES ($1::uuid,'Cajera Fidelidad','cajera-fid@example.invalid','test-only',$2,$3::uuid,'main',now())`,
    SELLER,
    await hash("111111", 4),
    role,
  );
  await t.q(
    `INSERT INTO "AuthSession" (id,"userId","terminalId") VALUES ($1::uuid,$2::uuid,$3::uuid)`,
    id(101),
    SELLER,
    TERMINAL,
  );
  bearer = t.sign(SELLER, id(101));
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
      `INSERT INTO "Variant" (id,"productId",sku,barcode,"costAvg",price,stock,"updatedAt") VALUES ($1::uuid,$2::uuid,$3,$3,$4,$5,100000,now())`,
      id(900 + v.n),
      id(850 + v.n),
      "V-" + k,
      v.cost,
      v.price,
    );
  }
  cashSession = id(300);
  await t.q(
    `INSERT INTO "CashSession" (id,"userId","registerId","openingAmount") VALUES ($1::uuid,$2,$3,0)`,
    cashSession,
    SELLER,
    TERMINAL,
  );
}, 240_000);
afterAll(async () => {
  delete process.env.LOYALTY_ENABLED;
  await t?.stop();
});

const line = (r: any, k: keyof typeof V) =>
  r.body.items.find((i: any) => i.variantId === vid(k));

describe("fidelidad en caja (servidor)", () => {
  it("cliente con 5 compras que cuentan: 10 % en la línea, sin cambiar el precio ni alertar", async () => {
    const c = await customer("Cliente cinco");
    await account(c);
    await five(c);
    const r = await post("/sales", {
      offlineUuid: randomUUID(),
      customerId: c,
      cashSessionId: cashSession,
      items: [{ variantId: vid("normal"), qty: 3 }],
      applyLoyalty: true,
      expectedTotal: 5400,
      payments: [{ method: "cash", amount: 5400 }],
    });
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    expect(Number(r.body.total)).toBe(5400);
    expect(Number(r.body.discountTotal)).toBe(600);
    expect(Number(line(r, "normal").discount)).toBe(600);
    expect(Number(line(r, "normal").unitPrice)).toBe(2000);
    expect(await priceOf("normal")).toBe(2000);
    const audit = await auditOf(r.body.id, "loyalty_discount");
    expect(audit).toHaveLength(1);
    expect(JSON.stringify(audit[0].after)).toContain('"percent":10');
    expect(await alerts(r.body.id)).toEqual([]);
    // Sin pedir motivo ni PIN: no es un descuento manual.
    expect(await auditOf(r.body.id, "discount_approved")).toHaveLength(0);
  });

  it("sin applyLoyalty la venta es igual que siempre (aunque el cliente tenga el beneficio)", async () => {
    const c = await customer("Cliente cinco sin pedir");
    await account(c);
    await five(c);
    const r = await post("/sales", {
      offlineUuid: randomUUID(),
      customerId: c,
      cashSessionId: cashSession,
      items: [{ variantId: vid("normal"), qty: 3 }],
      payments: [{ method: "cash", amount: 6000 }],
    });
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    expect(Number(r.body.total)).toBe(6000);
    expect(Number(r.body.discountTotal)).toBe(0);
  });

  it("si la caja declara el 10 % pero el total esperado no lo incluye, se rechaza", async () => {
    const c = await customer("Cliente total viejo");
    await account(c);
    await five(c);
    const r = await post("/sales", {
      offlineUuid: randomUUID(),
      customerId: c,
      cashSessionId: cashSession,
      items: [{ variantId: vid("normal"), qty: 3 }],
      applyLoyalty: true,
      expectedTotal: 6000,
      payments: [{ method: "cash", amount: 6000 }],
    });
    expect(r.status).toBe(400);
  });

  it("cliente sin cuenta no tiene beneficio", async () => {
    const c = await customer("Cliente sin cuenta");
    await five(c);
    const r = await post("/sales", {
      offlineUuid: randomUUID(),
      customerId: c,
      cashSessionId: cashSession,
      items: [{ variantId: vid("normal"), qty: 3 }],
      applyLoyalty: true,
      payments: [{ method: "cash", amount: 5400 }],
    });
    noBenefit(r);
  });

  it("cuenta sin verificar el correo no tiene beneficio", async () => {
    const c = await customer("Cliente sin verificar");
    await account(c, false);
    await five(c);
    const r = await post("/sales", {
      offlineUuid: randomUUID(),
      customerId: c,
      cashSessionId: cashSession,
      items: [{ variantId: vid("normal"), qty: 3 }],
      applyLoyalty: true,
      payments: [{ method: "cash", amount: 5400 }],
    });
    noBenefit(r);
  });

  it("en la 4.ª compra todavía no hay beneficio", async () => {
    const c = await customer("Cliente cuatro");
    await account(c);
    for (let i = 0; i < 4; i++) await qualifying(c);
    const r = await post("/sales", {
      offlineUuid: randomUUID(),
      customerId: c,
      cashSessionId: cashSession,
      items: [{ variantId: vid("normal"), qty: 3 }],
      applyLoyalty: true,
      payments: [{ method: "cash", amount: 5400 }],
    });
    noBenefit(r);
  });

  it("exactamente 5,000.00, tarjeta, crédito, anuladas y anteriores a la cuenta no cuentan", async () => {
    const c = await customer("Cliente que no cuenta");
    await account(c);
    for (let i = 0; i < 2; i++) await qualifying(c); // 2 válidas
    // 5,000.00 exactos en efectivo: 2.5 × 2,000.
    const exact = await post("/sales", {
      offlineUuid: randomUUID(),
      customerId: c,
      cashSessionId: cashSession,
      items: [{ variantId: vid("normal"), qty: 2.5 }],
      payments: [{ method: "cash", amount: 5000 }],
    });
    expect(exact.status, JSON.stringify(exact.body)).toBe(201);
    // 6,000 con tarjeta.
    const card = await post("/sales", {
      offlineUuid: randomUUID(),
      customerId: c,
      cashSessionId: cashSession,
      items: [{ variantId: vid("normal"), qty: 3 }],
      payments: [
        { method: "card", amount: 6000, cardLast4: "4242", approvalCode: "A1" },
      ],
    });
    expect(card.status, JSON.stringify(card.body)).toBe(201);
    // Mixto efectivo + tarjeta.
    const mixed = await post("/sales", {
      offlineUuid: randomUUID(),
      customerId: c,
      cashSessionId: cashSession,
      items: [{ variantId: vid("normal"), qty: 3 }],
      payments: [
        { method: "cash", amount: 3000 },
        { method: "card", amount: 3000, cardLast4: "4242", approvalCode: "A2" },
      ],
    });
    expect(mixed.status, JSON.stringify(mixed.body)).toBe(201);
    // Una válida anulada y una anterior a la cuenta.
    const voided = await qualifying(c);
    const v = await post(
      "/sales/" + voided.id + "/void",
      {
        reason: "Prueba de anulación",
      },
      t.token,
    );
    expect(v.status, JSON.stringify(v.body)).toBe(201);
    const old = await qualifying(c);
    await t.q(
      `UPDATE "Sale" SET "createdAt" = now() - interval '3 hours' WHERE id=$1::uuid`,
      old.id,
    );
    // Cuenta 2 válidas, 1 con total 5,000.00, 1 tarjeta, 1 mixta, 1 anulada, 1 anterior: 2 en total.
    const r = await post("/sales", {
      offlineUuid: randomUUID(),
      customerId: c,
      cashSessionId: cashSession,
      items: [{ variantId: vid("normal"), qty: 3 }],
      applyLoyalty: true,
      payments: [{ method: "cash", amount: 5400 }],
    });
    noBenefit(r);
    // 3 más completan 5 válidas y entonces sí hay beneficio.
    for (let i = 0; i < 3; i++) await qualifying(c);
    const ok = await post("/sales", {
      offlineUuid: randomUUID(),
      customerId: c,
      cashSessionId: cashSession,
      items: [{ variantId: vid("normal"), qty: 3 }],
      applyLoyalty: true,
      expectedTotal: 5400,
      payments: [{ method: "cash", amount: 5400 }],
    });
    expect(ok.status, JSON.stringify(ok.body)).toBe(201);
  });

  it("si una de las 5 se anula o se devuelve, el beneficio se pierde", async () => {
    const c = await customer("Cliente que pierde");
    await account(c);
    const sales = await five(c);
    const v = await post(
      "/sales/" + sales[0].id + "/void",
      {
        reason: "Prueba de anulación",
      },
      t.token,
    );
    expect(v.status, JSON.stringify(v.body)).toBe(201);
    const body = {
      customerId: c,
      cashSessionId: cashSession,
      // Venta chica (1,800 con el 10 %): no suma como la 6.ª compra.
      items: [{ variantId: vid("normal"), qty: 1 }],
      applyLoyalty: true,
      payments: [{ method: "cash", amount: 1800 }],
    };
    noBenefit(await post("/sales", { ...body, offlineUuid: randomUUID() }));
    // Con otra compra que cuenta vuelve a 5; devolverla otra vez lo quita.
    const extra = await qualifying(c);
    expect(
      (
        await post("/sales", {
          ...body,
          offlineUuid: randomUUID(),
          expectedTotal: 1800,
        })
      ).status,
    ).toBe(201);
    const ret = await post(
      "/returns",
      {
        operationId: randomUUID(),
        saleId: extra.id,
        cashSessionId: cashSession,
        reason: "Cliente devolvió",
        refundMethod: "cash",
        items: [{ saleItemId: extra.items[0].id, qty: 1, restock: true }],
      },
      t.token,
    );
    expect(ret.status, JSON.stringify(ret.body)).toBe(201);
    noBenefit(await post("/sales", { ...body, offlineUuid: randomUUID() }));
  });

  it("proteína de 5 lb queda fuera; la de 2 lb y las demás líneas sí llevan el 10 %", async () => {
    const c = await customer("Cliente proteínas");
    await account(c);
    await five(c);
    const r = await post("/sales", {
      offlineUuid: randomUUID(),
      customerId: c,
      cashSessionId: cashSession,
      items: [
        { variantId: vid("protein5"), qty: 1 },
        { variantId: vid("protein2"), qty: 1 },
        { variantId: vid("normal"), qty: 1 },
      ],
      applyLoyalty: true,
      payments: [{ method: "cash", amount: 5800 }],
    });
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    expect(Number(line(r, "protein5").discount)).toBe(0);
    expect(Number(line(r, "protein2").discount)).toBe(200);
    expect(Number(line(r, "normal").discount)).toBe(200);
    expect(Number(r.body.total)).toBe(5600);
  });

  it("margen: línea al 15 % sin descuento; al 20 % con descuento topado; sin costo, ninguno; nunca bajo 15 %", async () => {
    const c = await customer("Cliente margen");
    await account(c);
    await five(c);
    const r = await post("/sales", {
      offlineUuid: randomUUID(),
      customerId: c,
      cashSessionId: cashSession,
      items: [
        { variantId: vid("floor"), qty: 1 },
        { variantId: vid("cap"), qty: 1 },
        { variantId: vid("nocost"), qty: 1 },
        { variantId: vid("normal"), qty: 1 },
      ],
      applyLoyalty: true,
      payments: [{ method: "cash", amount: 7682.4 }],
    });
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    expect(Number(line(r, "floor").discount)).toBe(0);
    expect(Number(line(r, "nocost").discount)).toBe(0);
    expect(Number(line(r, "normal").discount)).toBe(200);
    const cap = Number(line(r, "cap").discount);
    expect(cap).toBeGreaterThan(0);
    expect(cap).toBeLessThan(200);
    // Cobrado de la línea topada ≥ costo / 0.85 (margen mínimo 15 %).
    expect((2000 - cap - 1600) / (2000 - cap)).toBeGreaterThanOrEqual(0.15);
    expect(await alerts(r.body.id)).toEqual([]);
    // La vista previa de la caja da exactamente lo que cobra el servidor.
    const preview = await post("/loyalty/preview", {
      customerId: c,
      items: [
        { variantId: vid("floor"), qty: 1 },
        { variantId: vid("cap"), qty: 1 },
        { variantId: vid("nocost"), qty: 1 },
        { variantId: vid("normal"), qty: 1 },
      ],
    });
    expect(preview.status, JSON.stringify(preview.body)).toBe(201);
    expect(preview.body.total).toBe(Number(r.body.total));
    expect(
      preview.body.lines.map((l: any) => [l.variantId, l.discount]),
    ).toEqual(
      ["floor", "cap", "nocost", "normal"].map((k) => [
        vid(k as keyof typeof V),
        Number(line(r, k as keyof typeof V).discount),
      ]),
    );
    // Sin costos en la respuesta de la caja.
    expect(JSON.stringify(preview.body)).not.toMatch(/cost/i);
    // Cliente sin beneficio: la vista previa no inventa nada.
    const nobody = await post("/loyalty/preview", {
      customerId: await customer("Cliente sin nada"),
      items: [{ variantId: vid("normal"), qty: 1 }],
    });
    expect(nobody.body).toMatchObject({ eligible: false, lines: [] });
  });

  it("la vista previa coincide con la venta aun con promoción y descuento global", async () => {
    const c = await customer("Cliente promo");
    await account(c);
    await five(c);
    const promo = unique();
    await t.q(
      `INSERT INTO "Promotion" (id,name,type,value,"startsAt","endsAt",scope,"updatedAt") VALUES ($1::uuid,'Promo 12',$2,12,now() - interval '1 day',now() + interval '1 day',$3::jsonb,now())`,
      promo,
      "percent",
      JSON.stringify({ variantId: vid("normal") }),
    );
    try {
      const items = [
        { variantId: vid("normal"), qty: 2 },
        { variantId: vid("cap"), qty: 1 },
        { variantId: vid("protein2"), qty: 1, discountPercent: 3 },
      ];
      const preview = await post("/loyalty/preview", {
        customerId: c,
        items,
        globalDiscount: 2,
      });
      expect(preview.status, JSON.stringify(preview.body)).toBe(201);
      const ownerCash = id(302);
      await t.q(
        `UPDATE "CashSession" SET "closedAt"=now() WHERE "userId"=$1 AND "closedAt" IS NULL`,
        OWNER,
      );
      await t.q(
        `INSERT INTO "CashSession" (id,"userId","registerId","openingAmount") VALUES ($1::uuid,$2,$3,0)`,
        ownerCash,
        OWNER,
        TERMINAL,
      );
      const real = await post(
        "/sales",
        {
          offlineUuid: randomUUID(),
          customerId: c,
          cashSessionId: ownerCash,
          items,
          globalDiscount: 2,
          discountReason: "Prueba de vista previa",
          applyLoyalty: true,
          expectedTotal: preview.body.total,
          payments: [{ method: "cash", amount: preview.body.total }],
        },
        t.token,
      );
      expect(real.status, JSON.stringify(real.body)).toBe(201);
      expect(Number(real.body.total)).toBe(preview.body.total);
    } finally {
      await t.q(`DELETE FROM "Promotion" WHERE id=$1::uuid`, promo);
    }
  });

  it("descuento manual menor se reemplaza por el 10 % (no se suman); el mayor prevalece", async () => {
    const c = await customer("Cliente manual");
    await account(c);
    await five(c);
    const menor = await post("/sales", {
      offlineUuid: randomUUID(),
      customerId: c,
      cashSessionId: cashSession,
      items: [{ variantId: vid("normal"), qty: 3, discountPercent: 4 }],
      discountReason: "Cliente frecuente",
      applyLoyalty: true,
      payments: [{ method: "cash", amount: 5400 }],
    });
    expect(menor.status, JSON.stringify(menor.body)).toBe(201);
    expect(Number(menor.body.discountTotal)).toBe(600);
    // 15 % manual (la administración lo aprueba): prevalece, el 10 % no se suma.
    const owner = id(77);
    const ownerCash = id(301);
    await t.q(
      `UPDATE "CashSession" SET "closedAt"=now() WHERE "userId"=$1 AND "closedAt" IS NULL`,
      OWNER,
    );
    await t.q(
      `INSERT INTO "CashSession" (id,"userId","registerId","openingAmount") VALUES ($1::uuid,$2,$3,0)`,
      ownerCash,
      OWNER,
      TERMINAL,
    );
    void owner;
    const mayor = await post(
      "/sales",
      {
        offlineUuid: randomUUID(),
        customerId: c,
        cashSessionId: ownerCash,
        items: [{ variantId: vid("normal"), qty: 3, discountPercent: 15 }],
        discountReason: "Acuerdo de la dueña",
        applyLoyalty: true,
        payments: [{ method: "cash", amount: 5100 }],
      },
      t.token,
    );
    expect(mayor.status, JSON.stringify(mayor.body)).toBe(201);
    expect(Number(mayor.body.discountTotal)).toBe(900);
  });

  it("apagado el interruptor, applyLoyalty se rechaza y nada cambia", async () => {
    const c = await customer("Cliente interruptor");
    await account(c);
    await five(c);
    delete process.env.LOYALTY_ENABLED;
    try {
      const r = await post("/sales", {
        offlineUuid: randomUUID(),
        customerId: c,
        cashSessionId: cashSession,
        items: [{ variantId: vid("normal"), qty: 3 }],
        applyLoyalty: true,
        payments: [{ method: "cash", amount: 5400 }],
      });
      noBenefit(r);
      const normal = await post("/sales", {
        offlineUuid: randomUUID(),
        customerId: c,
        cashSessionId: cashSession,
        items: [{ variantId: vid("normal"), qty: 3 }],
        payments: [{ method: "cash", amount: 6000 }],
      });
      expect(normal.status).toBe(201);
      expect(Number(normal.body.discountTotal)).toBe(0);
    } finally {
      process.env.LOYALTY_ENABLED = "true";
    }
  });
});
