import { ACCOUNTS_API_URL } from "./config";

/** Cliente de las cuentas de la tienda (API pública /api/public/accounts). La sesión es un token Bearer propio. */
export interface Loyalty {
  counted: number;
  required: number;
  remaining: number;
  eligible: boolean;
  percent: number;
}
export interface Me {
  name: string;
  email: string | null;
  emailVerified: boolean;
  loyalty: Loyalty | null;
  privacy?: { consentAt: string | null; consentVersion: string | null };
}

export interface SavedQuoteLine {
  productId: string | null;
  variantId: string;
  name: string;
  variantLabel: string | null;
  quantity: number;
  unitPrice: number;
}
export interface SavedQuote {
  id: string;
  number: string;
  area: "maquillaje" | "suplementos" | "fajas-tenis";
  total: number;
  createdAt: string;
  lines: SavedQuoteLine[];
}
export interface RepeatPreview {
  needsConfirmation: true;
  confirmation: string;
  total: number;
  lines: SavedQuoteLine[];
  omitted: { variantId: string; name: string; reason: string }[];
  changes: { variantId: string; name: string; before: number; after: number }[];
}
export interface QuoteInput {
  area: SavedQuote["area"];
  total: number;
  lines: Array<{
    productId?: string;
    variantId: string;
    name: string;
    variantLabel?: string;
    quantity: number;
    unitPrice: number;
  }>;
}

export class AccountError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

type Fetcher = (url: string, init?: RequestInit) => Promise<Response>;
export interface AccountsClientOptions {
  base?: string;
  fetcher?: Fetcher;
}

const STORAGE_KEY = "macgen-cuenta-sesion";
/** localStorage puede faltar o fallar (modo privado, datos bloqueados): la cuenta sigue funcionando sin guardar la sesión. */
export const sessionStore = {
  get(): string | null {
    try {
      return window.localStorage.getItem(STORAGE_KEY);
    } catch {
      return null;
    }
  },
  set(token: string) {
    try {
      window.localStorage.setItem(STORAGE_KEY, token);
    } catch {
      /* sin almacenamiento */
    }
  },
  clear() {
    try {
      window.localStorage.removeItem(STORAGE_KEY);
    } catch {
      /* sin almacenamiento */
    }
  },
};

export function accountsClient({
  base = ACCOUNTS_API_URL,
  fetcher,
}: AccountsClientOptions = {}) {
  const call = async <T>(
    path: string,
    method: string,
    body?: unknown,
    token?: string | null,
    signal?: AbortSignal,
  ): Promise<T> => {
    if (!base)
      throw new AccountError("Las cuentas no están disponibles por ahora.", 0);
    const f: Fetcher = fetcher ?? ((url, init) => fetch(url, init));
    let res: Response;
    try {
      res = await f(base + path, {
        ...(signal ? { signal } : {}),
        method,
        cache: "no-store",
        headers: {
          ...(body === undefined ? {} : { "Content-Type": "application/json" }),
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
    } catch {
      throw new AccountError(
        "No pudimos conectar. Revisa tu internet e inténtalo de nuevo.",
        0,
      );
    }
    const data = (await res.json().catch(() => ({}))) as { message?: unknown };
    if (!res.ok) {
      const message =
        typeof data.message === "string"
          ? data.message
          : "No se pudo completar. Inténtalo de nuevo.";
      throw new AccountError(message, res.status);
    }
    return data as T;
  };
  return {
    register: (b: {
      name: string;
      email?: string;
      password: string;
      phone?: string;
      consent?: boolean;
    }) => call<{ message: string }>("/register", "POST", b),
    verify: (token: string) => call<{ ok: true }>("/verify", "POST", { token }),
    /** `byPhone`: modo teléfono (VITE_ACCOUNTS_LOGIN_MODE=phone); `id` es el teléfono. */
    login: (id: string, password: string, byPhone = false) =>
      call<{ token: string; expiresAt: string }>("/login", "POST", {
        ...(byPhone ? { phone: id } : { email: id }),
        password,
      }),
    me: (token: string, signal?: AbortSignal) =>
      call<Me>("/me", "GET", undefined, token, signal),
    logout: (token: string) => call<{ ok: true }>("/logout", "POST", {}, token),
    forgot: (email: string) =>
      call<{ message: string }>("/forgot", "POST", { email }),
    reset: (token: string, password: string) =>
      call<{ ok: true }>("/reset", "POST", { token, password }),
    remove: (token: string, password: string) =>
      call<{ ok: true }>("/me", "DELETE", { password }, token),
    consent: async (token: string) => {
      const result = await call<{
        ok: true;
        consentAt: string;
        consentText: string;
        consentVersion: string;
      }>("/consent", "POST", { accepted: true }, token);
      if (
        result?.ok !== true ||
        typeof result.consentAt !== "string" ||
        !Number.isFinite(Date.parse(result.consentAt)) ||
        typeof result.consentVersion !== "string" ||
        !result.consentVersion.trim() ||
        typeof result.consentText !== "string" ||
        !result.consentText.trim()
      )
        throw new AccountError(
          "No pudimos confirmar el consentimiento. Inténtalo de nuevo.",
          0,
        );
      return result;
    },
    saveQuote: (token: string, quote: QuoteInput, signal?: AbortSignal) =>
      call<SavedQuote>("/quotes", "POST", quote, token, signal),
    quotes: (token: string) =>
      call<{ quotes: SavedQuote[] }>("/quotes", "GET", undefined, token),
    quote: (token: string, id: string) =>
      call<SavedQuote>(
        `/quotes/${encodeURIComponent(id)}`,
        "GET",
        undefined,
        token,
      ),
    repeatQuote: (token: string, id: string, confirmation?: string) =>
      call<SavedQuote | RepeatPreview>(
        `/quotes/${encodeURIComponent(id)}/repeat`,
        "POST",
        confirmation ? { confirmation } : {},
        token,
      ),
    data: (token: string) =>
      call<Record<string, unknown>>("/data", "GET", undefined, token),
  };
}
export type AccountsClient = ReturnType<typeof accountsClient>;

/** Lee `#verificar=<token>` o `#recuperar=<token>` del ancla (el token viaja en el fragmento, no llega a ningún servidor). */
export function tokenFromHash(
  hash: string,
): { kind: "verificar" | "recuperar"; token: string } | null {
  const m = /^#(verificar|recuperar)=([A-Za-z0-9_-]{20,200})$/.exec(hash);
  return m ? { kind: m[1] as "verificar" | "recuperar", token: m[2]! } : null;
}

/** Texto de avance: «3 de 5 compras» o, con el beneficio, «Tienes 10 % en tus compras». */
export function loyaltyHeadline(l: Loyalty): string {
  return l.eligible
    ? `Tienes ${l.percent} % en tus compras`
    : `${Math.min(l.counted, l.required)} de ${l.required} compras`;
}
export const LOYALTY_EXCEPTIONS_NOTE =
  "El descuento no aplica a las proteínas de 5 libras.";
export const LOYALTY_HOW_NOTE =
  "Cuentan las compras de más de RD$ 5,000 pagadas completas en efectivo o por transferencia, hechas en la tienda después de crear tu cuenta. Las compras se hacen en la caja: aquí solo ves tu avance.";
