// Port de rendimiento 915dbdbb al producto (21-dic-2026): caché del plazo de
// inactividad del AuthGuard con clave «empresa:sucursal» y contrato de la
// migración de índices con "tenantId" al frente. Sin base de datos.
import { describe, expect, it } from "vitest";
import { readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import {
  AUTH_SETTINGS_BYPASS_MS,
  AUTH_SETTINGS_TTL_MS,
  AuthSettingsCache,
  audit,
  settingsChanged,
} from "../apps/api/src/common";

const root = resolve(import.meta.dirname, "..");
const A = "00000000-0000-4000-8000-0000000000a1";
const B = "00000000-0000-4000-8000-0000000000b2";

function clock(start = 1_000_000) {
  let t = start;
  return { now: () => t, set: (v: number) => (t = v), add: (ms: number) => (t += ms) };
}
function loader(values: Record<string, number | null>) {
  const calls: string[] = [];
  return {
    calls,
    for: (key: string) => async () => {
      calls.push(key);
      return values[key];
    },
  };
}
const deferred = <T,>() => {
  let resolve!: (v: T) => void, reject!: (e: unknown) => void;
  const promise = new Promise<T>((ok, ko) => ((resolve = ok), (reject = ko)));
  return { promise, resolve, reject };
};

describe("AuthSettingsCache · clave empresa:sucursal", () => {
  it("C1: A/main, B/main y A/otra no se mezclan, en cualquier orden y por instancia", async () => {
    const values = { [A + ":main"]: 5, [B + ":main"]: 60, [A + ":otra"]: 15 };
    for (const order of [
      [[A, "main"], [B, "main"], [A, "otra"], [A, "main"]],
      [[A, "main"], [A, "otra"], [B, "main"], [A, "main"]].reverse(),
    ]) {
      const c = clock();
      const cache = new AuthSettingsCache(c.now);
      const l = loader(values);
      for (const [tenant, branch] of order)
        expect(await cache.get(tenant, branch, l.for(tenant + ":" + branch))).toBe(
          values[tenant + ":" + branch],
        );
      // Otra instancia del guard no comparte la caché.
      const other = new AuthSettingsCache(c.now);
      expect(await other.get(B, "main", l.for(B + ":main"))).toBe(60);
      expect(new Set(l.calls)).toEqual(new Set(Object.keys(values)));
    }
  });

  it("C2: cinco peticiones en caliente leen Settings una sola vez por clave", async () => {
    const c = clock();
    const cache = new AuthSettingsCache(c.now);
    const l = loader({ [A + ":main"]: 30 });
    for (let i = 0; i < 5; i++) {
      expect(await cache.get(A, "main", l.for(A + ":main"))).toBe(30);
      c.add(1000);
    }
    expect(l.calls).toHaveLength(1);
  });

  it("C3: frontera del plazo (TTL−1 guarda, TTL relee) y null cacheado como «sin dato»", async () => {
    const c = clock(0);
    const cache = new AuthSettingsCache(c.now);
    let value: number | null = null;
    let reads = 0;
    const load = async () => (reads++, value);
    expect(await cache.get(A, "main", load)).toBeNull();
    c.set(AUTH_SETTINGS_TTL_MS - 1);
    value = 9;
    expect(await cache.get(A, "main", load)).toBeNull();
    expect(reads).toBe(1);
    c.set(AUTH_SETTINGS_TTL_MS);
    expect(await cache.get(A, "main", load)).toBe(9);
    c.set(AUTH_SETTINGS_TTL_MS + 1);
    expect(await cache.get(A, "main", load)).toBe(9);
    expect(reads).toBe(2);
    // Crear la fila marca el cambio: el null guardado se expulsa.
    const now = c.now();
    settingsChanged(A, "c3", now);
    const fresh = new AuthSettingsCache(c.now);
    value = null;
    c.set(now - 1);
    // (lectura anterior a la marca, no debe quedar)
    expect(await fresh.get(A, "c3", load)).toBeNull();
    c.set(now + AUTH_SETTINGS_BYPASS_MS);
    value = 12;
    expect(await fresh.get(A, "c3", load)).toBe(12);
  });

  it("C4: tras guardar (audit «settings») se lee de la base durante el margen y B/main no se expulsa", async () => {
    // audit() marca con la hora real: el reloj de la prueba parte de ella.
    const c = clock(Date.now());
    const cache = new AuthSettingsCache(c.now);
    const values: Record<string, number> = { [A + ":main"]: 5, [B + ":main"]: 60 };
    const l = loader(values);
    await cache.get(A, "main", l.for(A + ":main"));
    await cache.get(B, "main", l.for(B + ":main"));
    const db = { auditLog: { create: async () => ({}) } };
    await audit(db, { tenantId: A, branchId: "main", id: "u" } as any, "settings", "settings", "main");
    values[A + ":main"] = 30;
    // Durante el margen: cada petición lee (la transacción puede no haber confirmado).
    expect(await cache.get(A, "main", l.for(A + ":main"))).toBe(30);
    expect(await cache.get(A, "main", l.for(A + ":main"))).toBe(30);
    expect(await cache.get(B, "main", l.for(B + ":main"))).toBe(60);
    expect(l.calls.filter((k) => k === A + ":main")).toHaveLength(3);
    expect(l.calls.filter((k) => k === B + ":main")).toHaveLength(1);
    // Pasado el margen se vuelve a guardar.
    c.add(AUTH_SETTINGS_BYPASS_MS);
    await cache.get(A, "main", l.for(A + ":main"));
    await cache.get(A, "main", l.for(A + ":main"));
    expect(l.calls.filter((k) => k === A + ":main")).toHaveLength(4);
    // Otra entidad no marca nada.
    await audit(db, { tenantId: A, branchId: "main", id: "u" } as any, "update", "product", "p");
    await cache.get(A, "main", l.for(A + ":main"));
    expect(l.calls.filter((k) => k === A + ":main")).toHaveLength(4);
  });

  it("C5: diez lectores fríos comparten una lectura; una lectura vieja no repuebla tras la marca", async () => {
    const c = clock(9_000_000);
    const cache = new AuthSettingsCache(c.now);
    const slow = deferred<number | null>();
    let reads = 0;
    const firstLoad = () => (reads++, slow.promise);
    const readers = Array.from({ length: 10 }, () => cache.get(A, "c5", firstLoad));
    const bLoad = async () => (reads++, 60);
    expect(await cache.get(B, "c5", bLoad)).toBe(60);
    expect(reads).toBe(2);
    // La escritura confirma mientras la lectura vieja sigue en curso.
    settingsChanged(A, "c5", c.now());
    slow.resolve(5);
    expect(await Promise.all(readers)).toEqual(Array(10).fill(5));
    // Pasado el margen, la lectura vieja no quedó guardada: se relee.
    c.add(AUTH_SETTINGS_BYPASS_MS);
    let after = 0;
    expect(await cache.get(A, "c5", async () => (after++, 30))).toBe(30);
    expect(after).toBe(1);
    // B no se tocó.
    expect(await cache.get(B, "c5", bLoad)).toBe(60);
    expect(reads).toBe(2);
  });

  it("C6: un fallo sube tal cual (503 en el guard), sin valor vencido; al recuperarse vuelve a leer", async () => {
    const c = clock(0);
    const cache = new AuthSettingsCache(c.now);
    expect(await cache.get(A, "c6", async () => 20)).toBe(20);
    c.add(AUTH_SETTINGS_TTL_MS);
    const down = Object.assign(new Error("db down"), { code: "P1001" });
    await expect(cache.get(A, "c6", async () => Promise.reject(down))).rejects.toBe(down);
    await expect(cache.get(A, "c6", async () => Promise.reject(down))).rejects.toBe(down);
    expect(await cache.get(A, "c6", async () => 25)).toBe(25);
  });

  it("el guard guarda sólo el número de minutos: nada de usuario, sesión, equipo ni estado", () => {
    const src = readFileSync(join(root, "apps/api/src/common.ts"), "utf8");
    expect(src).not.toMatch(/public-catalog-core/);
    const call = src.slice(src.indexOf("this.settingsCache.get("), src.indexOf("const timeout ="));
    expect(call).toMatch(/user\.tenantId, user\.branchId/);
    expect(call).toMatch(/sessionTimeoutMinutes/);
    expect(call).not.toMatch(/authSession|terminal|lifecycle|permissions/);
  });
});

describe("índices · migración con tenantId al frente", () => {
  const dir = join(root, "apps/api/prisma/migrations");
  const name = "202612210001_producto_indices_rendimiento";
  const sql = readFileSync(join(dir, name, "migration.sql"), "utf8");
  const schema = readFileSync(join(root, "apps/api/prisma/schema.prisma"), "utf8");
  const EXPECTED: [string, string[]][] = [
    ["Sale", ["tenantId", "branchId", "createdAt"]],
    ["Sale", ["tenantId", "branchId", "status", "createdAt"]],
    ["Product", ["tenantId", "branchId", "active", "name"]],
    ["Product", ["categoryId"]],
    ["Variant", ["tenantId", "branchId", "active"]],
    ["Customer", ["tenantId", "branchId", "active", "name"]],
    ["CashSession", ["tenantId", "branchId", "openedAt"]],
    ["CashSession", ["tenantId", "branchId", "closedAt"]],
    ["Expense", ["tenantId", "branchId", "date"]],
    ["AuditLog", ["tenantId", "branchId", "createdAt"]],
    ["AuditLog", ["tenantId", "branchId", "action", "createdAt"]],
    ["Payment", ["tenantId", "entryType", "createdAt"]],
    ["PurchaseOrder", ["tenantId", "branchId", "createdAt"]],
    ["SupplierPayment", ["tenantId", "branchId", "createdAt"]],
    ["InventoryCount", ["tenantId", "branchId", "createdAt"]],
  ];
  const statements = sql
    .split("\n")
    .filter((l) => l.trim() && !l.trim().startsWith("--"));

  it("sólo crea esos 15 índices, con el nombre que genera Prisma e IF NOT EXISTS", () => {
    expect(statements).toEqual(
      EXPECTED.map(
        ([table, cols]) =>
          `CREATE INDEX IF NOT EXISTS "${table}_${cols.join("_")}_idx" ON "${table}"(${cols.map((c) => `"${c}"`).join(", ")});`,
      ),
    );
    expect(statements.join("\n")).not.toMatch(/CONCURRENTLY|EXCEPTION|ALTER TABLE|DROP|POLICY|UNIQUE/i);
  });

  it("schema.prisma declara los mismos @@index en cada modelo", () => {
    for (const [table, cols] of EXPECTED) {
      const body = schema.slice(schema.indexOf(`model ${table} {`));
      const block = body.slice(0, body.indexOf("\n}"));
      expect(block, table).toContain(`@@index([${cols.join(", ")}])`);
    }
  });

  it("prefijo único y posterior a todas las migraciones anteriores; sin la migración de la tienda", () => {
    const names = readdirSync(dir).filter((d) => /^\d{12}_/.test(d)).sort();
    expect(names.at(-1)).toBe(name);
    expect(names.filter((n) => n.startsWith(name.slice(0, 12)))).toEqual([name]);
    expect(names).not.toContain("202612180001_perf_indexes_auditoria");
  });
});
