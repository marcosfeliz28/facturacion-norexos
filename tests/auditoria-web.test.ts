// Auditoría de la web (apps/web/src), 18-dic-2026.
// 1) Pruebas unitarias de módulos pequeños que tenían pocas o ninguna.
// 2) Revisión del código fuente de pantallas .tsx: cada problema confirmado va
//    como it.fails(...) con un comentario «HALLAZGO» (la suite sigue verde y
//    la prueba empieza a fallar —avisando— el día que alguien lo corrija).
// Sin DOM: el entorno es node; lo que el navegador daría se simula a mano.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import { QueryClient } from "../apps/web/node_modules/@tanstack/react-query";

import { reportSecondaryLabel } from "../apps/web/src/reportSecondaryCopy";
import { watchTables } from "../apps/web/src/mobileTables";
import {
  courierCsv,
  courierPresets,
  expectedCents,
  feeText,
  suggestedCourierFee,
} from "../apps/web/src/courier-utils";
import {
  friendlyPasswordChangeError,
  isCashierPasswordRole,
  isTrivialCashierPassword,
  passwordChangeError,
  passwordPolicyForRole,
  passwordRules,
} from "../apps/web/src/passwordChange";
import {
  reportCellTextForLanguage,
  reportColumnIsMoney,
  reportLabel,
} from "../apps/web/src/reportPresentationCopy";
import { reportCellText } from "../packages/shared/src/index";
import {
  THEME_COLOR,
  THEME_KEY,
  applyTheme,
  followSystemTheme,
  initialTheme,
  resolveTheme,
} from "../apps/web/src/theme";
import { grossProfitLabel } from "../apps/web/src/dashboardProfitLabel";
import { handleCatalogImageError } from "../apps/web/src/catalogImage";
import { completeCashClose } from "../apps/web/src/cashCloseFlow";
import { creditPendingSummary } from "../apps/web/src/codPendingSummary";
import { posChargeDisabled } from "../apps/web/src/posChargeState";
import {
  MODAL_BLOCKED_POS_KEYS,
  blockPosShortcutWithModal,
} from "../apps/web/src/posKeyboard";
import { posStockLabel } from "../apps/web/src/posStockLabel";
import { whatsAppRecipient } from "../apps/web/src/whatsAppRecipient";
import { reportAppliedRange } from "../apps/web/src/reportDateRange";
import {
  isLargeForeignConfirmationError,
  largeForeignRetryInput,
} from "../apps/web/src/largeForeignConfirmation";
import { warehouseIncludesVariant } from "../apps/web/src/warehouseInventory";
import { dashboardSevenDayStart } from "../apps/web/src/dashboardPeriod";
import {
  DASHBOARD_QUERY_KEYS,
  coalescedInvalidator,
} from "../apps/web/src/liveInvalidation";
import {
  CASH_AMOUNT_HINT,
  parseCashAmount,
} from "../apps/web/src/cashAmountInput";
import {
  DRAFT_MAX_AGE_MS,
  draftExpired,
  inactivityWaits,
} from "../apps/web/src/cartDraftPolicy";

// ── Dobles para cartDraft.ts (IndexedDB y el almacén de la app) ─────────────
const rows = new Map<string, any>();
const sales = new Map<string, any>();
const listeners = new Set<(s: any, p: any) => void>();
const toasts: string[] = [];
const wholesaleCalls: boolean[] = [];
let failGet = false;
let state: any = {};
const resetState = () => {
  state = { user: null, cart: [], customerId: null, globalDiscount: 0 };
};
resetState();

vi.mock("../apps/web/src/api", () => ({
  localDB: {
    transaction: async (_m: string, _t: unknown, run: () => Promise<unknown>) =>
      run(),
    cache: {
      get: async (k: string) => {
        if (failGet) throw new Error("IndexedDB no disponible");
        return rows.get(k);
      },
      put: async (row: any) => void rows.set(row.key, structuredClone(row)),
      delete: async (k: string) => void rows.delete(k),
    },
    sales: { get: async (k: string) => sales.get(k) },
  },
  useStore: {
    getState: () => state,
    setState: (patch: any) => {
      const previous = state;
      state = { ...state, ...patch };
      for (const l of [...listeners]) l(state, previous);
    },
    subscribe: (l: any) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
  },
}));
vi.mock("../apps/web/src/Incentives", () => ({
  useWholesale: {
    getState: () => ({
      on: false,
      set: (v: boolean) => wholesaleCalls.push(v),
    }),
  },
}));
vi.mock("../apps/web/src/helpers", () => ({
  toast: (m: string) => toasts.push(m),
}));

const read = (path: string) => readFileSync(path, "utf8");
const lines = (path: string) => read(path).split("\n");

/** La etiqueta <img …> que empieza cerca de `line` (1-based, ±3 líneas). */
function imgTagNear(path: string, line: number) {
  const all = lines(path);
  for (let i = Math.max(0, line - 4); i < Math.min(all.length, line + 3); i++) {
    const at = all[i].indexOf("<img");
    if (at === -1) continue;
    const rest = all.slice(i).join("\n").slice(at);
    return rest.slice(0, rest.indexOf("/>") + 2);
  }
  throw new Error(`No hay <img> cerca de ${path}:${line}`);
}
/** Texto de las líneas [from, to] (1-based, inclusivo). */
const slice = (path: string, from: number, to: number) =>
  lines(path)
    .slice(from - 1, to)
    .join("\n");
const flush = async () => {
  for (let i = 0; i < 10; i++) await Promise.resolve();
};

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

// ═══════════════════════════ 1. Unidades ═══════════════════════════════════

describe("scanSound.ts: pitido del lector", () => {
  let storage: Map<string, string>;
  let oscillators: any[];
  let contexts: number;
  let vibrate: ReturnType<typeof vi.fn>;
  class FakeAudio {
    state = "suspended";
    currentTime = 5;
    destination = {};
    resumed = 0;
    constructor() {
      contexts++;
    }
    resume() {
      this.resumed++;
      this.state = "running";
      return Promise.resolve();
    }
    createGain() {
      return {
        gain: { setValueAtTime() {}, exponentialRampToValueAtTime() {} },
        connect() {},
      };
    }
    createOscillator() {
      const o: any = {
        type: "",
        frequency: { value: 0 },
        connect() {},
        start(t: number) {
          o.startAt = t;
        },
        stop(t: number) {
          o.stopAt = t;
        },
      };
      oscillators.push(o);
      return o;
    }
  }
  const load = async () => {
    vi.resetModules();
    return import("../apps/web/src/scanSound");
  };
  beforeEach(() => {
    storage = new Map();
    oscillators = [];
    contexts = 0;
    vibrate = vi.fn();
    vi.stubGlobal("localStorage", {
      getItem: (k: string) => storage.get(k) ?? null,
      setItem: (k: string, v: string) => void storage.set(k, v),
    });
    vi.stubGlobal("window", { AudioContext: FakeAudio });
    vi.stubGlobal("navigator", { vibrate });
  });

  it("viene encendido cuando nunca se eligió", async () => {
    const m = await load();
    expect(m.scanSoundEnabled()).toBe(true);
  });
  it("apagarlo guarda «off» y encenderlo «on» en este equipo", async () => {
    const m = await load();
    m.setScanSoundEnabled(false);
    expect(storage.get("nexora-scan-sound")).toBe("off");
    expect(m.scanSoundEnabled()).toBe(false);
    m.setScanSoundEnabled(true);
    expect(storage.get("nexora-scan-sound")).toBe("on");
    expect(m.scanSoundEnabled()).toBe(true);
  });
  it("sin almacenamiento (modo privado) queda encendido y no lanza", async () => {
    vi.stubGlobal("localStorage", {
      getItem: () => {
        throw new Error("SecurityError");
      },
      setItem: () => {
        throw new Error("SecurityError");
      },
    });
    const m = await load();
    expect(() => m.setScanSoundEnabled(false)).not.toThrow();
    expect(m.scanSoundEnabled()).toBe(true);
  });
  it("el tono de «agregado» es corto y agudo; el de error, largo y grave", async () => {
    const { TONES } = await load();
    expect(TONES.ok.frequency).toBeGreaterThan(TONES.error.frequency);
    expect(TONES.ok.seconds).toBeLessThan(TONES.error.seconds);
  });
  it("«ok» suena con onda senoidal a la frecuencia indicada y sin vibrar", async () => {
    const m = await load();
    m.scanBeep("ok");
    expect(oscillators).toHaveLength(1);
    expect(oscillators[0].type).toBe("sine");
    expect(oscillators[0].frequency.value).toBe(m.TONES.ok.frequency);
    expect(oscillators[0].stopAt).toBeCloseTo(5 + m.TONES.ok.seconds + 0.02);
    expect(vibrate).not.toHaveBeenCalled();
  });
  it("«error» suena con onda cuadrada y vibra 200 ms en el celular", async () => {
    const m = await load();
    m.scanBeep("error");
    expect(oscillators[0].type).toBe("square");
    expect(oscillators[0].frequency.value).toBe(220);
    expect(vibrate).toHaveBeenCalledWith(200);
  });
  it("apagado no crea audio ni vibra", async () => {
    storage.set("nexora-scan-sound", "off");
    const m = await load();
    m.scanBeep("error");
    expect(contexts).toBe(0);
    expect(vibrate).not.toHaveBeenCalled();
  });
  it("reutiliza un solo AudioContext para todos los pitidos", async () => {
    const m = await load();
    m.scanBeep("ok");
    m.scanBeep("ok");
    m.scanBeep("error");
    expect(contexts).toBe(1);
    expect(oscillators).toHaveLength(3);
  });
  it("usa webkitAudioContext en Safari antiguo", async () => {
    vi.stubGlobal("window", { webkitAudioContext: FakeAudio });
    const m = await load();
    m.scanBeep("ok");
    expect(contexts).toBe(1);
  });
  it("sin API de audio no lanza (el aviso en pantalla basta)", async () => {
    vi.stubGlobal("window", {});
    const m = await load();
    expect(() => m.scanBeep("error")).not.toThrow();
    expect(oscillators).toHaveLength(0);
  });
  it("un error del motor de audio se traga sin romper la caja", async () => {
    class Broken {
      constructor() {
        throw new Error("NotAllowedError");
      }
    }
    vi.stubGlobal("window", { AudioContext: Broken });
    const m = await load();
    expect(() => m.scanBeep("ok")).not.toThrow();
  });
});

describe("reportSecondaryCopy.ts: textos secundarios de reportes", () => {
  const source = read("apps/web/src/reportSecondaryCopy.ts");
  const entries = [...source.matchAll(/^\s*"([^"]+)":\s*"([^"]*)",?$/gm)].map(
    (m) => [m[1], m[2]] as const,
  );

  it("en español devuelve el texto tal cual, también los que tienen traducción", () => {
    expect(entries.length).toBeGreaterThan(60);
    for (const [es] of entries)
      expect(reportSecondaryLabel(es, false)).toBe(es);
  });
  it("en inglés cada etiqueta del diccionario se traduce a un texto no vacío", () => {
    for (const [es, en] of entries) {
      expect(en.trim()).not.toBe("");
      expect(reportSecondaryLabel(es, true)).toBe(en);
    }
  });
  it("un texto desconocido (dato del servidor) no se toca en inglés", () => {
    expect(reportSecondaryLabel("Banco Popular · 0042", true)).toBe(
      "Banco Popular · 0042",
    );
  });
  it("no traduce por coincidencia parcial ni ignora mayúsculas", () => {
    expect(reportSecondaryLabel("efectivo", true)).toBe("efectivo");
    expect(reportSecondaryLabel("Efectivo ", true)).toBe("Efectivo ");
  });
  it.each([
    ["Vendido neto", "Net sales"],
    ["Margen sobre precio", "Margin on sale price"],
    ["Crédito generado", "Credit generated"],
    ["Devolución a tarjeta", "Card return"],
    ["Contraentrega", "Cash on delivery"],
    ["Caja (turno)", "Register shift"],
  ])("«%s» en inglés es «%s»", (es, en) => {
    expect(reportSecondaryLabel(es, true)).toBe(en);
  });
  it("«Ingresó» y «Dinero ingresado» dicen lo mismo en inglés", () => {
    expect(reportSecondaryLabel("Ingresó", true)).toBe(
      reportSecondaryLabel("Dinero ingresado", true),
    );
  });
  it("la nota sobre devoluciones conserva las comillas « » en inglés", () => {
    const note = entries.find(([es]) => es.startsWith("«Vendido neto» resta"));
    expect(note).toBeDefined();
    expect(reportSecondaryLabel(note![0], true)).toMatch(/^«Net sales»/);
  });
  it("no hay claves repetidas (la última pisaría a la primera en silencio)", () => {
    const keys = entries.map(([es]) => es);
    expect(new Set(keys).size).toBe(keys.length);
  });
});

describe("mobileTables.ts: tablas como tarjetas en el móvil", () => {
  type FakeCell = ReturnType<typeof cell>;
  function cell(attrs: Record<string, string> = {}) {
    const a = new Map(Object.entries(attrs));
    return {
      attrs: a,
      hasAttribute: (k: string) => a.has(k),
      setAttribute: (k: string, v: string) => void a.set(k, v),
    };
  }
  function table(heads: (string | null)[], body: FakeCell[][], parent = true) {
    const classes = new Set<string>();
    const t = {
      classes,
      parentElement: parent
        ? { classList: { add: (c: string) => classes.add(c) } }
        : null,
      body,
      querySelectorAll: (sel: string) =>
        sel === "thead th"
          ? heads.map((h) => ({ textContent: h }))
          : t.body.map((children) => ({ children })),
    };
    return t;
  }
  const observers: any[] = [];
  let observer: any;
  beforeEach(() => {
    observers.length = 0;
    vi.stubGlobal(
      "MutationObserver",
      class {
        cb: () => void;
        opts: unknown;
        disconnected = false;
        constructor(cb: () => void) {
          this.cb = cb;
          observers.push(this);
        }
        observe(_root: unknown, opts: unknown) {
          this.opts = opts;
          observer = observers.at(-1);
        }
        disconnect() {
          this.disconnected = true;
        }
      },
    );
  });
  const root = (...tables: any[]) =>
    ({ querySelectorAll: () => tables }) as any;

  it("pone a cada celda la etiqueta de su columna y marca el contenedor", () => {
    const row = [cell(), cell()];
    const t = table([" Producto ", "Total"], [row]);
    watchTables(root(t));
    expect(row[0].attrs.get("data-label")).toBe("Producto");
    expect(row[1].attrs.get("data-label")).toBe("Total");
    expect(t.classes.has("table-cards")).toBe(true);
  });
  it("una celda sin encabezado recibe etiqueta vacía, no «undefined»", () => {
    const row = [cell(), cell(), cell()];
    watchTables(root(table(["A"], [row])));
    expect(row[2].attrs.get("data-label")).toBe("");
  });
  it("un encabezado sin texto queda como etiqueta vacía", () => {
    const row = [cell()];
    watchTables(root(table([null], [row])));
    expect(row[0].attrs.get("data-label")).toBe("");
  });
  it("no vuelve a etiquetar filas que ya tienen data-label", () => {
    const row = [cell({ "data-label": "Original" }), cell()];
    watchTables(root(table(["Nuevo", "B"], [row])));
    expect(row[0].attrs.get("data-label")).toBe("Original");
    expect(row[1].hasAttribute("data-label")).toBe(false);
  });
  it("salta las filas con colspan (mensajes de «sin datos»)", () => {
    const row = [cell({ colspan: "4" })];
    watchTables(root(table(["A", "B"], [row])));
    expect(row[0].hasAttribute("data-label")).toBe(false);
  });
  it("una tabla sin encabezados no se convierte en tarjetas", () => {
    const t = table([], [[cell()]]);
    watchTables(root(t));
    expect(t.classes.size).toBe(0);
  });
  it("una tabla suelta (sin contenedor) se ignora sin lanzar", () => {
    const row = [cell()];
    expect(() => watchTables(root(table(["A"], [row], false)))).not.toThrow();
    expect(row[0].hasAttribute("data-label")).toBe(false);
  });
  it("observa el árbol completo y etiqueta las filas que llegan después", () => {
    const t = table(["A"], []);
    watchTables(root(t));
    expect(observer.opts).toEqual({ childList: true, subtree: true });
    const late = [cell()];
    t.body.push(late);
    observer.cb();
    expect(late[0].attrs.get("data-label")).toBe("A");
  });
  it("la función devuelta desconecta el observador", () => {
    const stop = watchTables(root());
    expect(observer.disconnected).toBe(false);
    stop();
    expect(observer.disconnected).toBe(true);
  });
});

describe("operationsLanguage.ts: textos de Operaciones", () => {
  let lang: "es" | "en" = "es";
  const load = async () => {
    vi.resetModules();
    vi.doMock("../apps/web/src/inicioLanguage", () => ({
      useLanguage: () => lang,
    }));
    const m = await import("../apps/web/src/operationsLanguage");
    vi.doUnmock("../apps/web/src/inicioLanguage");
    return m.useOperationsText();
  };
  const source = read("apps/web/src/operationsLanguage.ts");
  const entries = [...source.matchAll(/^\s*"([^"]+)":\s*"([^"]*)",?$/gm)].map(
    (m) => [m[1], m[2]] as const,
  );

  it("en español devuelve cada texto sin cambios", async () => {
    lang = "es";
    const ot = await load();
    expect(ot("Cancelar")).toBe("Cancelar");
    expect(ot("Cerrar mes")).toBe("Cerrar mes");
  });
  it.each([
    ["Cancelar", "Cancel"],
    ["Cerrar mes", "Close month"],
    ["Bitácora", "Audit log"],
    ["PIN de 6 dígitos", "6-digit PIN"],
    ["República Dominicana · RD$", "Dominican Republic · RD$"],
  ])("en inglés «%s» es «%s»", async (es, en) => {
    lang = "en";
    const ot = await load();
    expect(ot(es)).toBe(en);
  });
  it("en inglés no traduce datos: montos, nombres y códigos quedan igual", async () => {
    lang = "en";
    const ot = await load();
    for (const value of ["RD$ 1,500.00", "María Pérez", "B0100000001"])
      expect(ot(value)).toBe(value);
  });
  it("las dos variantes del texto de cierre de mes (con y sin espacio) se traducen igual", async () => {
    lang = "en";
    const ot = await load();
    const tail =
      "). Después no se recalcula: las ventas tardías y devoluciones de este mes contarán en el mes siguiente.";
    expect(ot(tail)).toBe(ot(" " + tail));
  });
  it("ninguna traducción del diccionario está vacía", () => {
    expect(entries.length).toBeGreaterThan(140);
    for (const [, en] of entries) expect(en.trim()).not.toBe("");
  });
  it("las piezas que se concatenan conservan su puntuación inicial en inglés", () => {
    for (const [es, en] of entries)
      if (es.startsWith(".")) expect(en.startsWith(".")).toBe(true);
  });
  it("no hay claves repetidas con traducciones distintas", () => {
    const seen = new Map<string, string>();
    for (const [es, en] of entries) {
      if (seen.has(es)) expect(seen.get(es)).toBe(en);
      seen.set(es, en);
    }
  });
});

describe("cartDraft.ts: borrador del carrito por usuario", () => {
  type CartDraftModule = typeof import("../apps/web/src/cartDraft");
  let m: CartDraftModule;
  const item = (id: string, qty = 1) => ({
    qty,
    price: "100.00",
    variant: { id, sku: "SKU-" + id, costAvg: "55.00", lots: [{ id: "L1" }] },
    product: { id: "p-" + id, name: "Proteína " + id, variants: [{ id }] },
  });
  const draft = (over: Record<string, unknown> = {}) => ({
    key: "cart-draft:u1",
    data: {
      items: [item("v1", 2), item("v2", 1)],
      customerId: "c9",
      globalDiscount: 5,
      wholesale: false,
      savedAt: Date.now() - 3_600_000,
      revision: "rev-1",
      ...over,
    },
  });
  const login = async (id = "u1") => {
    (await import("../apps/web/src/api")).useStore.setState({ user: { id } });
    await flush();
  };
  beforeEach(async () => {
    rows.clear();
    sales.clear();
    listeners.clear();
    toasts.length = 0;
    wholesaleCalls.length = 0;
    failGet = false;
    resetState();
    vi.resetModules();
    m = await import("../apps/web/src/cartDraft");
  });

  it("la clave del borrador es por usuario", () => {
    expect(m.draftKey("u1")).toBe("cart-draft:u1");
    expect(m.draftKey("u1")).not.toBe(m.draftKey("u2"));
  });
  it("leanItem quita costo y lotes y vacía las variantes, sin tocar el original", () => {
    const original = item("v1", 3);
    const lean = m.leanItem(original as any) as any;
    expect(lean.variant).not.toHaveProperty("costAvg");
    expect(lean.variant).not.toHaveProperty("lots");
    expect(lean.variant.sku).toBe("SKU-v1");
    expect(lean.product.variants).toEqual([]);
    expect(lean.qty).toBe(3);
    expect(original.variant.costAvg).toBe("55.00");
    expect(original.product.variants).toHaveLength(1);
  });
  it("al entrar recupera el carrito guardado y avisa cuántos artículos son", async () => {
    rows.set("cart-draft:u1", draft());
    m.keepCartDraft();
    await login();
    expect(state.cart).toHaveLength(2);
    expect(state.customerId).toBe("c9");
    expect(state.globalDiscount).toBe(5);
    expect(toasts).toEqual(["Se recuperó tu venta en curso (3 artículos)."]);
  });
  it("con una sola unidad el aviso va en singular", async () => {
    rows.set("cart-draft:u1", draft({ items: [item("v1", 1)] }));
    m.keepCartDraft();
    await login();
    expect(toasts).toEqual(["Se recuperó tu venta en curso (1 artículo)."]);
  });
  it("un borrador de más de 12 h es de otro turno: se borra y no se recupera", async () => {
    rows.set(
      "cart-draft:u1",
      draft({ savedAt: Date.now() - DRAFT_MAX_AGE_MS - 60_000 }),
    );
    m.keepCartDraft();
    await login();
    expect(state.cart).toEqual([]);
    expect(rows.has("cart-draft:u1")).toBe(false);
    expect(toasts).toEqual([]);
  });
  it("uno de 11 h 59 min todavía se recupera", async () => {
    rows.set(
      "cart-draft:u1",
      draft({ savedAt: Date.now() - DRAFT_MAX_AGE_MS + 60_000 }),
    );
    m.keepCartDraft();
    await login();
    expect(state.cart).toHaveLength(2);
  });
  it("un borrador corrupto (texto en vez de objeto) se descarta sin lanzar", async () => {
    rows.set("cart-draft:u1", { key: "cart-draft:u1", data: '{"items":[' });
    m.keepCartDraft();
    await login();
    expect(state.cart).toEqual([]);
    expect(rows.has("cart-draft:u1")).toBe(false);
  });
  it("un savedAt que no es número se trata como vencido", async () => {
    rows.set("cart-draft:u1", draft({ savedAt: "ayer" }));
    m.keepCartDraft();
    await login();
    expect(state.cart).toEqual([]);
    expect(rows.has("cart-draft:u1")).toBe(false);
  });
  it("un descuento global ilegible vuelve a 0 y un cliente ausente a null", async () => {
    rows.set(
      "cart-draft:u1",
      draft({ globalDiscount: "abc", customerId: undefined }),
    );
    m.keepCartDraft();
    await login();
    expect(state.globalDiscount).toBe(0);
    expect(state.customerId).toBeNull();
  });
  it("recupera también el modo «al por mayor»", async () => {
    rows.set("cart-draft:u1", draft({ wholesale: true }));
    m.keepCartDraft();
    await login();
    expect(wholesaleCalls).toEqual([true]);
  });
  it("si el cobro de ese carrito ya está guardado en el equipo, no se vuelve a ofrecer", async () => {
    sales.set("uuid-1", { offlineUuid: "uuid-1" });
    rows.set(
      "cart-draft:u1",
      draft({ attempt: { key: "k1", uuid: "uuid-1", capturedAt: "x" } }),
    );
    m.keepCartDraft();
    await login();
    expect(state.cart).toEqual([]);
    expect(rows.has("cart-draft:u1")).toBe(false);
  });
  it("un cobro pendiente vuelve con el carrito para reusar su offlineUuid", async () => {
    const attempt = { key: "k1", uuid: "uuid-2", capturedAt: "x" };
    rows.set("cart-draft:u1", draft({ attempt }));
    m.keepCartDraft();
    await login();
    expect(m.restoredAttempt("k1")).toEqual(attempt);
    expect(m.restoredAttempt("otra")).toBeNull();
  });
  it("si IndexedDB falla al leer, entra con el carrito vacío y sin lanzar", async () => {
    failGet = true;
    m.keepCartDraft();
    await login();
    expect(state.cart).toEqual([]);
    expect(toasts).toEqual([]);
  });
  it("un borrador sin artículos no se recupera ni avisa", async () => {
    rows.set("cart-draft:u1", draft({ items: [] }));
    m.keepCartDraft();
    await login();
    expect(state.cart).toEqual([]);
    expect(toasts).toEqual([]);
  });
  it("cada cambio del carrito se guarda 600 ms después, en versión ligera", async () => {
    vi.useFakeTimers();
    m.keepCartDraft();
    await login();
    const { useStore } = await import("../apps/web/src/api");
    useStore.setState({ cart: [item("v1", 2)] });
    await flush();
    expect(rows.has("cart-draft:u1")).toBe(false);
    vi.advanceTimersByTime(600);
    await flush();
    const saved = rows.get("cart-draft:u1");
    expect(saved.data.items[0].variant).not.toHaveProperty("costAvg");
    expect(typeof saved.data.revision).toBe("string");
    expect(saved.data.savedAt).toBeGreaterThan(0);
  });
  it("rememberAttempt guarda el cobro con el borrador antes de enviarlo", async () => {
    m.keepCartDraft();
    await login();
    const { useStore } = await import("../apps/web/src/api");
    useStore.setState({ cart: [item("v1")] });
    await m.rememberAttempt({ key: "k", uuid: "u-9", capturedAt: "t" });
    expect(rows.get("cart-draft:u1").data.attempt.uuid).toBe("u-9");
  });
  it("discardCartDraft borra el borrador y sella el carrito vendido", async () => {
    vi.useFakeTimers();
    m.keepCartDraft();
    await login();
    const { useStore } = await import("../apps/web/src/api");
    useStore.setState({ cart: [item("v1")] });
    await m.rememberAttempt({ key: "k", uuid: "u-9", capturedAt: "t" });
    expect(rows.has("cart-draft:u1")).toBe(true);
    await m.discardCartDraft();
    expect(rows.has("cart-draft:u1")).toBe(false);
    expect(m.restoredAttempt("k")).toBeNull();
    useStore.setState({ cart: [item("v1"), item("v2")] });
    vi.advanceTimersByTime(5_000);
    await flush();
    expect(rows.has("cart-draft:u1")).toBe(false);
  });
  it("keepDraftThrough conserva el borrador propio al cerrar sesión", async () => {
    m.keepCartDraft();
    await login();
    const { useStore } = await import("../apps/web/src/api");
    useStore.setState({ cart: [item("v1")] });
    const close = vi.fn(async () => {});
    await m.keepDraftThrough(close);
    const kept = (close.mock.calls[0] as any)[0];
    expect(kept).toHaveLength(1);
    expect(kept[0].key).toBe("cart-draft:u1");
  });
  it("keepDraftThrough sin sesión no conserva nada", async () => {
    const close = vi.fn(async () => {});
    await m.keepDraftThrough(close);
    expect(close).toHaveBeenCalledWith([]);
  });
  it("cambio de vendedor con PIN: el carrito se guarda a nombre de quien sale", async () => {
    m.keepCartDraft();
    await login("u1");
    const { useStore } = await import("../apps/web/src/api");
    useStore.setState({ cart: [item("v1")] });
    useStore.setState({ user: { id: "u2" } });
    await flush();
    expect(rows.get("cart-draft:u1").data.items).toHaveLength(1);
    expect(state.cart).toEqual([]);
  });
  it("la barrera de recarga deja pasar con carrito vacío y sin borrador pendiente", async () => {
    m.keepCartDraft();
    await login();
    expect(await m.flushEmptyDraftBeforeReload()).toBe(true);
  });
  it("la barrera de recarga bloquea mientras hay artículos en el carrito", async () => {
    m.keepCartDraft();
    await login();
    const { useStore } = await import("../apps/web/src/api");
    useStore.setState({ cart: [item("v1")] });
    expect(await m.flushEmptyDraftBeforeReload()).toBe(false);
  });
});

describe("cartDraftPolicy.ts: caducidad e inactividad", () => {
  const now = 1_800_000_000_000;
  it.each([
    [now - 1000, false],
    [now - DRAFT_MAX_AGE_MS, false],
    [now - DRAFT_MAX_AGE_MS - 1, true],
    [0, true],
    [-5, true],
    [Number.NaN, true],
    ["1800000000000", false],
    [undefined, true],
  ])("draftExpired(%s) es %s", (savedAt, expected) => {
    expect(draftExpired(savedAt, now)).toBe(expected);
  });
  it("ventas sin conexión pendientes y sin red esperan sin tope", () => {
    expect(
      inactivityWaits({
        cartItems: 0,
        pendingSales: 1,
        online: false,
        untouchedMs: 99 * 3_600_000,
        timeoutMs: 60_000,
      }),
    ).toBe(true);
  });
});

describe("courier-utils.ts: envío del mensajero", () => {
  it.each([
    ["0", "0"],
    ["0.5", "0.5"],
    ["250", "250"],
    ["450.00", "450.00"],
    ["4999.99", "4999.99"],
    ["5000", "5000"],
    ["5000.00", "5000.00"],
    [" 300 ", "300"],
    [400, "400"],
  ])("feeText acepta %j → %j", (input, out) => {
    expect(feeText(input)).toBe(out);
  });
  it.each([
    [""],
    ["-1"],
    ["01"],
    ["5000.01"],
    ["5001"],
    ["10000"],
    ["1.234"],
    [".5"],
    ["1e3"],
    ["1,000"],
    ["abc"],
    [5000.5],
    [0.1 + 0.2],
    [Number.NaN],
  ])("feeText rechaza %j", (input) => {
    expect(() => feeText(input)).toThrow(/entre RD\$ 0 y RD\$ 5,000/);
  });
  it("expectedCents suma 0 + 0 sin error y rechaza montos con coma", () => {
    expect(expectedCents("0", "0")).toBe(0);
    expect(() => expectedCents("1,500", "100")).toThrow("Monto inválido.");
  });
  it("suggestedCourierFee no propone envío si el banco recibió menos", () => {
    expect(suggestedCourierFee("15000", "15550")).toBeNull();
    expect(suggestedCourierFee("15550", "15550")).toBeNull();
  });
  it("cada importe aprobado se reconoce a partir de la diferencia", () => {
    for (const fee of courierPresets)
      expect(suggestedCourierFee(String(1000 + fee), "1000")).toBe(fee);
  });
  it("courierCsv: BOM, encabezado, fin de línea CRLF y cliente vacío", () => {
    const csv = courierCsv([
      {
        invoice: "F-1",
        customer: null,
        date: "2026-12-18T16:00:00Z",
        courierName: "Pedro",
        courierFee: "250",
      },
    ]);
    expect(csv.startsWith("\uFEFF")).toBe(true);
    const [header, row, last] = csv.slice(1).split("\r\n");
    expect(header).toBe('"Fecha","Factura","Cliente","Mensajero","Envío RD$"');
    expect(row).toContain('"F-1",""');
    expect(row).toContain("18/12/2026");
    expect(last).toBe("");
  });
  it("courierCsv duplica comillas y neutraliza fórmulas con espacios delante", () => {
    const csv = courierCsv([
      {
        invoice: 'F "2"',
        customer: "  =HYPERLINK(1)",
        date: "2026-12-18T16:00:00Z",
        courierName: "@Juan",
        courierFee: "0",
      },
    ]);
    expect(csv).toContain('"F ""2"""');
    expect(csv).toContain(`"'  =HYPERLINK(1)"`);
    expect(csv).toContain(`"'@Juan"`);
  });
});

describe("passwordChange.ts: contraseñas por rol", () => {
  it.each([
    ["seller", true],
    ["cashier", true],
    ["cajero", true],
    [" Seller ", true],
    ["CAJERO", true],
    ["cashier-six-digits", true],
    ["strong", false],
    ["admin", false],
    ["manager", false],
    ["cajera", false],
    ["", false],
    [null, false],
    [undefined, false],
  ])("isCashierPasswordRole(%j) es %s", (role, expected) => {
    expect(isCashierPasswordRole(role)).toBe(expected);
  });
  it.each([
    ["seller", "cashier-six-digits"],
    ["  CASHIER", "cashier-six-digits"],
    ["admin", "strong"],
    ["cashier-six-digits", "strong"],
    [null, "strong"],
  ])("passwordPolicyForRole(%j) es %s", (role, policy) => {
    expect(passwordPolicyForRole(role)).toBe(policy);
  });
  it.each([
    ["111111", true],
    ["123456", true],
    ["987654", true],
    ["890123", true],
    ["210987", true],
    ["112233", true],
    ["121212", true],
    ["123123", true],
    ["010101", true],
    ["12345", true],
    ["12a456", true],
    ["583920", false],
    ["135790", false],
    ["102938", false],
  ])("isTrivialCashierPassword(%s) es %s", (pin, expected) => {
    expect(isTrivialCashierPassword(pin)).toBe(expected);
  });
  it("las reglas fuertes son cinco y una contraseña completa las cumple todas", () => {
    const rules = passwordRules("Abcdefghij1!");
    expect(rules).toHaveLength(5);
    expect(rules.every((r) => r.met)).toBe(true);
  });
  it("mayúscula y minúscula aceptan letras con tilde y ñ", () => {
    const rules = passwordRules("ÑANDÚñandú12#");
    expect(rules.find((r) => r.label.startsWith("Mayúscula"))!.met).toBe(true);
    expect(rules.find((r) => r.label.startsWith("Minúscula"))!.met).toBe(true);
  });
  it("una contraseña de 11 caracteres no cumple la regla de longitud", () => {
    expect(passwordRules("Abcdefgh1!x")[0].met).toBe(false);
  });
  it("la política de cajero tiene una sola regla: 6 números", () => {
    expect(passwordRules("123456", "cashier-six-digits")).toEqual([
      { label: "6 números", met: true },
    ]);
    expect(passwordRules("12345a", "cashier-six-digits")[0].met).toBe(false);
  });
  it.each([
    [
      "12345",
      "123456",
      "000000",
      "required",
      "cashier-six-digits",
      /exactamente 6 números/,
    ],
    [
      "123456",
      "123456",
      "000000",
      "required",
      "cashier-six-digits",
      /secuencia/,
    ],
    ["abc", "abc", "x", "required", "strong", /cinco reglas/],
    [
      "Aa1!" + "x".repeat(69),
      "Aa1!" + "x".repeat(69),
      "x",
      "required",
      "strong",
      /demasiado larga/,
    ],
    [
      "Abcdefghij1!",
      "Abcdefghij1!",
      "Abcdefghij1!",
      "required",
      "strong",
      /la temporal/,
    ],
    [
      "Abcdefghij1!",
      "Abcdefghij1!",
      "Abcdefghij1!",
      "voluntary",
      "strong",
      /la actual/,
    ],
    [
      "Abcdefghij1!",
      "Abcdefghij1?",
      "Old",
      "required",
      "strong",
      /no coinciden/,
    ],
    [
      "583920",
      "583921",
      "000000",
      "required",
      "cashier-six-digits",
      /no coinciden/,
    ],
  ] as const)(
    "passwordChangeError(%s, …, %s, %s) da el mensaje esperado",
    (value, confirm, current, mode, policy, message) => {
      expect(
        passwordChangeError(value, confirm, current, mode, policy),
      ).toMatch(message);
    },
  );
  it("passwordChangeError devuelve vacío cuando todo está bien", () => {
    expect(passwordChangeError("Abcdefghij1!", "Abcdefghij1!", "Old")).toBe("");
    expect(
      passwordChangeError(
        "583920",
        "583920",
        "000000",
        "required",
        "cashier-six-digits",
      ),
    ).toBe("");
  });
  it.each([
    [new Error("Failed to fetch"), "required", "strong", /la temporal/],
    [new Error("network error"), "voluntary", "strong", /la anterior/],
    [new Error("429 Too Many Requests"), "voluntary", "strong", /15 minutos/],
    [
      new Error("demasiados intentos"),
      "required",
      "strong",
      /Espera un momento/,
    ],
    [
      new Error("Las contraseñas no coinciden"),
      "required",
      "strong",
      /no coinciden/,
    ],
    [new Error("Debe ser distinta"), "voluntary", "strong", /la actual/],
    [
      new Error("La contraseña actual no es correcta"),
      "voluntary",
      "strong",
      /actual no es correcta/,
    ],
    [
      new Error("Debe tener 6 dígitos"),
      "required",
      "cashier-six-digits",
      /ni números repetidos/,
    ],
    [{ message: "Failed to fetch" }, "required", "strong", /cinco reglas/],
  ] as const)(
    "friendlyPasswordChangeError(%s, %s, %s) no expone detalles del servidor",
    (error, mode, policy, message) => {
      const text = friendlyPasswordChangeError(error, mode, policy);
      expect(text).toMatch(message);
      expect(text).not.toMatch(/stack|prisma|zod|500/i);
    },
  );
  it("«actual no es correcta» en el cambio obligatorio cae al mensaje general", () => {
    expect(
      friendlyPasswordChangeError(
        new Error("La contraseña actual no es correcta"),
      ),
    ).toMatch(/la contraseña temporal y las cinco reglas/);
  });
});

describe("reportPresentationCopy.ts: títulos y columnas de reportes", () => {
  // Los 20 reportes de la lista fija de Management.tsx (reportList) y los 7
  // grupos plegables (REPORT_GROUPS), con su título en inglés.
  it.each([
    ["Ventas detalladas", "Detailed sales"],
    ["Consumo mensual", "Monthly consumption"],
    ["Inventario valorizado", "Inventory value"],
    ["Kardex", "Stock ledger"],
    ["Stock bajo y reposición", "Low stock and replenishment"],
    ["Productos sin movimiento", "Products without movement"],
    ["Lotes próximos a vencer", "Expiring batches"],
    ["Clasificación ABC", "ABC classification"],
    ["Gastos y presupuesto", "Expenses and budget"],
    ["Estado de resultados", "Income statement"],
    ["Cierres y diferencias", "Closings and discrepancies"],
    ["Ventas por vendedor", "Sales by salesperson"],
    ["Ventas por método de pago", "Sales by payment method"],
    [
      "Ventas por categoría y forma de pago (% y monto)",
      "Sales by category and payment method (% and amount)",
    ],
    ["Ingresos por día y método", "Income by day and method"],
    ["Informe formal diario/mensual", "Formal daily/monthly report"],
    ["Devoluciones y descuentos", "Returns and discounts"],
    ["Mejores clientes", "Top customers"],
    ["Compras y cuentas por pagar", "Purchases and payables"],
    ["Ventas", "Sales"],
    ["Caja y pagos", "Register and payments"],
    ["Contraentregas y crédito", "Delivery and credit"],
    ["Clientes", "Customers"],
    ["Inventario", "Inventory"],
    ["Vendedoras", "Sales staff"],
    ["Margen y resultados", "Margin and results"],
  ])("reportLabel(«%s») en inglés es «%s» y en español no cambia", (es, en) => {
    expect(reportLabel(es, true)).toBe(en);
    expect(reportLabel(es, false)).toBe(es);
  });
  it("cada título de la lista fija de Management.tsx tiene traducción", () => {
    const src = read("apps/web/src/Management.tsx");
    const block = src.slice(
      src.indexOf("const reportList = ["),
      src.indexOf("const REPORT_GROUPS"),
    );
    const titles = [...block.matchAll(/\[\s*"[^"]+",\s*"([^"]+)",?\s*\]/g)].map(
      (m) => m[1],
    );
    expect(titles).toHaveLength(20);
    for (const title of titles)
      expect(reportLabel(title, true)).not.toBe(title);
  });
  it("los títulos de los 40 reportes del servidor llegan en español y no se traducen", () => {
    // Comportamiento actual documentado: reportLabel solo cubre la lista fija.
    const dir = "apps/api/src/reportes";
    const titles = readdirSync(dir)
      .filter((f) => f.endsWith(".ts"))
      .flatMap((f) =>
        [...read(`${dir}/${f}`).matchAll(/title: "([^"]+)"/g)].map((m) => m[1]),
      );
    expect(titles.length).toBeGreaterThan(35);
    for (const title of titles) expect(reportLabel(title, true)).toBe(title);
  });

  // ITBIS: la utilidad de «Utilidad por producto» es venta CON ITBIS − costo
  // (apps/api/src/reports.ts, «Regla de la dueña (#8)»).
  const profitLabels = [
    "Utilidad por producto",
    "Ganancia",
    "Margen",
    "Margen y resultados",
  ];
  it.each(profitLabels)(
    "«%s» en inglés no afirma que la utilidad excluye el ITBIS",
    (es) => {
      expect(reportLabel(es, true)).not.toMatch(
        /excl|before tax|net of tax|pre-tax|without tax/i,
      );
      expect(reportLabel(es, false)).not.toMatch(/sin ITBIS/i);
    },
  );
  it("la ganancia bruta del tablero dice con o sin ITBIS según el ajuste, en ambos idiomas", () => {
    expect(grossProfitLabel(true, "es")).toBe("Ganancia bruta (con ITBIS)");
    expect(grossProfitLabel(false, "es")).toBe("Ganancia bruta (con ITBIS)");
    expect(grossProfitLabel(true, "en")).toMatch(/tax included/);
    expect(grossProfitLabel(false, "en")).toMatch(/tax included/);
  });
  it("el título del servidor «Utilidad bruta por mes» dice que la venta lleva ITBIS", () => {
    const title = "Utilidad bruta por mes (venta con ITBIS − costo)";
    expect(read("apps/api/src/reportes/margen.ts")).toContain(title);
    expect(reportLabel(title, true)).toContain("con ITBIS");
  });
  // CORREGIDO (antes HALLAZGO): el reporte «Utilidad por producto» calcula
  // Ventas CON ITBIS y Utilidad = Ventas − Costo; ahora el título lo dice en
  // ambos idiomas (reportPresentationCopy.ts, spanishCopy y copy).
  it("«Utilidad por producto» indica que la utilidad incluye ITBIS", () => {
    expect(read("apps/api/src/reports.ts")).toMatch(
      /Ventas,\s*Costo,\s*Utilidad: money\(d\(Ventas\)\.minus\(Costo\)\)/,
    );
    expect(reportLabel("Utilidad por producto", false)).toBe(
      "Utilidad por producto (con ITBIS)",
    );
    expect(reportLabel("Utilidad por producto", true)).toBe(
      "Profit by product (tax included)",
    );
  });
  // HALLAZGO: el Estado de resultados rotula «Ganancia bruta (ventas con ITBIS
  // − costo)» la cifra summary.grossProfit, que el dashboard calcula como
  // ventas SIN ITBIS − costo (net = revenue − tax). La etiqueta dice lo
  // contrario del cálculo (apps/api/src/reports.ts:1131 y :618).
  it("Corregido: la «Ganancia bruta» del Estado de resultados ya no dice «con ITBIS» cuando se calcula sin ITBIS", () => {
    const api = read("apps/api/src/reports.ts");
    expect(api).toMatch(/net = money\(d\(revenue\)\.minus\(tax\)\)/);
    expect(api).toMatch(/grossProfit: money\(d\(net\)\.minus\(cost\)\)/);
    const label = api.match(
      /Concepto: "([^"]+)",\s*Monto: summary\.grossProfit/,
    )![1];
    expect(label).toMatch(/sin ITBIS/);
  });
  // CORREGIDO (antes HALLAZGO): en inglés la columna «Utilidad» del reporte de
  // utilidad y «Cobros de crédito» de Ventas por método de pago se traducen.
  it("las columnas «Utilidad» y «Cobros de crédito» se traducen al inglés", () => {
    expect(reportLabel("Utilidad", true)).toBe("Profit");
    expect(reportLabel("Cobros de crédito", true)).toBe("Credit collections");
    expect(reportLabel("Utilidad", false)).toBe("Utilidad");
  });

  it.each([
    ["by-payment", "Método", "cash", "Cash"],
    ["by-payment", "Método", "transfer", "Bank transfer"],
    ["by-payment", "Método", "cod", "Cash on delivery"],
    ["returns-discounts", "Evento", "discount_approved", "Discount approved"],
    ["kardex", "Tipo", "return_waste", "Returned item written off"],
    ["kardex", "Tipo", "transfer_out", "Transfer sent"],
  ])(
    "en inglés %s/%s traduce el código «%s» a «%s»",
    (report, key, code, en) => {
      expect(reportCellTextForLanguage(report, key, code, true)).toBe(en);
    },
  );
  it("en español usa el mismo texto que Excel y PDF (reportCellText compartido)", () => {
    for (const [report, key, code] of [
      ["by-payment", "Método", "card"],
      ["kardex", "Tipo", "purchase"],
      ["returns-discounts", "Evento", "void"],
    ])
      expect(reportCellTextForLanguage(report, key, code, false)).toBe(
        reportCellText(report, key, code),
      );
    expect(
      reportCellTextForLanguage("by-payment", "Método", "card", false),
    ).not.toBe("card");
  });
  it("no traduce columnas ajenas, códigos desconocidos ni valores no textuales", () => {
    expect(reportCellTextForLanguage("sales", "Método", "cash", true)).toBe(
      "cash",
    );
    expect(
      reportCellTextForLanguage("by-payment", "Método", "crypto", true),
    ).toBe("crypto");
    expect(reportCellTextForLanguage("by-payment", "Método", 42, true)).toBe(
      42,
    );
    expect(
      reportCellTextForLanguage("by-payment", "Método", null, true),
    ).toBeNull();
  });

  it.each([
    ["sales", "ITBIS", true],
    ["cash", "Diferencia_efectivo", true],
    ["cash", "Diferencia_tarjeta", true],
    ["profit", "Utilidad", true],
    ["customers", "Saldo", true],
    ["sales", "Saldo_crédito", true],
    ["x", "Precio promedio", true],
    ["x", "Facturas", false],
    ["x", "Días restantes", false],
    ["x", "Descuento %", false],
    ["x", "Clientes nuevos", false],
    ["x", "Margen_%", false],
  ])("reportColumnIsMoney(%s, %s) es %s", (report, key, expected) => {
    expect(reportColumnIsMoney(report, key)).toBe(expected);
  });
  // CORREGIDO (antes HALLAZGO): columnas de dinero que el reporte entrega y
  // antes se veían como número suelto (1,500) en vez de RD$ 1,500.00:
  // «Esperado» y «Contado» de Cierres y diferencias (reports.ts:1119-1120),
  // «Compras», «Pagado» y «Pendiente» de Compras y cuentas por pagar
  // (reports.ts:1183-1185) y «Cobros_de_crédito» de Ventas por método de pago
  // (reports.ts:1332). La lista de palabras está en reportPresentationCopy.ts:119.
  it.each([
    ["cash", "Esperado"],
    ["cash", "Contado"],
    ["purchases", "Compras"],
    ["purchases", "Pagado"],
    ["purchases", "Pendiente"],
    ["by-payment", "Cobros_de_crédito"],
    ["by-payment", "Cobros de crédito"],
  ])("%s/%s es dinero y se formatea como RD$", (report, key) => {
    expect(reportColumnIsMoney(report, key)).toBe(true);
  });
  it.each([
    ["customers", "Compras"],
    ["x", "Cobros"],
    ["x", "Pagados"],
    ["x", "Pendientes"],
  ])("%s/%s sigue siendo un conteo, no dinero", (report, key) => {
    expect(reportColumnIsMoney(report, key)).toBe(false);
  });
});

describe("theme.ts: tema claro u oscuro", () => {
  const storageWith = (value: string | null) => ({ getItem: () => value });
  const media = (dark: boolean) => {
    const handlers: ((e: { matches: boolean }) => void)[] = [];
    vi.stubGlobal("matchMedia", () => ({
      matches: dark,
      addEventListener: (_: string, h: any) => handlers.push(h),
    }));
    return handlers;
  };
  it.each([
    ["light", true, "light"],
    ["dark", false, "dark"],
    [null, true, "dark"],
    [null, false, "light"],
    ["sepia", true, "dark"],
    ["", false, "light"],
    [undefined, false, "light"],
  ])("resolveTheme(%j, prefiereOscuro=%s) es %s", (stored, dark, expected) => {
    expect(resolveTheme(stored as any, dark)).toBe(expected);
  });
  it("initialTheme: la elección guardada gana al sistema", () => {
    vi.stubGlobal("localStorage", storageWith("light"));
    media(true);
    expect(initialTheme()).toBe("light");
  });
  it("initialTheme: sin elección sigue al sistema", () => {
    vi.stubGlobal("localStorage", storageWith(null));
    media(true);
    expect(initialTheme()).toBe("dark");
  });
  it("initialTheme: sin almacenamiento ni matchMedia queda claro y no lanza", () => {
    vi.stubGlobal("localStorage", {
      getItem: () => {
        throw new Error("SecurityError");
      },
    });
    vi.stubGlobal("matchMedia", undefined);
    expect(initialTheme()).toBe("light");
  });
  it("applyTheme pinta data-theme, color-scheme y la barra del navegador", () => {
    const meta = new Map<string, string>();
    const root = { dataset: {} as any, style: {} as any };
    vi.stubGlobal("document", {
      documentElement: root,
      querySelector: (sel: string) =>
        sel === 'meta[name="theme-color"]'
          ? { setAttribute: (k: string, v: string) => meta.set(k, v) }
          : null,
    });
    applyTheme("dark");
    expect(root.dataset.theme).toBe("dark");
    expect(root.style.colorScheme).toBe("dark");
    expect(meta.get("content")).toBe(THEME_COLOR.dark);
  });
  it("applyTheme sin etiqueta meta theme-color no lanza", () => {
    vi.stubGlobal("document", {
      documentElement: { dataset: {}, style: {} },
      querySelector: () => null,
    });
    expect(() => applyTheme("light")).not.toThrow();
  });
  it("followSystemTheme sigue el cambio del sistema si no hay elección guardada", () => {
    vi.stubGlobal("localStorage", storageWith(null));
    const handlers = media(false);
    const seen: string[] = [];
    followSystemTheme((t) => seen.push(t));
    handlers[0]({ matches: true });
    handlers[0]({ matches: false });
    expect(seen).toEqual(["dark", "light"]);
  });
  it("followSystemTheme ignora el sistema cuando la persona eligió un tema", () => {
    vi.stubGlobal("localStorage", storageWith("dark"));
    const handlers = media(false);
    const seen: string[] = [];
    followSystemTheme((t) => seen.push(t));
    handlers[0]({ matches: false });
    expect(seen).toEqual([]);
  });
  it("followSystemTheme sin matchMedia no lanza", () => {
    vi.stubGlobal("matchMedia", undefined);
    expect(() => followSystemTheme(() => {})).not.toThrow();
  });
  it("la clave y los colores son los que lee index.html antes de React", () => {
    expect(THEME_KEY).toBe("fitstore-theme");
    expect(THEME_COLOR).toEqual({ light: "#7C3AED", dark: "#0b0f19" });
  });
});

describe("Módulos pequeños sin pruebas propias", () => {
  it("catalogImage: cambia a la imagen genérica una sola vez", () => {
    const attrs = new Map([["src", "/x.jpg"]]);
    const img = {
      getAttribute: (k: string) => attrs.get(k) ?? null,
      setAttribute: vi.fn((k: string, v: string) => void attrs.set(k, v)),
    };
    handleCatalogImageError(img);
    expect(attrs.get("src")).toBe("/products/accessories.svg");
    handleCatalogImageError(img);
    expect(img.setAttribute).toHaveBeenCalledTimes(1);
  });
  it("cashCloseFlow: con cuadre cargado devuelve «ready»", async () => {
    const result = await completeCashClose(
      async () => {},
      async () => ({ total: 1 }),
    );
    expect(result).toEqual({ status: "ready", cuadre: { total: 1 } });
  });
  it("cashCloseFlow: si el cuadre no carga, la caja queda cerrada y no se reintenta el cierre", async () => {
    const close = vi.fn(async () => {});
    const result = await completeCashClose(close, async () => {
      throw new Error("timeout");
    });
    expect(result.status).toBe("closed_without_cuadre");
    expect(close).toHaveBeenCalledTimes(1);
  });
  it("cashCloseFlow: si el cierre falla, el error sube y el cuadre no se pide", async () => {
    const load = vi.fn(async () => 1);
    await expect(
      completeCashClose(async () => {
        throw new Error("409");
      }, load),
    ).rejects.toThrow("409");
    expect(load).not.toHaveBeenCalled();
  });
  it("codPendingSummary: suma lo visible e ignora valores ilegibles", () => {
    expect(
      creditPendingSummary([
        { pending: "100.50" },
        { pending: 49.5 },
        { pending: "n/d" },
        { hiddenUntilClose: true },
        { hiddenUntilClose: true, pending: null },
      ]),
    ).toEqual({ visibleTotal: 150, hiddenCount: 2 });
  });
  it("codPendingSummary: lista vacía da cero", () => {
    expect(creditPendingSummary([])).toEqual({
      visibleTotal: 0,
      hiddenCount: 0,
    });
  });
  it.each([
    [0, true, false, true],
    [3, false, false, true],
    [3, true, true, true],
    [3, true, false, false],
  ])(
    "posChargeDisabled(%i artículos, caja=%s, en otro equipo=%s) es %s",
    (n, has, elsewhere, expected) => {
      expect(posChargeDisabled(n, has, elsewhere)).toBe(expected);
    },
  );
  it.each(MODAL_BLOCKED_POS_KEYS)(
    "posKeyboard: %s queda bloqueada con un modal abierto",
    (key) => {
      const preventDefault = vi.fn();
      const blocked = blockPosShortcutWithModal(
        { key, preventDefault },
        { querySelector: () => ({}) as any },
      );
      expect(blocked).toBe(true);
      expect(preventDefault).toHaveBeenCalled();
    },
  );
  it("posKeyboard: sin modal abierto o con otra tecla no bloquea", () => {
    const preventDefault = vi.fn();
    expect(
      blockPosShortcutWithModal(
        { key: "F4", preventDefault },
        { querySelector: () => null },
      ),
    ).toBe(false);
    expect(
      blockPosShortcutWithModal(
        { key: "Enter", preventDefault },
        { querySelector: () => ({}) as any },
      ),
    ).toBe(false);
    expect(preventDefault).not.toHaveBeenCalled();
  });
  it("posStockLabel: servicio y existencias en ambos idiomas", () => {
    expect(posStockLabel(5, true, "es")).toBe("Servicio");
    expect(posStockLabel(5, true, "en")).toBe("Service");
    expect(posStockLabel(0, false, "es")).toBe("0 en stock");
    expect(posStockLabel(-2, false, "en")).toBe("-2 in stock");
  });
  it.each([
    ["809-555-1234", "18095551234"],
    ["(829) 610 1655", "18296101655"],
    ["+1 809 555 1234", "18095551234"],
    ["+34 600 123 456", "34600123456"],
    ["", ""],
  ])("whatsAppRecipient(%j) es %j", (input, out) => {
    expect(whatsAppRecipient(input)).toBe(out);
  });
  it("reportDateRange: sin fechas usa los últimos 30 días hasta hoy", () => {
    expect(reportAppliedRange("", "", "2026-03-01")).toEqual({
      from: "2026-01-30",
      to: "2026-03-01",
      usedDefaultFrom: true,
    });
  });
  it("reportDateRange: respeta las fechas elegidas", () => {
    expect(
      reportAppliedRange("2026-12-01", "2026-12-10", "2026-12-18"),
    ).toEqual({
      from: "2026-12-01",
      to: "2026-12-10",
      usedDefaultFrom: false,
    });
  });
  it("reportDateRange: cruza el año al restar 30 días", () => {
    expect(reportAppliedRange("", "2026-01-15", "2026-01-15").from).toBe(
      "2025-12-16",
    );
  });
  it.each([
    [{ status: 409, message: "Revisa el monto en dólares: US$ 900" }, true],
    [{ status: 409, message: "Otra cosa" }, false],
    [{ status: 400, message: "Revisa el monto en dólares: US$ 900" }, false],
    [{ status: "409", message: "Revisa el monto en dólares:" }, false],
    [null, false],
    ["Revisa el monto en dólares:", false],
  ])("isLargeForeignConfirmationError(%j) es %s", (error, expected) => {
    expect(isLargeForeignConfirmationError(error)).toBe(expected);
  });
  it("largeForeignRetryInput agrega la confirmación y el PIN solo si existe", () => {
    expect(largeForeignRetryInput({ a: 1 }, "")).toEqual({
      a: 1,
      confirmLargeForeign: true,
    });
    expect(largeForeignRetryInput({ a: 1 }, "123456")).toEqual({
      a: 1,
      confirmLargeForeign: true,
      managerPin: "123456",
    });
  });
  it("warehouseInventory: la Tienda o ningún almacén incluye todo", () => {
    expect(warehouseIncludesVariant({})).toBe(true);
    expect(warehouseIncludesVariant({}, { id: "t", kind: "store" })).toBe(true);
  });
  it("warehouseInventory: otro almacén incluye la variante con registro aunque su saldo sea 0", () => {
    const casa = { id: "casa", kind: "warehouse" };
    expect(
      warehouseIncludesVariant(
        { warehouseStocks: [{ warehouseId: "casa", qty: "0" }] },
        casa,
      ),
    ).toBe(true);
    expect(
      warehouseIncludesVariant(
        { warehouseStocks: [{ warehouseId: "otro", qty: 9 }] },
        casa,
      ),
    ).toBe(false);
    expect(warehouseIncludesVariant({ warehouseStocks: null }, casa)).toBe(
      false,
    );
  });
  it.each([
    ["2026-12-18", "2026-12-12"],
    ["2026-03-03", "2026-02-25"],
    ["2024-03-01", "2024-02-24"],
    ["2026-02-30", "2026-02-30"],
    ["18/12/2026", "18/12/2026"],
  ])("dashboardSevenDayStart(%s) es %s", (to, from) => {
    expect(dashboardSevenDayStart(to)).toBe(from);
  });
});

// ═══════════════════ 2. Revisión del código fuente (.tsx) ══════════════════

describe("Imágenes: carga diferida debajo del pliegue", () => {
  const lazy = /loading=(?:"lazy"|\{"lazy"\})/;
  // CORREGIDO (antes HALLAZGO): imágenes de listas y paneles que no se ven al
  // abrir la pantalla ya cargan diferidas, con loading="lazy" y
  // decoding="async", como InventoryProduct.tsx:21.
  it.each([
    ["apps/web/src/POS.tsx", 1166, "miniatura de cada línea del carrito"],
    [
      "apps/web/src/POS.tsx",
      1660,
      "foto de cada producto de la cuadrícula del POS",
    ],
    [
      "apps/web/src/Management.tsx",
      452,
      "foto en cada fila de la tabla de productos",
    ],
    ["apps/web/src/Management.tsx", 615, "foto del detalle del producto"],
    ["apps/web/src/Management.tsx", 2607, "foto de cada tarjeta del catálogo"],
    [
      "apps/web/src/CatalogPresentation.tsx",
      95,
      "foto grande de la presentación del catálogo",
    ],
    [
      "apps/web/src/Tienda.tsx",
      918,
      "evidencia de pago en la lista de transferencias",
    ],
    ["apps/web/src/Tienda.tsx", 989, "vista previa de la evidencia subida"],
    ["apps/web/src/Tienda.tsx", 1363, "logo en la configuración del negocio"],
  ])('%s:%i (%s) tiene loading="lazy" y decoding="async"', (file, line) => {
    const tag = imgTagNear(file, line);
    expect(tag).toMatch(lazy);
    expect(tag).toContain('decoding="async"');
  });
  it("el logo del recibo impreso (Prints.tsx:83) se carga enseguida: imprimir no espera a que se vea", () => {
    const tag = imgTagNear("apps/web/src/Prints.tsx", 83);
    expect(tag).toContain('className="tp-logo"');
    expect(tag).not.toMatch(lazy);
  });
  it("la miniatura del inventario (InventoryProduct.tsx) ya carga diferida y con tamaño fijo", () => {
    const tag = imgTagNear("apps/web/src/InventoryProduct.tsx", 18);
    expect(tag).toMatch(lazy);
    expect(tag).toContain('decoding="async"');
    expect(tag).toContain("width={52}");
  });
});

describe("App.tsx: carga y accesibilidad del armazón", () => {
  const app = read("apps/web/src/App.tsx");
  // CORREGIDO (antes HALLAZGO): las pantallas de oficina (Gestión, Mercancía,
  // GV, reportes del mes, anulaciones, transferencias, mensajeros, demo) se
  // cargan con React.lazy dentro de un Suspense.
  it("hay división de código (React.lazy) para pantallas pesadas", () => {
    expect(app).toMatch(/\blazy\(\s*\(\)\s*=>\s*import\(/);
    for (const screen of [
      "Merchandise",
      "Gv",
      "MonthReport",
      "VoidRequests",
      "CourierPayouts",
      "Demo",
    ])
      expect(app).toMatch(
        new RegExp(
          `const ${screen} = lazy\\(\\(\\) => import\\("\\./${screen}"\\)`,
        ),
      );
    for (const screen of [
      "Catalog",
      "Inventory",
      "Cash",
      "Reports",
      "Alerts",
      "Configuration",
      "SalesHistory",
    ])
      expect(app).toContain(
        `const ${screen} = lazy(() => import("./Management").then((m) => ({ default: m.${screen} })));`,
      );
    expect(app).not.toMatch(/^import [^;]*from "\.\/Management";/m);
    expect(app).toMatch(
      /<Suspense fallback=\{<Loading \/>\}>\s*\{pages\[page\.split\("\?"\)\[0\]\] \|\| <Dashboard go=\{go\} \/>\}\s*<\/Suspense>/,
    );
  });
  it("la Caja (POS) y el Inicio siguen en el paquete principal: abren sin espera y sin conexión", () => {
    for (const screen of ["Dashboard", "POS"])
      expect(app).toContain(`import { ${screen} } from "./${screen}"`);
    // Workbox precachea todos los .js, también los de pantallas diferidas.
    expect(read("apps/web/vite.config.ts")).toContain(
      'globPatterns: ["**/*.{js,css,html,svg,woff2}"]',
    );
  });
  // CORREGIDO (antes HALLAZGO): el ícono decorativo «n•» del logo del menú
  // lleva aria-hidden, así que el lector de pantalla dice solo «Norexos».
  it("el «n•» decorativo del logo del menú está oculto al lector", () => {
    const link = app.slice(
      app.indexOf('<a className="brand" href="#dashboard">'),
    );
    const icon = link.slice(0, link.indexOf("</a>"));
    expect(icon).toMatch(/className="brand-icon"[^>]*aria-hidden="true"/);
  });
  it("la barra de idioma sigue en Inicio con nombre accesible (no contradice inicio-integrado)", () => {
    expect(app).toContain(
      '{page === "dashboard" && <div className="fusion-preferences"',
    );
    expect(app).toContain(
      'aria-label={language === "en" ? "Interface language" : "Idioma de la interfaz"}',
    );
    expect(app).toContain(
      '<option value="es">Español</option><option value="en">English</option>',
    );
  });
  // CORREGIDO (antes HALLAZGO): «Cerrar sesión» envuelve await endSession()
  // en try/catch/finally; si IndexedDB falla al borrar la caché, igual se
  // cierra la sesión local, se avisa y se cierra el menú.
  it("el botón de cerrar sesión maneja el rechazo de endSession()", () => {
    const end = app.indexOf('{t("Cerrar sesión")}');
    const block = app.slice(app.lastIndexOf("<button", end), end);
    expect(block).toContain("await endSession();");
    expect(block).toMatch(
      /try\s*\{\s*await endSession\(\);\s*\}\s*catch\s*\{[\s\S]*useStore\.getState\(\)\.clearSession\(\);[\s\S]*toast\([\s\S]*\}\s*finally\s*\{\s*client\.clear\(\);\s*setAccount\(false\);/,
    );
  });
});

describe("Dashboard.tsx: decoración y anulaciones", () => {
  const dash = read("apps/web/src/Dashboard.tsx");
  it("los glifos «n•», ✦ y ✧ de «Tu siguiente meta» están dentro de un bloque aria-hidden", () => {
    const start = dash.indexOf(
      '<div className="banner-illustration" aria-hidden="true">',
    );
    expect(start).toBeGreaterThan(-1);
    const block = dash.slice(
      start,
      dash.indexOf('<div className="floating-ticket">', start),
    );
    expect(block).toContain("Tu siguiente meta");
    expect(block).toContain("n<span>•</span>");
    expect(block).toContain("✦");
    expect(block).toContain("✧");
  });
  it("«Anular venta» en la tarjeta de solicitudes abre una confirmación antes de anular", () => {
    const card = dash.slice(
      dash.indexOf('className="void-request-dashboard-row"'),
    );
    const button = card.slice(0, card.indexOf('{t("Anular venta")}'));
    expect(button).toContain("setVoidToApprove(row)");
    expect(button).not.toContain("/approve");
    const modal = dash.slice(dash.indexOf("{voidToApprove && ("));
    expect(modal).toContain("Confirma la anulación.");
    expect(modal).toContain('{t("Confirmar anulación")}');
    expect(
      modal.indexOf('"/void-requests/" + voidToApprove.id + "/approve"'),
    ).toBeGreaterThan(-1);
  });
  it("la confirmación de anular muestra el error en vez de cerrarse en silencio", () => {
    const modal = dash.slice(dash.indexOf("{voidToApprove && ("));
    expect(modal).toMatch(
      /catch \(error: any\) \{\s*setVoidError\(error\.message\)/,
    );
    expect(modal).toContain('role="alert"');
  });
});

describe("realtime.tsx: qué consultas refresca un aviso en vivo", () => {
  const rt = read("apps/web/src/realtime.tsx");
  const seed = () => {
    const client = new QueryClient();
    for (const key of [
      ["dashboard", "2026-12-01", "2026-12-18"],
      ["dashboard-day", "2026-12-18"],
      ["dashboard-year", 2026],
      ["dashboard-breakdown", "2026-12-01", "2026-12-31"],
    ])
      client.setQueryData(key, { ok: true });
    return client;
  };
  const invalidated = (client: QueryClient, key: unknown[]) =>
    client.getQueryState(key)?.isInvalidated;

  it("el código refresca todas las claves del Inicio ante stock.changed y alert.created", () => {
    expect(rt).toMatch(
      /type === "stock\.changed"[\s\S]*?live\.invalidate\(\[\s*"stock",\s*\.\.\.DASHBOARD_QUERY_KEYS,/,
    );
    expect(rt).toMatch(
      /type === "alert\.created"[\s\S]*?live\.invalidate\(\[\s*"alerts",\s*"alert-bell",\s*\.\.\.DASHBOARD_QUERY_KEYS,/,
    );
    expect(rt).toContain("const live = coalescedInvalidator(client);");
    expect(rt).toContain("live.cancel();");
    expect([...DASHBOARD_QUERY_KEYS]).toEqual([
      "dashboard",
      "dashboard-day",
      "dashboard-year",
      "dashboard-breakdown",
    ]);
  });
  it('["dashboard"] sí refresca el resumen por período ["dashboard", desde, hasta]', async () => {
    const client = seed();
    await client.invalidateQueries({ queryKey: ["dashboard"] });
    expect(invalidated(client, ["dashboard", "2026-12-01", "2026-12-18"])).toBe(
      true,
    );
  });
  // CORREGIDO (antes HALLAZGO): la clave es por prefijo de arreglo, no de
  // texto: ["dashboard"] no toca ["dashboard-day", fecha] (Dashboard.tsx:64,
  // KpiStrip.tsx:25), ["dashboard-year", año] (YearPie.tsx:42) ni
  // ["dashboard-breakdown", …] (MonthReport.tsx:50). Ahora realtime.tsx
  // invalida DASHBOARD_QUERY_KEYS (liveInvalidation.ts), y una ráfaga de
  // avisos se junta en una sola invalidación por clave.
  it('react-query: ["dashboard"] solo no alcanza a ["dashboard-day", …] (base del hallazgo)', async () => {
    const client = seed();
    await client.invalidateQueries({ queryKey: ["dashboard"] });
    expect(invalidated(client, ["dashboard-day", "2026-12-18"])).toBe(false);
  });
  it.each([
    [["dashboard", "2026-12-01", "2026-12-18"]],
    [["dashboard-day", "2026-12-18"]],
    [["dashboard-year", 2026]],
    [["dashboard-breakdown", "2026-12-01", "2026-12-31"]],
  ])("un aviso en vivo refresca %j", async (key) => {
    vi.useFakeTimers();
    try {
      const client = seed();
      const live = coalescedInvalidator(client);
      live.invalidate(["stock", ...DASHBOARD_QUERY_KEYS]);
      expect(invalidated(client, key)).toBe(false);
      await vi.advanceTimersByTimeAsync(400);
      expect(invalidated(client, key)).toBe(true);
    } finally {
      vi.useRealTimers();
    }
  });
  it("una ráfaga de avisos invalida cada clave una sola vez, y cancel() no deja nada pendiente", async () => {
    vi.useFakeTimers();
    try {
      const calls: unknown[] = [];
      const client = {
        invalidateQueries: async (filters: any) =>
          void calls.push(filters.queryKey),
      };
      const live = coalescedInvalidator(client as any, 400);
      for (let i = 0; i < 20; i++)
        live.invalidate(["stock", ...DASHBOARD_QUERY_KEYS]);
      live.invalidate(["alerts"]);
      await vi.advanceTimersByTimeAsync(399);
      expect(calls).toEqual([]);
      await vi.advanceTimersByTimeAsync(1);
      expect(calls).toEqual([
        ["stock"],
        ...DASHBOARD_QUERY_KEYS.map((k) => [k]),
        ["alerts"],
      ]);
      live.invalidate(["stock"]);
      live.cancel();
      await vi.advanceTimersByTimeAsync(1000);
      expect(calls).toHaveLength(6);
    } finally {
      vi.useRealTimers();
    }
  });
  it("el evento «ready» invalida todo, incluido dashboard-day", async () => {
    expect(rt).toMatch(
      /type === "ready"[\s\S]*?void client\.invalidateQueries\(\);/,
    );
    const client = seed();
    await client.invalidateQueries();
    expect(invalidated(client, ["dashboard-day", "2026-12-18"])).toBe(true);
  });
});

describe("Promesas sin catch en botones", () => {
  // CORREGIDO (antes HALLAZGO): los onClick que hacen await de una petición
  // ahora la envuelven en try/catch y muestran el error con toast.
  it.each([
    [
      "apps/web/src/Management.tsx",
      3239,
      "await mutate(",
      "Marcar vista y Resolver (alertas)",
    ],
    [
      "apps/web/src/Merchandise.tsx",
      1378,
      "await localDB.merchandise.update(",
      "Reintentar mercancía en conflicto",
    ],
  ])("%s:%i (%s → %s) maneja el error", (file, line, call) => {
    const block = slice(file, line, line + 16);
    expect(block).toContain(call);
    expect(block).toMatch(/try\s*\{/);
    expect(block).toMatch(/catch \((?:e|error): any\) \{[\s\S]*toast\(/);
  });
  it("las alertas cambian al instante (optimista) y vuelven como estaban si el servidor falla", () => {
    const mgmt = read("apps/web/src/Management.tsx");
    const helper = mgmt.slice(
      mgmt.indexOf("const setAlertStatus = async"),
      mgmt.indexOf("return (", mgmt.indexOf("const setAlertStatus = async")),
    );
    expect(helper).toContain("const previous = client.getQueryData(key);");
    expect(helper.indexOf("client.setQueryData(key, (old: any)")).toBeLessThan(
      helper.indexOf("await mutate("),
    );
    expect(helper).toMatch(
      /catch \(error: any\) \{\s*client\.setQueryData\(key, previous\);/,
    );
    expect(mgmt).toContain('onClick={() => void setAlertStatus(a.id, "seen")}');
    expect(mgmt).toContain(
      'onClick={() => void setAlertStatus(a.id, "resolved")}',
    );
    expect(mgmt).not.toMatch(
      /onClick=\{async \(\) => \{\s*await mutate\(\s*"\/alerts\/"/,
    );
  });
  it("como contraste, Exportar del tablero sí captura el error y lo muestra", () => {
    const dash = read("apps/web/src/Dashboard.tsx");
    expect(dash).toMatch(
      /"ventas\.xlsx",\s*\)\.catch\(\(e\) => toast\(e\.message, true\)\)/,
    );
  });
});

describe("GvCaja.tsx: montos escritos a mano", () => {
  const gv = read("apps/web/src/GvCaja.tsx");
  it('Number("") es 0 y Number("1,500") es NaN (base del hallazgo)', () => {
    expect(Number("")).toBe(0);
    expect(Number("   ")).toBe(0);
    expect(Number("1,500")).toBeNaN();
  });
  it.each([
    ["0", 0],
    ["1500", 1500],
    ["1500.5", 1500.5],
    ["1,500", 1500],
    [" 1,500.50 ", 1500.5],
    ["12,345,678.90", 12345678.9],
    ["RD$ 2,000", 2000],
  ])("parseCashAmount(%j) es %s", (text, value) => {
    expect(parseCashAmount(text)).toBe(value);
  });
  it.each([
    "",
    "   ",
    "abc",
    "1.500,50",
    "1,50",
    "15,00",
    "-5",
    "1e3",
    "1500.555",
    "NaN",
    "Infinity",
    "1,5000",
  ])("parseCashAmount(%j) se rechaza (null): ni 0 ni NaN", (text) => {
    expect(parseCashAmount(text)).toBeNull();
  });
  // CORREGIDO (antes HALLAZGO): con el fondo inicial vacío o mal escrito,
  // «Abrir caja GV» se desactiva y se muestra cómo escribirlo; nunca manda 0.
  it("abrir la caja GV con el fondo vacío no envía 0: el botón espera un número", () => {
    expect(gv).toContain("const openingAmount = parseCashAmount(opening);");
    expect(gv).not.toContain("Number(opening)");
    const open = gv.slice(
      gv.indexOf("{openingAmount === null && <p"),
      gv.indexOf("Abrir caja GV"),
    );
    expect(open).toContain("{CASH_AMOUNT_HINT}");
    expect(open).toMatch(/disabled=\{openingAmount === null\}/);
    expect(open).toContain('await post("/gv/cash/open", { openingAmount });');
  });
  // CORREGIDO (antes HALLAZGO): «   » (solo espacios) ya no cuenta como 0 y
  // «1,500» se lee como 1500; lo que no se entiende desactiva el cierre.
  it("un conteo de cierre con solo espacios no pasa y «1,500» se entiende", () => {
    expect(gv).not.toMatch(/Number\(counted\./);
    expect(gv).toMatch(
      /cash: parseCashAmount\(counted\.cash\),\s*card: parseCashAmount\(counted\.card\),\s*transfer: parseCashAmount\(counted\.transfer\),/,
    );
    const close = gv.slice(
      gv.indexOf("disabled={\n                !countsReady"),
      gv.indexOf("Cerrar caja GV"),
    );
    expect(close).toContain("!countsReady ||");
    expect(close).toContain(
      "if (cash === null || card === null || transfer === null)",
    );
    expect(close).toMatch(
      /countedCash: cash,\s*countedCard: card,\s*countedTransfer: transfer,/,
    );
    expect(CASH_AMOUNT_HINT).toMatch(/1,500/);
  });
  it("el cierre no permite enviar conteos vacíos (esto sí se cumple)", () => {
    expect(gv).toMatch(
      /const countsReady =\s*countedAmounts\.cash !== null &&\s*countedAmounts\.card !== null &&\s*countedAmounts\.transfer !== null;/,
    );
    expect(parseCashAmount("")).toBeNull();
  });
});
