// Auditoría de rendimiento (18-dic-2026). Reglas de la dueña: quitar consultas
// N+1, indexar las columnas de búsqueda y orden, guardar en memoria lo que casi
// no cambia. El comportamiento no cambia: cada refactor se compara aquí con la
// versión anterior (copiada tal cual) sobre los mismos datos.
//
// 1. planCasa (levantamiento de Casa): número fijo de consultas, mismo plan.
// 2. previewInventory: una sola lectura de categorías, mismo resultado.
// 3. Matriz de variantes: un INSERT, mismo orden.
// 4. Vigilante GV: una lectura de cajeras, mismos avisos.
// 5. Ajustes del AuthGuard en memoria (TtlCache), sin cachear usuario/sesión.
// 6. Índices: schema.prisma ↔ migración ↔ consultas reales de apps/api/src, y
//    la migración contra PostgreSQL real (embebido o NEXORA_TEST_PG_URL).
import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { createRequire } from "node:module";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import EmbeddedPostgres from "embedded-postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { planCasa } from "../apps/api/src/inventory-import";
import {
  previewInventory,
  type Row,
} from "../apps/api/src/inventory-import-core";
import {
  AUTH_SETTINGS_BYPASS_MS,
  AUTH_SETTINGS_TTL_MS,
  AuthGuard,
  AuthSettingsCache,
  audit,
  settingsChanged,
} from "../apps/api/src/common";
import { TtlCache } from "../apps/api/src/public-catalog-core";
import { CatalogController } from "../apps/api/src/catalog";
import { GvCajaVigilante } from "../apps/api/src/gv-vigilante";

const root = resolve(fileURLToPath(new URL("..", import.meta.url)));
const apiRequire = createRequire(join(root, "apps", "api", "package.json"));
const { Prisma } = apiRequire("@prisma/client");
const Decimal = Prisma.Decimal;
const read = (path: string) => readFileSync(join(root, path), "utf8");

// ───────────────────────── 1. planCasa ─────────────────────────
const BRANCH = "main";
const HOME = { id: "home-1", branchId: BRANCH, kind: "home", active: true };

type FakeVariant = {
  id: string;
  sku: string;
  barcode: string;
  branchId: string;
  stock: any;
  costAvg: any;
  product: {
    category: { requiresLot: boolean; requiresExpiry: boolean };
  };
};
type FakeData = {
  home: typeof HOME | null;
  variants: FakeVariant[];
  products: { sku: string }[];
  categories: {
    id: string;
    name: string;
    branchId: string;
    requiresLot: boolean;
    requiresExpiry: boolean;
  }[];
  stocks: { variantId: string; warehouseId: string; qty: any }[];
  lots: { variantId: string; warehouseId: string; qty: any }[];
};

/** Base en memoria que responde a las consultas de la versión vieja y la nueva. */
function casaDb(data: FakeData) {
  const calls: string[] = [];
  const log = (name: string) => calls.push(name);
  const inList = (cond: any, value: string) =>
    cond && typeof cond === "object" && "in" in cond
      ? cond.in.includes(value)
      : cond === value;
  return {
    calls,
    warehouse: {
      findUnique: async () => {
        log("warehouse.findUnique");
        return data.home;
      },
    },
    variant: {
      findFirst: async ({ where }: any) => {
        log("variant.findFirst");
        return (
          data.variants.find(
            (v) => v.sku === where.sku && v.branchId === where.branchId,
          ) ?? null
        );
      },
      findUnique: async ({ where }: any) => {
        log("variant.findUnique");
        return (
          data.variants.find((v) =>
            "sku" in where ? v.sku === where.sku : v.barcode === where.barcode,
          ) ?? null
        );
      },
      findMany: async ({ where, select }: any) => {
        log("variant.findMany");
        const found = data.variants.filter((v) =>
          "sku" in where
            ? inList(where.sku, v.sku)
            : inList(where.barcode, v.barcode),
        );
        return select?.barcode
          ? found.map((v) => ({ barcode: v.barcode }))
          : found;
      },
    },
    product: {
      findUnique: async ({ where }: any) => {
        log("product.findUnique");
        return data.products.find((p) => p.sku === where.sku) ?? null;
      },
      findMany: async ({ where }: any) => {
        log("product.findMany");
        return data.products.filter((p) => inList(where.sku, p.sku));
      },
    },
    category: {
      findUnique: async ({ where }: any) => {
        log("category.findUnique");
        return data.categories.find((c) => c.name === where.name) ?? null;
      },
      findMany: async ({ where }: any) => {
        log("category.findMany");
        return data.categories.filter((c) => inList(where.name, c.name));
      },
    },
    variantStock: {
      findUnique: async ({ where }: any) => {
        log("variantStock.findUnique");
        const k = where.variantId_warehouseId;
        return (
          data.stocks.find(
            (s) =>
              s.variantId === k.variantId && s.warehouseId === k.warehouseId,
          ) ?? null
        );
      },
      findMany: async ({ where }: any) => {
        log("variantStock.findMany");
        return data.stocks
          .filter(
            (s) =>
              s.warehouseId === where.warehouseId &&
              inList(where.variantId, s.variantId),
          )
          .map((s) => ({ variantId: s.variantId, qty: s.qty }));
      },
    },
    lotStock: {
      // Como PostgreSQL: suma exacta en decimal, null sin filas.
      aggregate: async ({ where }: any) => {
        log("lotStock.aggregate");
        const rows = data.lots.filter(
          (l) =>
            l.warehouseId === where.warehouseId &&
            l.variantId === where.lot.variantId,
        );
        return {
          _sum: {
            qty: rows.length
              ? rows.reduce((s, l) => s.plus(l.qty), new Decimal(0))
              : null,
          },
        };
      },
      findMany: async ({ where }: any) => {
        log("lotStock.findMany");
        return data.lots
          .filter(
            (l) =>
              l.warehouseId === where.warehouseId &&
              inList(where.lot.variantId, l.variantId),
          )
          .map((l) => ({ qty: l.qty, lot: { variantId: l.variantId } }));
      },
    },
  };
}

/** casaPlan ANTES del cambio (una consulta por fila), copiado tal cual. */
async function oldPlanCasa(tx: any, rows: Row[], actor: { branchId: string }) {
  const home = await tx.warehouse.findUnique({
    where: { branchId_kind: { branchId: actor.branchId, kind: "home" } },
  });
  if (!home || !home.active)
    throw new Error("El almacén Casa no está disponible.");
  const problems: { row?: number; message: string }[] = [];
  const changes = [];
  const seen = new Set<string>();
  const newBarcodes = new Set<string>();
  for (const row of rows) {
    if (seen.has(row.id)) {
      problems.push({
        row: row.line,
        message: `El ID ${row.id} está repetido en el Excel.`,
      });
      continue;
    }
    seen.add(row.id);
    const variant = await tx.variant.findFirst({
      where: { sku: row.id, branchId: actor.branchId },
      include: { product: { include: { category: true } } },
    });
    if (!variant) {
      const barcode = row.barcode ?? row.id;
      if (newBarcodes.has(barcode)) {
        problems.push({
          row: row.line,
          message: `El código de barras ${barcode} está repetido en productos nuevos del Excel.`,
        });
        continue;
      }
      newBarcodes.add(barcode);
      const skuTaken = await tx.variant.findUnique({ where: { sku: row.id } });
      const barcodeTaken = await tx.variant.findUnique({
        where: { barcode: row.barcode ?? row.id },
      });
      const productTaken = await tx.product.findUnique({
        where: { sku: "INV-" + row.id },
      });
      const category = await tx.category.findUnique({
        where: { name: row.category },
      });
      if (
        skuTaken ||
        barcodeTaken ||
        productTaken ||
        (category && category.branchId !== actor.branchId)
      ) {
        problems.push({
          row: row.line,
          message: `El ID, código o categoría de ${row.id} ya está usado por otro producto o sucursal.`,
        });
        continue;
      }
      if ((category?.requiresLot || category?.requiresExpiry) && row.qty > 0) {
        problems.push({
          row: row.line,
          message: `${row.id} exige lote. Registra su existencia por lote en Casa.`,
        });
        continue;
      }
      changes.push({
        row,
        variantId: null as string | null,
        before: 0,
        after: row.qty,
        store: 0,
        costAvg: row.cost,
      });
      continue;
    }
    if (
      (variant.product.category.requiresLot ||
        variant.product.category.requiresExpiry) &&
      row.qty > 0
    ) {
      problems.push({
        row: row.line,
        message: `${row.id} exige lote. Registra el conteo por lote en Casa.`,
      });
      continue;
    }
    const current = Number(
      (
        await tx.variantStock.findUnique({
          where: {
            variantId_warehouseId: {
              variantId: variant.id,
              warehouseId: home.id,
            },
          },
        })
      )?.qty ?? 0,
    );
    const tracked = Number(
      (
        await tx.lotStock.aggregate({
          where: { warehouseId: home.id, lot: { variantId: variant.id } },
          _sum: { qty: true },
        })
      )._sum.qty ?? 0,
    );
    if (row.qty < tracked) {
      problems.push({
        row: row.line,
        message: `${row.id}: el conteo queda por debajo de los lotes de Casa.`,
      });
      continue;
    }
    changes.push({
      row,
      variantId: variant.id as string | null,
      before: current,
      after: row.qty,
      store: Number(variant.stock),
      costAvg: Number(variant.costAvg),
    });
  }
  const state = createHash("sha256")
    .update(
      JSON.stringify(
        changes.map((x) => [
          x.variantId ?? x.row.id,
          x.before,
          x.after,
          x.store,
          x.costAvg,
          x.row.cost,
        ]),
      ),
    )
    .digest("hex");
  return { home, changes, problems, state };
}

// Generador determinista (mulberry32) de escenarios con todos los casos.
function rng(seed: number) {
  return () => {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
function scenario(seed: number, size: number) {
  const r = rng(seed);
  const pick = <T>(list: T[]) => list[Math.floor(r() * list.length)];
  const categories = [
    {
      id: "c1",
      name: "Fajas",
      branchId: BRANCH,
      requiresLot: false,
      requiresExpiry: false,
    },
    {
      id: "c2",
      name: "Vitaminas",
      branchId: BRANCH,
      requiresLot: true,
      requiresExpiry: false,
    },
    {
      id: "c3",
      name: "Cremas",
      branchId: BRANCH,
      requiresLot: false,
      requiresExpiry: true,
    },
    {
      id: "c4",
      name: "Otra",
      branchId: "sucursal-2",
      requiresLot: false,
      requiresExpiry: false,
    },
  ];
  const names = [...categories.map((c) => c.name), "Nueva", "Nueva 2"];
  const variants: FakeVariant[] = [];
  const stocks: FakeData["stocks"] = [];
  const lots: FakeData["lots"] = [];
  const products: { sku: string }[] = [];
  for (let i = 0; i < size; i++) {
    const roll = r();
    const sku = "P" + i;
    if (roll < 0.45) {
      const id = "v" + i;
      variants.push({
        id,
        sku,
        barcode: "B" + i,
        branchId: r() < 0.85 ? BRANCH : "sucursal-2",
        stock: new Decimal((Math.floor(r() * 50) / 4).toFixed(3)),
        costAvg: new Decimal((r() * 900).toFixed(2)),
        product: {
          category: {
            requiresLot: r() < 0.15,
            requiresExpiry: r() < 0.1,
          },
        },
      });
      if (r() < 0.7)
        stocks.push({
          variantId: id,
          warehouseId: r() < 0.9 ? HOME.id : "tienda",
          qty: new Decimal((Math.floor(r() * 40) / 8).toFixed(3)),
        });
      // Lotes con decimales que en float no suman exacto (0.1 + 0.2).
      const nLots = Math.floor(r() * 3);
      for (let k = 0; k < nLots; k++)
        lots.push({
          variantId: id,
          warehouseId: r() < 0.85 ? HOME.id : "tienda",
          qty: new Decimal(pick(["0.1", "0.2", "0.3", "1.125", "2", "0"])),
        });
    } else if (roll < 0.55) products.push({ sku: "INV-" + sku });
    else if (roll < 0.62)
      variants.push({
        id: "x" + i,
        sku: "otro-" + i,
        barcode: pick(["P" + i, "C" + i, "B" + (i + 1)]),
        branchId: BRANCH,
        stock: new Decimal(0),
        costAvg: new Decimal(0),
        product: { category: { requiresLot: false, requiresExpiry: false } },
      });
  }
  const rows: Row[] = [];
  for (let i = 0; i < size; i++) {
    const id = r() < 0.08 && i > 0 ? "P" + Math.floor(r() * i) : "P" + i;
    rows.push({
      id,
      ref: null,
      name: "Producto " + id,
      barcode:
        r() < 0.5
          ? null
          : pick(["C" + i, "C" + Math.floor(r() * size), "B" + i]),
      category: pick(names),
      qty: pick([0, 0.3, 0.30000000000000004, 1, 2.5, 3, 10]),
      cost: Math.round(r() * 50000) / 100,
      price: Math.round(r() * 90000) / 100,
      line: i + 2,
    });
  }
  return {
    rows,
    data: {
      home: HOME,
      variants,
      products,
      categories,
      stocks,
      lots,
    } as FakeData,
  };
}
const strip = (plan: any) => JSON.parse(JSON.stringify(plan));

describe("planCasa · mismo plan que la versión de una consulta por fila", () => {
  for (const [seed, size] of [
    [1, 5],
    [2, 20],
    [3, 60],
    [4, 120],
    [5, 250],
    [6, 400],
  ] as const)
    it(`escenario ${seed} (${size} filas): cambios, problemas y huella idénticos`, async () => {
      const { rows, data } = scenario(seed, size);
      const before = await oldPlanCasa(casaDb(data), rows, {
        branchId: BRANCH,
      });
      const after = await planCasa(casaDb(data), rows, { branchId: BRANCH });
      expect(strip(after)).toEqual(strip(before));
      // El escenario realmente cubre casos de los dos lados.
      expect(before.changes.length).toBeGreaterThan(0);
      if (size >= 60) expect(before.problems.length).toBeGreaterThan(0);
    });

  it("cubre cada problema (repetido, barras repetidas, ocupado, lote, por debajo de lotes)", async () => {
    const messages = new Set<string>();
    for (let seed = 1; seed <= 6; seed++) {
      const { rows, data } = scenario(seed, 250);
      for (const p of (await planCasa(casaDb(data), rows, { branchId: BRANCH }))
        .problems)
        messages.add(
          p.message.replace(
            /^.*?(repetido en el Excel|repetido en productos nuevos|ya está usado|exige lote|por debajo de los lotes).*$/,
            "$1",
          ),
        );
    }
    expect([...messages].sort()).toEqual(
      [
        "exige lote",
        "por debajo de los lotes",
        "repetido en el Excel",
        "repetido en productos nuevos",
        "ya está usado",
      ].sort(),
    );
  });

  it("los lotes se suman en decimal como el _sum de la base (0,1 + 0,2 = 0,3)", async () => {
    const data: FakeData = {
      home: HOME,
      variants: [
        {
          id: "v1",
          sku: "A",
          barcode: "A",
          branchId: BRANCH,
          stock: new Decimal("1"),
          costAvg: new Decimal("10"),
          product: { category: { requiresLot: false, requiresExpiry: false } },
        },
      ],
      products: [],
      categories: [],
      stocks: [],
      lots: [
        { variantId: "v1", warehouseId: HOME.id, qty: new Decimal("0.1") },
        { variantId: "v1", warehouseId: HOME.id, qty: new Decimal("0.2") },
      ],
    };
    const rows: Row[] = [
      {
        id: "A",
        ref: null,
        name: "A",
        barcode: null,
        category: "X",
        qty: 0.3,
        cost: 1,
        price: 2,
        line: 2,
      },
    ];
    const plan = await planCasa(casaDb(data), rows, { branchId: BRANCH });
    expect(plan.problems).toEqual([]);
    expect(plan.changes).toHaveLength(1);
    expect(strip(plan)).toEqual(
      strip(await oldPlanCasa(casaDb(data), rows, { branchId: BRANCH })),
    );
  });

  it("sin almacén Casa activo responde 400 como antes, sin más consultas", async () => {
    for (const home of [null, { ...HOME, active: false }]) {
      const db = casaDb({ ...scenario(1, 3).data, home: home as any });
      await expect(
        planCasa(db, scenario(1, 3).rows, { branchId: BRANCH }),
      ).rejects.toMatchObject({ status: 400 });
      expect(db.calls).toEqual(["warehouse.findUnique"]);
    }
  });

  it("archivo vacío: sólo la lectura del almacén", async () => {
    const db = casaDb(scenario(1, 3).data);
    const plan = await planCasa(db, [], { branchId: BRANCH });
    expect(plan.changes).toEqual([]);
    expect(db.calls).toEqual(["warehouse.findUnique"]);
  });
});

describe("planCasa · número fijo de consultas (antes, hasta 6 por fila)", () => {
  const count = async (size: number, seed = 11) => {
    const { rows, data } = scenario(seed, size);
    const db = casaDb(data);
    await planCasa(db, rows, { branchId: BRANCH });
    return db.calls;
  };

  it("1, 10, 100 y 1 500 filas: como mucho 7 consultas", async () => {
    for (const size of [1, 10, 100, 1500])
      expect((await count(size)).length).toBeLessThanOrEqual(7);
  });

  it("10, 100 y 1 000 filas: exactamente las mismas consultas", async () => {
    const ten = await count(10);
    expect(await count(100)).toEqual(ten);
    expect(await count(1000)).toEqual(ten);
    expect(ten).toEqual([
      "warehouse.findUnique",
      "variant.findMany",
      "variant.findMany",
      "product.findMany",
      "category.findMany",
      "variantStock.findMany",
      "lotStock.findMany",
    ]);
  });

  it("la versión anterior crecía con las filas (referencia)", async () => {
    const { rows, data } = scenario(11, 100);
    const db = casaDb(data);
    await oldPlanCasa(db, rows, { branchId: BRANCH });
    expect(db.calls.length).toBeGreaterThan(150);
  });

  it("sólo productos existentes: 4 consultas; sólo nuevos: 5", async () => {
    const { data } = scenario(21, 50);
    const own = data.variants.filter((v) => v.branchId === BRANCH);
    const rowsOf = (ids: string[]): Row[] =>
      ids.map((id, i) => ({
        id,
        ref: null,
        name: id,
        barcode: null,
        category: "Fajas",
        qty: 0,
        cost: 1,
        price: 2,
        line: i + 2,
      }));
    const a = casaDb(data);
    await planCasa(a, rowsOf(own.map((v) => v.sku)), { branchId: BRANCH });
    expect(a.calls).toEqual([
      "warehouse.findUnique",
      "variant.findMany",
      "variantStock.findMany",
      "lotStock.findMany",
    ]);
    const b = casaDb(data);
    await planCasa(b, rowsOf(["N1", "N2", "N3"]), { branchId: BRANCH });
    expect(b.calls).toEqual([
      "warehouse.findUnique",
      "variant.findMany",
      "variant.findMany",
      "product.findMany",
      "category.findMany",
    ]);
  });

  it("lee con el cliente de la transacción que recibe", async () => {
    const { rows, data } = scenario(3, 30);
    const tx = casaDb(data);
    await planCasa(tx, rows, { branchId: BRANCH });
    expect(tx.calls.length).toBeGreaterThan(1);
  });

  it("el controlador usa planCasa (sin consultas por fila en el archivo)", () => {
    const src = read("apps/api/src/inventory-import.ts");
    const body = src.slice(
      src.indexOf("export async function planCasa"),
      src.indexOf("@Controller()"),
    );
    // Ninguna lectura de la base dentro del recorrido de filas.
    const loop = body.slice(body.indexOf("for (const row of rows)"));
    expect(loop).not.toMatch(/await tx\./);
    expect(src).toContain(
      "return { rows, ...(await planCasa(tx, rows, actor)) };",
    );
  });
});

// ───────────────────────── 2. previewInventory ─────────────────────────
function importDb(opts: {
  categories: {
    id: string;
    name: string;
    requiresLot: boolean;
    requiresExpiry: boolean;
    branchId: string;
  }[];
  holders?: any[];
}) {
  const calls: string[] = [];
  const holders = opts.holders ?? [];
  return {
    calls,
    $queryRaw: async () => {
      calls.push("$queryRaw");
      return holders.map((h) => ({ id: h.id }));
    },
    variant: {
      findMany: async ({ where }: any) => {
        calls.push("variant.findMany");
        if (where.id) return holders.filter((h) => where.id.in.includes(h.id));
        return holders
          .filter((h) => h.branchId === where.branchId)
          .map((h) => ({
            sku: h.sku,
            product: { category: { name: h.product.category.name } },
          }));
      },
    },
    lot: {
      groupBy: async () => {
        calls.push("lot.groupBy");
        return [];
      },
    },
    inventoryMovement: {
      groupBy: async () => {
        calls.push("inventoryMovement.groupBy");
        return [];
      },
    },
    category: {
      findUnique: async ({ where }: any) => {
        calls.push("category.findUnique");
        return opts.categories.find((c) => c.name === where.name) ?? null;
      },
      findMany: async ({ where }: any) => {
        calls.push("category.findMany");
        return opts.categories.filter((c) => where.name.in.includes(c.name));
      },
    },
  };
}
const importRows = (n: number, categories: (i: number) => string): Row[] =>
  Array.from({ length: n }, (_, i) => ({
    id: "IMP" + i,
    ref: null,
    name: "Artículo " + i,
    barcode: null,
    category: categories(i),
    qty: 2,
    cost: 100,
    price: 200,
    line: i + 2,
  }));
const ACTOR = { id: "u1", branchId: BRANCH };

describe("previewInventory · categorías en una sola lectura", () => {
  it("1, 10 y 60 categorías distintas: una sola consulta de categorías", async () => {
    for (const n of [1, 10, 60]) {
      const db = importDb({ categories: [] });
      await previewInventory(
        db as any,
        importRows(n, (i) => "Cat " + i),
        ACTOR,
        { origen: "x.xlsx" },
      );
      expect(db.calls.filter((c) => c.startsWith("category."))).toEqual([
        "category.findMany",
      ]);
    }
  });

  it("número total de consultas igual con 5 o 500 filas", async () => {
    const run = async (n: number) => {
      const db = importDb({ categories: [] });
      await previewInventory(
        db as any,
        importRows(n, (i) => "Cat " + (i % 7)),
        ACTOR,
        { origen: "x.xlsx" },
      );
      return db.calls;
    };
    expect(await run(500)).toEqual(await run(5));
  });

  it("avisa crear sólo las categorías que no existen", async () => {
    const db = importDb({
      categories: [
        {
          id: "c1",
          name: "Fajas",
          requiresLot: false,
          requiresExpiry: false,
          branchId: BRANCH,
        },
      ],
    });
    const report = await previewInventory(
      db as any,
      importRows(4, (i) => (i % 2 ? "Fajas" : "Nueva")),
      ACTOR,
      { origen: "x.xlsx" },
    );
    expect(report.newCategories).toEqual(["Nueva"]);
    expect(report.notices).toContain("Crearía la categoría «Nueva».");
    expect(report.notices.join("\n")).not.toContain("«Fajas»");
  });

  it("una categoría existente con lote detiene la carga real (aviso en la simulación)", async () => {
    const db = importDb({
      categories: [
        {
          id: "c2",
          name: "Vitaminas",
          requiresLot: true,
          requiresExpiry: false,
          branchId: BRANCH,
        },
      ],
    });
    const report = await previewInventory(
      db as any,
      importRows(2, () => "Vitaminas"),
      ACTOR,
      { origen: "x.xlsx" },
    );
    expect(report.lotCategories).toEqual(["Vitaminas"]);
    expect(report.blocking.map((b) => b.message).join("\n")).toMatch(
      /Vitaminas.*exige lote/,
    );
    // Con la opción de desactivar el lote ya no bloquea.
    const ok = await previewInventory(
      db as any,
      importRows(2, () => "Vitaminas"),
      ACTOR,
      {
        origen: "x.xlsx",
        disableLots: true,
      },
    );
    expect(ok.blocking).toEqual([]);
  });

  it("un código propio cuenta como ya cargado y uno de otra sucursal bloquea", async () => {
    const holder = (id: string, sku: string, branchId: string) => ({
      id,
      sku,
      barcode: sku,
      branchId,
      stock: new Decimal(2),
      price: new Decimal(200),
      costAvg: new Decimal(100),
      active: true,
      productId: "p-" + id,
      product: {
        name: "Prod " + sku,
        active: true,
        category: { name: "Fajas", requiresLot: false },
      },
    });
    const db = importDb({
      categories: [
        {
          id: "c1",
          name: "Fajas",
          requiresLot: false,
          requiresExpiry: false,
          branchId: BRANCH,
        },
      ],
      holders: [
        holder("h0", "IMP0", BRANCH),
        holder("h1", "IMP1", "sucursal-2"),
      ],
    });
    const report = await previewInventory(
      db as any,
      importRows(3, () => "Fajas"),
      ACTOR,
      { origen: "x.xlsx" },
    );
    expect(report.summary.nuevos).toBe(2);
    expect(report.blocking.map((b) => b.message)).toEqual([
      expect.stringContaining("ya está en uso por otro producto del sistema"),
    ]);
  });
});

// ───────────────────────── 3. Matriz de variantes ─────────────────────────
describe("matriz de variantes · un solo INSERT", () => {
  const PRODUCT = "6f9619ff-8b86-4d11-b42d-00c04fc964ff";
  function matrixDb(shuffle: (rows: any[]) => any[]) {
    const calls: string[] = [];
    const tx = {
      variant: {
        count: async () => {
          calls.push("variant.count");
          return 2;
        },
        createManyAndReturn: async ({ data }: any) => {
          calls.push("variant.createManyAndReturn");
          return shuffle(
            data.map((d: any, i: number) => ({ id: "nv" + i, ...d })),
          );
        },
      },
      $queryRaw: async () => {
        calls.push("$queryRaw");
        return [];
      },
      auditLog: {
        create: async ({ data }: any) => {
          calls.push("auditLog.create:" + JSON.stringify(data.after));
          return {};
        },
      },
    };
    const db = {
      product: { findFirstOrThrow: async () => ({ id: PRODUCT, sku: "SKU" }) },
      $transaction: async (fn: any) => fn(tx),
    };
    return { db, calls };
  }
  const actor = {
    id: "u1",
    branchId: BRANCH,
    role: "admin",
    permissions: ["*"],
  } as any;
  const body = {
    attributes: { Talla: ["S", "M", "L"], Color: ["Negro", "Beige"] },
    price: 100,
    costAvg: 50,
  };

  it("6 combinaciones: un INSERT, mismos códigos y atributos que antes", async () => {
    const { db, calls } = matrixDb((r) => r);
    const rows: any[] = await new CatalogController(db as any).variants(
      PRODUCT,
      body,
      actor,
    );
    expect(calls.filter((c) => c.startsWith("variant.create"))).toEqual([
      "variant.createManyAndReturn",
    ]);
    expect(rows.map((r) => r.sku)).toEqual([
      "SKU-3",
      "SKU-4",
      "SKU-5",
      "SKU-6",
      "SKU-7",
      "SKU-8",
    ]);
    expect(rows.map((r) => r.barcode)).toEqual(rows.map((r) => r.sku));
    expect(rows.map((r) => r.attributes)).toEqual([
      { Talla: "S", Color: "Negro" },
      { Talla: "S", Color: "Beige" },
      { Talla: "M", Color: "Negro" },
      { Talla: "M", Color: "Beige" },
      { Talla: "L", Color: "Negro" },
      { Talla: "L", Color: "Beige" },
    ]);
    expect(calls).toContain('auditLog.create:{"count":6}');
  });

  it("devuelve en el orden de los códigos aunque la base devuelva otro orden", async () => {
    const { db } = matrixDb((r) => [...r].reverse());
    const rows: any[] = await new CatalogController(db as any).variants(
      PRODUCT,
      body,
      actor,
    );
    expect(rows.map((r) => r.sku)).toEqual([
      "SKU-3",
      "SKU-4",
      "SKU-5",
      "SKU-6",
      "SKU-7",
      "SKU-8",
    ]);
  });

  it("500 combinaciones: un INSERT; 501: rechazada antes de escribir", async () => {
    const values = Array.from({ length: 25 }, (_, i) => "v" + i);
    const ok = matrixDb((r) => r);
    const rows: any[] = await new CatalogController(ok.db as any).variants(
      PRODUCT,
      {
        attributes: { A: values, B: values.slice(0, 20) },
        price: 1,
        costAvg: 1,
      },
      actor,
    );
    expect(rows).toHaveLength(500);
    expect(
      ok.calls.filter((c) => c === "variant.createManyAndReturn"),
    ).toHaveLength(1);
    const big = matrixDb((r) => r);
    await expect(
      new CatalogController(big.db as any).variants(
        PRODUCT,
        {
          attributes: { A: values, B: [...values.slice(0, 20), "x"] },
          price: 1,
          costAvg: 1,
        },
        actor,
      ),
    ).rejects.toMatchObject({ status: 400 });
    expect(big.calls).toEqual([]);
  });
});

// ───────────────────────── 4. Vigilante GV ─────────────────────────
describe("vigilante de caja GV · nombres en una sola lectura", () => {
  const NIGHT = new Date("2026-12-19T03:30:00Z"); // 11:30 PM en RD
  function gvDb(
    sessions: { id: string; userId: string }[],
    users: Record<string, string | null>,
  ) {
    const calls: string[] = [];
    const messages: string[] = [];
    const db = {
      gvCashSession: {
        findMany: async ({ where }: any) =>
          where.closedAt === null
            ? sessions.map((s) => ({ ...s, branchId: BRANCH }))
            : [],
      },
      gvPayment: { findMany: async () => [] },
      user: {
        findUnique: async ({ where }: any) => {
          calls.push("user.findUnique");
          return where.id in users ? { name: users[where.id] } : null;
        },
        findMany: async ({ where }: any) => {
          calls.push("user.findMany");
          return where.id.in
            .filter((id: string) => id in users)
            .map((id: string) => ({ id, name: users[id] }));
        },
      },
      alert: {
        findUnique: async () => null,
        upsert: async ({ create }: any) => {
          messages.push(create.message);
          return {};
        },
      },
    };
    return { db, calls, messages };
  }

  it("1 o 20 cajas abiertas: una sola lectura de usuarias", async () => {
    for (const n of [1, 20]) {
      const sessions = Array.from({ length: n }, (_, i) => ({
        id: "s" + i,
        userId: "u" + (i % 3),
      }));
      const { db, calls } = gvDb(sessions, {
        u0: "Ana",
        u1: "Bea",
        u2: "Cris",
      });
      const { created } = await new GvCajaVigilante(db).run(NIGHT);
      expect(created).toHaveLength(n);
      expect(calls).toEqual(["user.findMany"]);
    }
  });

  it("mismo texto: nombre de la cajera o «la vendedora» si no existe o no tiene nombre", async () => {
    const { db, messages } = gvDb(
      [
        { id: "s1", userId: "u1" },
        { id: "s2", userId: "borrada" },
        { id: "s3", userId: "sin-nombre" },
      ],
      { u1: "Ana", "sin-nombre": null },
    );
    await new GvCajaVigilante(db).run(NIGHT);
    expect(messages[0]).toContain("La caja de GV de Ana sigue abierta");
    expect(messages[1]).toContain(
      "La caja de GV de la vendedora sigue abierta",
    );
    expect(messages[2]).toContain(
      "La caja de GV de la vendedora sigue abierta",
    );
  });

  it("de día no consulta usuarias", async () => {
    const { db, calls } = gvDb([{ id: "s1", userId: "u1" }], { u1: "Ana" });
    await new GvCajaVigilante(db).run(new Date("2026-12-18T16:00:00Z"));
    expect(calls).toEqual([]);
  });
});

// ───────────────────────── 5. Ajustes del AuthGuard ─────────────────────────
describe("TtlCache · base de la caché de ajustes", () => {
  it("dentro del plazo devuelve lo guardado; vencido, vuelve a leer", async () => {
    let t = 0;
    let loads = 0;
    const c = new TtlCache<number>(30_000, () => t, 120_000, 0, 0);
    const load = async () => ++loads;
    expect(await c.get(load)).toBe(1);
    t = 29_999;
    expect(await c.get(load)).toBe(1);
    t = 30_000;
    expect(await c.get(load)).toBe(2);
    expect(loads).toBe(2);
  });

  it("peticiones simultáneas comparten una sola lectura", async () => {
    let loads = 0;
    const c = new TtlCache<number>(30_000, () => 0, 120_000, 0, 0);
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    const load = async () => {
      loads++;
      await gate;
      return 7;
    };
    const all = Promise.all([c.get(load), c.get(load), c.get(load)]);
    release();
    expect(await all).toEqual([7, 7, 7]);
    expect(loads).toBe(1);
  });

  it("con retry y maxStale en 0 un fallo sube tal cual (sin valor viejo)", async () => {
    let t = 0;
    const c = new TtlCache<string>(30_000, () => t, 120_000, 0, 0);
    expect(await c.get(async () => "viejo")).toBe("viejo");
    t = 31_000;
    const error = Object.assign(new Error("pool"), { code: "P2024" });
    await expect(c.get(async () => Promise.reject(error))).rejects.toBe(error);
    t = 31_001;
    expect(await c.get(async () => "nuevo")).toBe("nuevo");
  });
});

describe("AuthSettingsCache · ajustes por sucursal", () => {
  it("una lectura por sucursal dentro del plazo; otra al vencer", async () => {
    let t = 1_000_000;
    const cache = new AuthSettingsCache(() => t);
    const loads: string[] = [];
    const load = (b: string) => async () => (loads.push(b), { data: { b } });
    await cache.get("rpc-a", load("rpc-a"));
    await cache.get("rpc-a", load("rpc-a"));
    await cache.get("rpc-b", load("rpc-b"));
    t += AUTH_SETTINGS_TTL_MS - 1;
    await cache.get("rpc-a", load("rpc-a"));
    expect(loads).toEqual(["rpc-a", "rpc-b"]);
    t += 1;
    await cache.get("rpc-a", load("rpc-a"));
    expect(loads).toEqual(["rpc-a", "rpc-b", "rpc-a"]);
  });

  it("tras settingsChanged lee siempre de la base durante el margen y luego vuelve a guardar", async () => {
    let t = 5_000_000;
    const cache = new AuthSettingsCache(() => t);
    let n = 0;
    const load = async () => ({ n: ++n });
    expect(await cache.get("rpc-c", load)).toEqual({ n: 1 });
    settingsChanged("rpc-c", t);
    t += 10;
    expect(await cache.get("rpc-c", load)).toEqual({ n: 2 });
    expect(await cache.get("rpc-c", load)).toEqual({ n: 3 });
    t += AUTH_SETTINGS_BYPASS_MS;
    expect(await cache.get("rpc-c", load)).toEqual({ n: 4 });
    expect(await cache.get("rpc-c", load)).toEqual({ n: 4 });
  });

  it("un valor guardado antes del cambio no se vuelve a servir", async () => {
    let t = 9_000_000;
    const cache = new AuthSettingsCache(() => t, 3_600_000, 0);
    let n = 0;
    const load = async () => ++n;
    expect(await cache.get("rpc-d", load)).toBe(1);
    settingsChanged("rpc-d", t + 5);
    t += 10;
    expect(await cache.get("rpc-d", load)).toBe(2);
    expect(await cache.get("rpc-d", load)).toBe(2);
  });

  it("audit(..., 'settings', sucursal) marca el cambio; otra entidad no", async () => {
    const cache = new AuthSettingsCache();
    let n = 0;
    const load = async () => ++n;
    const db = { auditLog: { create: async () => ({}) } };
    const actor = { id: "u1", branchId: "rpc-e" } as any;
    await cache.get("rpc-e", load);
    await audit(db, actor, "price_change", "variant", "v1", undefined, {});
    expect(await cache.get("rpc-e", load)).toBe(1);
    await audit(db, actor, "settings", "settings", "rpc-e", {}, {});
    expect(await cache.get("rpc-e", load)).toBe(2);
  });

  it("audit sigue escribiendo la bitácora igual", async () => {
    const writes: any[] = [];
    const db = {
      auditLog: { create: async (a: any) => (writes.push(a), { id: "x" }) },
    };
    const actor = { id: "u1", branchId: "rpc-f", ip: "1.2.3.4" } as any;
    await expect(
      audit(db, actor, "settings", "settings", "rpc-f", { a: 1 }, { a: 2 }),
    ).resolves.toEqual({ id: "x" });
    expect(writes[0].data).toMatchObject({
      userId: "u1",
      action: "settings",
      entity: "settings",
      entityId: "rpc-f",
      branchId: "rpc-f",
      ip: "1.2.3.4",
      before: { a: 1 },
      after: { a: 2 },
    });
  });
});

describe("AuthGuard · ajustes en memoria, usuario/sesión/equipo en cada petición", () => {
  const USER_ID = "8f2b1c1e-5c1a-4a43-9d37-3a5b0c1d2e3f";
  const SESSION_ID = "0b6c9a8e-1f2d-4e3c-8b7a-6d5e4f3a2b1c";
  const TERMINAL_ID = "5d4c3b2a-1f0e-4d9c-8b7a-6f5e4d3c2b1a";
  function harness(branchId: string, settings: () => Promise<any>) {
    const calls: Record<string, number> = {};
    const hit = (k: string) => (calls[k] = (calls[k] ?? 0) + 1);
    const db: any = {
      user: {
        findUnique: async () => (
          hit("user"),
          {
            id: USER_ID,
            active: true,
            mustChangePassword: false,
            authVersion: 1,
            branchId,
            name: "Almacén",
            email: "a@example.test",
            role: { name: "warehouse", permissions: ["inventory:write"] },
          }
        ),
      },
      settings: { findUnique: async () => (hit("settings"), settings()) },
      authSession: {
        updateMany: async () => ({ count: 1 }),
        findUnique: async () => (
          hit("session"),
          {
            id: SESSION_ID,
            userId: USER_ID,
            terminalId: TERMINAL_ID,
            lastActivityAt: new Date(),
          }
        ),
      },
      terminal: {
        findUnique: async () => (
          hit("terminal"),
          {
            id: TERMINAL_ID,
            branchId,
            revokedAt: null,
            approvedAt: new Date(),
            secretHash: "x",
            lastUserId: USER_ID,
            lastActivityAt: new Date(),
          }
        ),
        update: async () => ({}),
      },
    };
    const guard = new AuthGuard(
      db,
      {
        verify: () => ({
          sub: USER_ID,
          type: "access",
          version: 1,
          sid: SESSION_ID,
        }),
      } as any,
      {
        getAllAndOverride: (k: string) =>
          k === "permission" ? "authenticated" : undefined,
      } as any,
    );
    const run = async () => {
      const req: any = { headers: { authorization: "Bearer t" } };
      await guard.canActivate({
        getHandler: () => undefined,
        getClass: () => undefined,
        switchToHttp: () => ({ getRequest: () => req }),
      } as any);
      return req.actor;
    };
    return { run, calls };
  }

  it("5 peticiones: una lectura de ajustes; usuario, sesión y equipo, 5 cada uno", async () => {
    const h = harness("rpc-g1", async () => ({
      data: { blindCashCount: false },
    }));
    for (let i = 0; i < 5; i++) expect((await h.run()).cashBlind).toBe(false);
    expect(h.calls).toEqual({ user: 5, settings: 1, session: 5, terminal: 5 });
  });

  it("guardar los ajustes (audit 'settings') se aplica en la petición siguiente", async () => {
    let blind = false;
    const h = harness("rpc-g2", async () => ({
      data: { blindCashCount: blind },
    }));
    expect((await h.run()).cashBlind).toBe(false);
    blind = true;
    await audit(
      { auditLog: { create: async () => ({}) } },
      { id: "adm", branchId: "rpc-g2" } as any,
      "settings",
      "settings",
      "rpc-g2",
      {},
      {},
    );
    expect((await h.run()).cashBlind).toBe(true);
  });

  it("el plazo de inactividad nuevo se aplica en seguida tras guardar", async () => {
    let minutes = 480;
    const h = harness("rpc-g3", async () => ({
      data: { sessionTimeoutMinutes: minutes },
    }));
    await h.run();
    minutes = 1;
    settingsChanged("rpc-g3");
    expect(h.calls.settings).toBe(1);
    await h.run();
    expect(h.calls.settings).toBe(2);
  });

  it("sin fila de ajustes (null) también se guarda y la caja es ciega por defecto", async () => {
    const h = harness("rpc-g4", async () => null);
    expect((await h.run()).cashBlind).toBe(true);
    expect((await h.run()).cashBlind).toBe(true);
    expect(h.calls.settings).toBe(1);
  });

  it("un fallo de la base al leer los ajustes sigue siendo 503", async () => {
    const h = harness("rpc-g5", async () => {
      throw Object.assign(new Error("pool"), {
        code: "P2024",
        name: "PrismaClientKnownRequestError",
      });
    });
    await expect(h.run()).rejects.toMatchObject({ status: 503 });
    await expect(h.run()).rejects.toMatchObject({ status: 503 });
    expect(h.calls.settings).toBe(2);
  });

  it("cada guard tiene su propia caché (otra instancia vuelve a leer)", async () => {
    const a = harness("rpc-g6", async () => null);
    const b = harness("rpc-g6", async () => null);
    await a.run();
    await b.run();
    expect([a.calls.settings, b.calls.settings]).toEqual([1, 1]);
  });

  it("el código no guarda en memoria usuario, sesión ni equipo", () => {
    const src = read("apps/api/src/common.ts");
    const guard = src.slice(
      src.indexOf("export class AuthGuard"),
      src.indexOf("req.actor = {"),
    );
    expect(guard).toMatch(/await this\.db\.user\.findUnique/);
    expect(guard).toMatch(/await this\.db\.authSession\.findUnique/);
    expect(guard).toMatch(/await this\.db\.terminal\.findUnique/);
    expect(guard).toMatch(/this\.settingsCache\.get\(user\.branchId/);
  });
});

// ───────────────────────── 6. Índices ─────────────────────────
const MIGRATION = "202612180001_perf_indexes_auditoria";
const migrationsDir = join(root, "apps", "api", "prisma", "migrations");
const migrationSql = read(
  `apps/api/prisma/migrations/${MIGRATION}/migration.sql`,
);
const schema = read("apps/api/prisma/schema.prisma");

// Índice → columnas y la consulta real que lo usa (archivo + patrón).
const NEW_INDEXES: [string, string, string[], string, RegExp][] = [
  [
    "Sale_branchId_createdAt_idx",
    "Sale",
    ["branchId", "createdAt"],
    "courier.ts",
    /branchId: actor\.branchId,[\s\S]{0,200}createdAt/,
  ],
  [
    "Sale_branchId_status_createdAt_idx",
    "Sale",
    ["branchId", "status", "createdAt"],
    "reports.ts",
    /branchId: actor\.branchId,\s*status: "completed",\s*createdAt:/,
  ],
  [
    "Product_branchId_active_name_idx",
    "Product",
    ["branchId", "active", "name"],
    "catalog.ts",
    /branchId: actor\.branchId,\s*active: query\.active/,
  ],
  [
    "Product_categoryId_idx",
    "Product",
    ["categoryId"],
    "reports.ts",
    /product: \{ categoryId:/,
  ],
  [
    "Variant_branchId_active_idx",
    "Variant",
    ["branchId", "active"],
    "warehouses.ts",
    /where: \{ branchId: actor\.branchId, active: true \}/,
  ],
  [
    "Customer_branchId_active_name_idx",
    "Customer",
    ["branchId", "active", "name"],
    "admin.ts",
    /customer\.findMany\(\{\s*where: \{ branchId: actor\.branchId, active: true \},\s*orderBy: \{ name: "asc" \}/,
  ],
  [
    "CashSession_branchId_openedAt_idx",
    "CashSession",
    ["branchId", "openedAt"],
    "reports.ts",
    /cashSession\.findMany\(\{\s*where: \{ branchId: actor\.branchId, openedAt: range \}/,
  ],
  [
    "CashSession_branchId_closedAt_idx",
    "CashSession",
    ["branchId", "closedAt"],
    "alerts.ts",
    /where: \{ branchId, closedAt: \{ not: null \} \},[\s\S]{0,40}orderBy: \{ closedAt: "desc" \}/,
  ],
  [
    "Expense_branchId_date_idx",
    "Expense",
    ["branchId", "date"],
    "reports.ts",
    /expense\.\w+\(\{\s*where: \{ branchId: actor\.branchId, voided: false, date: range \}/,
  ],
  [
    "AuditLog_branchId_createdAt_idx",
    "AuditLog",
    ["branchId", "createdAt"],
    "admin.ts",
    /branchId: actor\.branchId,\s*NOT: \{ action: \{ startsWith: "gv_" \} \},\s*\},\s*orderBy: \{ createdAt: "desc" \}/,
  ],
  [
    "AuditLog_branchId_action_createdAt_idx",
    "AuditLog",
    ["branchId", "action", "createdAt"],
    "formal-report.ts",
    /action: "cost_change",\s*createdAt: range/,
  ],
  [
    "Payment_entryType_createdAt_idx",
    "Payment",
    ["entryType", "createdAt"],
    "reports.ts",
    /entryType: "installment",\s*status: "ok",\s*createdAt: range/,
  ],
  [
    "PurchaseOrder_branchId_createdAt_idx",
    "PurchaseOrder",
    ["branchId", "createdAt"],
    "inventory.ts",
    /purchaseOrder\.findMany\(\{\s*where: \{ branchId: actor\.branchId \},[\s\S]{0,80}orderBy: \{ createdAt: "desc" \}/,
  ],
  [
    "SupplierPayment_branchId_createdAt_idx",
    "SupplierPayment",
    ["branchId", "createdAt"],
    "reports.ts",
    /supplierPayment\.findMany\(\{\s*where: \{ branchId: actor\.branchId, createdAt: range \}/,
  ],
  [
    "InventoryCount_branchId_createdAt_idx",
    "InventoryCount",
    ["branchId", "createdAt"],
    "inventory.ts",
    /inventoryCount\.findMany\(\{\s*where: \{ branchId: actor\.branchId \},\s*orderBy: \{ createdAt: "desc" \}/,
  ],
];

function modelBlock(model: string) {
  const start = schema.indexOf(`\nmodel ${model} {`);
  return schema.slice(start, schema.indexOf("\n}\n", start));
}

describe("índices · schema.prisma, migración y consultas reales", () => {
  it.each(NEW_INDEXES)(
    "%s: en schema, en la migración y usado por la API",
    (name, model, cols, file, usage) => {
      expect(modelBlock(model)).toContain(`@@index([${cols.join(", ")}])`);
      expect(name).toBe(`${model}_${cols.join("_")}_idx`);
      expect(migrationSql).toContain(
        `CREATE INDEX IF NOT EXISTS "${name}" ON "${model}"(${cols.map((c) => `"${c}"`).join(", ")});`,
      );
      expect(read(`apps/api/src/${file}`)).toMatch(usage);
    },
  );

  it("la migración sólo crea esos índices (nada más)", () => {
    const statements = migrationSql
      .split("\n")
      .filter((l) => l.trim() && !l.trim().startsWith("--"));
    expect(statements).toHaveLength(NEW_INDEXES.length);
    for (const s of statements)
      expect(s).toMatch(
        /^CREATE INDEX IF NOT EXISTS "\w+" ON "\w+"\("\w+"(, "\w+")*\);$/,
      );
  });

  it("segura para producción: sin CONCURRENTLY, sin EXCEPTION WHEN OTHERS, sin reescribir tablas", () => {
    const code = migrationSql.replace(/--.*$/gm, "");
    expect(code).not.toMatch(
      /CONCURRENTLY|EXCEPTION|DROP|ALTER TABLE|UPDATE|DELETE|lock_timeout/i,
    );
  });

  it("prefijo único y posterior a todas las migraciones anteriores", () => {
    const names = readdirSync(migrationsDir)
      .filter((n) => /^\d{12}_/.test(n))
      .sort();
    const prefix = MIGRATION.slice(0, 12);
    expect(names.filter((n) => n.startsWith(prefix))).toEqual([MIGRATION]);
    // Posterior a la última aplicada al escribirla (orden de despliegue).
    expect(MIGRATION > "202611300002_stock_alerts").toBe(true);
    expect(names.indexOf(MIGRATION)).toBeGreaterThan(
      names.indexOf("202611300002_stock_alerts"),
    );
  });

  it("ningún índice repite otro que ya exista (mismas columnas en el mismo modelo)", () => {
    for (const [, model, cols] of NEW_INDEXES) {
      const declared = [
        ...modelBlock(model).matchAll(/@@(?:index|unique)\(\[([^\]]+)\]/g),
      ].map((m) => m[1]);
      expect(declared.filter((d) => d === cols.join(", "))).toHaveLength(1);
    }
    // Y ninguna migración anterior crea el mismo nombre.
    const older = readdirSync(migrationsDir)
      .filter((n) => /^\d{12}_/.test(n) && n !== MIGRATION)
      .map((n) => readFileSync(join(migrationsDir, n, "migration.sql"), "utf8"))
      .join("\n");
    for (const [name] of NEW_INDEXES) expect(older).not.toContain(`"${name}"`);
  });

  it("omitidos a propósito: Category [branchId] y trigramas (pg_trgm no se usa)", () => {
    expect(modelBlock("Category")).not.toContain("@@index([branchId])");
    expect(migrationSql).not.toMatch(/gin|trgm/i);
    const all = readdirSync(migrationsDir)
      .filter((n) => /^\d{12}_/.test(n))
      .map((n) => readFileSync(join(migrationsDir, n, "migration.sql"), "utf8"))
      .join("\n");
    expect(all).not.toMatch(/pg_trgm/);
  });
});

// Contra PostgreSQL real: migrate deploy limpio, índices válidos, re-ejecución
// idempotente, sin deriva entre schema.prisma y migraciones, y el planificador
// puede usar cada índice.
const prismaCli = apiRequire.resolve("prisma/build/index.js");
const { Client } = createRequire(
  createRequire(import.meta.url).resolve("embedded-postgres"),
)("pg");
const run = promisify(execFile);
const freePort = () =>
  new Promise<number>((ok, fail) => {
    const s = createServer();
    s.once("error", fail);
    s.listen(0, "127.0.0.1", () => {
      const a = s.address();
      if (!a || typeof a === "string") return fail(new Error("sin puerto"));
      s.close(() => ok(a.port));
    });
  });

describe("índices · PostgreSQL real", () => {
  let adminUrl = "";
  let stop: () => Promise<void> = async () => undefined;
  const created: string[] = [];
  const urlFor = (db: string) => {
    const u = new URL(adminUrl);
    u.pathname = "/" + db;
    return u.toString();
  };
  const admin = async (sql: string) => {
    const c = new Client({ connectionString: adminUrl });
    await c.connect();
    try {
      await c.query(sql);
    } finally {
      await c.end();
    }
  };
  const createDb = async (name: string) => {
    await admin(`DROP DATABASE IF EXISTS "${name}" WITH (FORCE)`);
    await admin(`CREATE DATABASE "${name}"`);
    created.push(name);
  };
  const env = (url: string) => ({
    ...process.env,
    DATABASE_URL: url,
    PRISMA_HIDE_UPDATE_MESSAGE: "1",
  });
  const schemaPath = join(root, "apps", "api", "prisma", "schema.prisma");

  beforeAll(async () => {
    if (process.env.NEXORA_TEST_PG_URL) {
      adminUrl = process.env.NEXORA_TEST_PG_URL;
      return;
    }
    const dataDir = await mkdtemp(join(tmpdir(), "nexora-rend-db-"));
    const port = await freePort();
    const pg = new EmbeddedPostgres({
      databaseDir: dataDir,
      user: "nexora_test",
      password: "nexora_test_only",
      port,
      persistent: false,
      authMethod: "scram-sha-256",
      initdbFlags: ["--encoding=UTF8", "--locale=C"],
      postgresFlags: ["-c", "listen_addresses=127.0.0.1", "-c", "timezone=UTC"],
      onLog: () => undefined,
      onError: () => undefined,
    });
    await pg.initialise();
    await pg.start();
    adminUrl = `postgresql://nexora_test:nexora_test_only@127.0.0.1:${port}/postgres`;
    stop = async () => {
      await pg.stop().catch(() => undefined);
      await rm(dataDir, { recursive: true, force: true }).catch(
        () => undefined,
      );
    };
  }, 120_000);

  afterAll(async () => {
    for (const db of created)
      await admin(`DROP DATABASE IF EXISTS "${db}" WITH (FORCE)`).catch(
        () => undefined,
      );
    await stop();
  }, 120_000);

  it("migrate deploy en base nueva crea los 15 índices válidos; re-ejecutar no cambia nada; sin deriva", async () => {
    const name = "nexora_rendimiento_" + process.pid;
    await createDb(name);
    await run(
      process.execPath,
      [prismaCli, "migrate", "deploy", "--schema", schemaPath],
      {
        cwd: root,
        env: env(urlFor(name)),
        timeout: 240_000,
      },
    );
    const c = new Client({ connectionString: urlFor(name) });
    await c.connect();
    try {
      const list = async () =>
        (
          await c.query(
            `SELECT c.relname, i.indisvalid, pg_get_indexdef(i.indexrelid) AS def
               FROM pg_class c JOIN pg_index i ON i.indexrelid = c.oid
              WHERE c.relname = ANY($1) ORDER BY 1`,
            [NEW_INDEXES.map((x) => x[0])],
          )
        ).rows;
      const before = await list();
      expect(before.map((r: any) => r.relname)).toEqual(
        NEW_INDEXES.map((x) => x[0]).sort(),
      );
      expect(before.every((r: any) => r.indisvalid)).toBe(true);
      for (const [idx, model, cols] of NEW_INDEXES) {
        const def = before.find((r: any) => r.relname === idx).def;
        // PostgreSQL sólo pone comillas a los nombres con mayúsculas.
        const ident = (x: string) => (/[A-Z]/.test(x) ? `"${x}"` : x);
        expect(def).toContain(
          `ON public."${model}" USING btree (${cols.map(ident).join(", ")})`,
        );
      }
      // Idempotente (psql a mano tras un CONCURRENTLY o un reintento).
      await c.query(migrationSql);
      expect(await list()).toEqual(before);
      // El planificador puede usar cada índice para su consulta.
      await c.query("SET enable_seqscan = off");
      const plans: [string, string][] = [
        [
          `SELECT id FROM "Sale" WHERE "branchId"='main' AND status='completed' AND "createdAt" >= now() - interval '1 day'`,
          "Sale_branchId_status_createdAt_idx",
        ],
        [
          `SELECT id FROM "Expense" WHERE "branchId"='main' AND date >= now() - interval '30 day'`,
          "Expense_branchId_date_idx",
        ],
        [
          `SELECT id FROM "Payment" WHERE "entryType"='installment' AND "createdAt" >= now() - interval '30 day'`,
          "Payment_entryType_createdAt_idx",
        ],
        [
          `SELECT id FROM "Product" WHERE "categoryId"='6f9619ff-8b86-4d11-b42d-00c04fc964ff'`,
          "Product_categoryId_idx",
        ],
        [
          `SELECT id FROM "Customer" WHERE "branchId"='main' AND active ORDER BY name LIMIT 50`,
          "Customer_branchId_active_name_idx",
        ],
      ];
      for (const [sql, idx] of plans) {
        const plan = (await c.query("EXPLAIN " + sql)).rows
          .map((r: any) => r["QUERY PLAN"])
          .join("\n");
        expect(plan, sql).toContain(idx);
      }
    } finally {
      await c.end();
    }
    // schema.prisma y las migraciones describen la misma base.
    const shadow = "nexora_rendimiento_shadow_" + process.pid;
    await createDb(shadow);
    const diff = await run(
      process.execPath,
      [
        prismaCli,
        "migrate",
        "diff",
        "--from-migrations",
        migrationsDir,
        "--to-schema-datamodel",
        schemaPath,
        "--shadow-database-url",
        urlFor(shadow),
        "--script",
      ],
      { cwd: root, env: env(urlFor(shadow)), timeout: 240_000 },
    );
    expect(diff.stdout).toContain("This is an empty migration.");

    // Matriz con createManyAndReturn en PostgreSQL real: devuelve todas las
    // filas y un código repetido (otras mayúsculas, índice K2) sigue siendo
    // P2002, que explainCodeConflict traduce como antes.
    const { PrismaClient } = apiRequire("@prisma/client");
    const prisma = new PrismaClient({
      datasources: { db: { url: urlFor(name) } },
    });
    try {
      const category = await prisma.category.create({
        data: { name: "Matriz QA" },
      });
      const product = await prisma.product.create({
        data: { name: "Matriz", sku: "MQ", categoryId: category.id },
      });
      const base = { productId: product.id, price: 10, costAvg: 5 };
      const rows = await prisma.variant.createManyAndReturn({
        data: ["MQ-1", "MQ-2", "MQ-3"].map((sku, i) => ({
          ...base,
          sku,
          barcode: sku,
          attributes: { n: String(i) },
        })),
      });
      expect(rows.map((r: any) => r.sku).sort()).toEqual([
        "MQ-1",
        "MQ-2",
        "MQ-3",
      ]);
      expect(rows.every((r: any) => r.id && r.price.toString() === "10")).toBe(
        true,
      );
      await expect(
        prisma.variant.createManyAndReturn({
          data: ["MQ-4", "mq-1"].map((sku) => ({ ...base, sku, barcode: sku })),
        }),
      ).rejects.toMatchObject({ code: "P2002" });
      // Todo o nada: MQ-4 no quedó.
      expect(
        await prisma.variant.count({ where: { productId: product.id } }),
      ).toBe(3);
    } finally {
      await prisma.$disconnect();
    }
  }, 600_000);
});
