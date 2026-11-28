// QA de la nube (22-nov): una prueba por hallazgo de docs/qa/HALLAZGOS_QA_NUBE_22NOV.md
// (hallazgos 1–17). Cada una usa `it.fails`: hoy el hallazgo está presente, la
// prueba falla por dentro y `it.fails` la deja en verde. Cuando ChatGPT arregle
// el hallazgo, `it.fails` se cambia a `it` (la prueba pasa a ser de regresión).
// Tipos: «conducta» = llama a la función real; «contrato de código» = lee el
// fuente y exige la corrección. Las de contrato no reproducen el error en
// ejecución; eso queda para la prueba HTTP con PostgreSQL (Q2/Q7).
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { isDatabaseUnavailable } from "../apps/api/src/database-errors";
import { strongPasswordSchema } from "../apps/api/src/password-policy";
import { tenantFromRequest } from "../apps/api/src/tenant-context";

const src = (rel: string) => readFileSync(resolve(process.cwd(), rel), "utf8");

describe("QA 22-nov · hallazgos de la ronda 1 y 2", () => {
  // 1 (Media): bcryptjs síncrono. En producto-nexora ya se usa compare/hash
  // asíncronos; este hallazgo no se reproduce en el código actual. Se deja como
  // guardia para que no vuelva.
  it("1 · login no usa bcrypt síncrono (contrato de código)", () => {
    expect(src("apps/api/src/auth.ts")).not.toMatch(/(compare|hash)Sync\(/);
  });

  // 2 (Baja): cuerpo JSON demasiado grande → 413, no 500. Contrato de código.
  it.fails(
    "2 · cuerpo JSON demasiado grande responde 413 (contrato de código)",
    () => {
      expect(src("apps/api/src/common.ts")).toMatch(
        /entity\.too\.large|PayloadTooLarge|413/,
      );
    },
  );

  // 3 (Baja): POST /api/auth/refresh da 400 sin sesión. Ubicación no encontrada
  // en producto-nexora; se verifica con HTTP en Q2. Placeholder de contrato.
  it.fails(
    "3 · refresh sin sesión no responde 400 (ubicación pendiente de confirmar)",
    () => {
      expect(src("apps/api/src/auth.ts")).toMatch(
        /\/refresh[\s\S]{0,400}(401|200)/,
      );
    },
  );

  // 4 (Media): recibir una orden de compra acepta cantidades fraccionarias en
  // productos por unidad. Contrato: receive() valida enteros.
  it.fails("4 · receive() valida unidades enteras (contrato de código)", () => {
    const inv = src("apps/api/src/inventory.ts");
    const start = inv.indexOf("async receive(");
    expect(start).toBeGreaterThan(-1);
    expect(inv.slice(start, start + 4000)).toMatch(/assertWholeUnits/);
  });

  // 5 (Media): la etiqueta del estado de resultados no cuadra con el monto.
  // Corregido en producto (commit 1acc77ba): ahora es prueba de regresión.
  it(
    "5 · estado de resultados: etiqueta de ganancia coherente con ventas con ITBIS (contrato de código)",
    () => {
      expect(src("apps/api/src/reports.ts")).not.toMatch(
        /ventas sin ITBIS − costo/,
      );
    },
  );

  // 6 (Media): la venta neta por devolución parcial difiere un centavo entre
  // reportes. Contrato: la línea NET redondea a centavos.
  it.fails(
    "6 · venta neta redondea la devolución prorrateada a centavos (contrato de código)",
    () => {
      expect(src("apps/api/src/reportes/ventas.ts")).toMatch(/NET[^\n]*ROUND/);
    },
  );

  // 7 (Baja): el mensaje de cobro no explica la transferencia pendiente.
  it.fails(
    "7 · cobro con transferencia pendiente explica el saldo reservado (contrato de código)",
    () => {
      expect(src("apps/api/src/sales.ts")).toMatch(
        /transferencias por verificar/,
      );
    },
  );

  // 8 (Baja): gasto con categoría inexistente responde 409 en vez de 400/404.
  it.fails(
    "8 · gasto valida que la categoría exista (contrato de código)",
    () => {
      const admin = src("apps/api/src/admin.ts");
      const start = admin.indexOf('@Post("expenses")');
      expect(start).toBeGreaterThan(-1);
      expect(admin.slice(start, start + 3000)).toMatch(
        /expenseCategory\.findFirst|Categoría de gasto no encontrada/,
      );
    },
  );

  // 9 (Media): un byte NUL en texto responde 503 DB_UNAVAILABLE. Conducta: un
  // error de Postgres 22021 no debe contarse como base no disponible.
  it.fails(
    "9 · byte NUL (22021) no se trata como base no disponible (conducta)",
    () => {
      const err = Object.assign(
        new Error('invalid byte sequence for encoding "UTF8": 0x00'),
        { name: "PrismaClientUnknownRequestError", code: "22021" },
      );
      expect(isDatabaseUnavailable(err)).toBe(false);
    },
  );

  // 10 (Baja): respuestas con datos sensibles sin Cache-Control. Ya corregido en
  // producto-nexora (main.ts:64 pone no-store); queda como guardia.
  it("10 · /api responde con Cache-Control: no-store por defecto (contrato de código)", () => {
    expect(src("apps/api/src/main.ts")).toMatch(/Cache-Control|no-store/);
  });

  // 11 (Baja): el esquema «bearer» en minúsculas no se reconoce. Conducta.
  it.fails("11 · el esquema bearer no distingue mayúsculas (conducta)", () => {
    const tenantId = "00000000-0000-4000-8000-0000000000aa";
    const payload = Buffer.from(JSON.stringify({ tenantId })).toString(
      "base64url",
    );
    const req = { headers: { authorization: `bearer h.${payload}.s` } } as any;
    expect(tenantFromRequest(req)).toBe(tenantId);
  });

  // 12 (Baja): en celular, el prefijo «Mi tienda /» quita espacio al nombre de la pantalla. Contrato CSS.
  it.fails(
    "12 · en 480 px se oculta el prefijo .breadcrumb-root (contrato CSS)",
    () => {
      const css = src("apps/web/src/styles.css");
      const start = css.indexOf(
        "Orden 99: con la letra mayor, en celulares angostos",
      );
      expect(start).toBeGreaterThan(-1);
      expect(css.slice(start, start + 600)).toMatch(
        /\.breadcrumb-root[^{]*\{[^}]*display:\s*none/,
      );
    },
  );

  // 13 (Baja): el precio y el costo de variante aceptan 0 y costos enormes. Contrato.
  it.fails(
    "13 · variantes exigen precio positivo y costo acotado (contrato de código)",
    () => {
      expect(src("apps/api/src/catalog.ts")).not.toMatch(
        /price: amount,\s*costAvg: amount,/,
      );
    },
  );

  // 14 (Baja): el flotante de Norexos tapa «Saltar por ahora» en Primeros pasos. Contrato CSS.
  it.fails(
    "14 · el flotante del asistente se oculta en la pantalla de Primeros pasos (contrato CSS)",
    () => {
      expect(src("apps/web/src/Assistant.css")).toMatch(/wizard-nav/);
    },
  );

  // 15 (Baja): los enlaces de secciones de /venta/ miden 19 px de alto en celular. Contrato CSS.
  it.fails(
    "15 · enlaces de /venta/ en celular tienen alto mínimo 24 px (contrato CSS)",
    () => {
      expect(src("apps/web/public/venta/venta.css")).toMatch(
        /\.desktop-nav a[^{]*\{[^}]*min-height:\s*24px/,
      );
    },
  );

  // 16 (Baja): el correo del login sin trim rechaza espacios. Contrato.
  it.fails(
    "16 · el campo email del login recorta espacios antes de validar (contrato de código)",
    () => {
      expect(src("apps/api/src/auth.ts")).toMatch(
        /email: z\.string\(\)\.trim\(\)\.email\(\)/,
      );
    },
  );

  // 17 (Baja): una clave de más de 72 bytes da el mensaje genérico. Conducta.
  it.fails(
    "17 · la clave de más de 72 bytes da un mensaje que dice el límite (conducta)",
    () => {
      const result = strongPasswordSchema.safeParse("ñ".repeat(40) + "Aa1!");
      expect(result.success).toBe(false);
      const message = result.success ? "" : result.error.issues[0].message;
      expect(message).toMatch(/72|bytes/i);
    },
  );
});
