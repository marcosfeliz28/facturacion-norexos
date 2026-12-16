import { renderToString as render } from "react-dom/server";
import { describe, expect, it } from "vitest";
import {
  AccountError,
  LOYALTY_EXCEPTIONS_NOTE,
  accountsClient,
  loyaltyHeadline,
  tokenFromHash,
  type Me,
} from "./accounts";
import { AccountPanel } from "./cuenta";
import { accountsApiUrl, FEATURES } from "./config";
import { emptyCarts } from "./cart";
import { MySpaceView } from "./mi-espacio";

const html = (node: Parameters<typeof render>[0]) =>
  render(node).replaceAll("<!-- -->", "");
const me = (counted: number, eligible = false): Me & { loyalty: NonNullable<Me["loyalty"]> } => ({
  name: "Ana",
  email: "ana@example.test",
  emailVerified: true,
  loyalty: {
    counted,
    required: 5,
    remaining: Math.max(0, 5 - counted),
    eligible,
    percent: 10,
  },
});

describe("interruptor de cuentas", () => {
  it("apagado por defecto: Mi espacio sigue con los botones «Próximamente»", () => {
    expect(FEATURES.accounts).toBe(false);
    const out = html(<MySpaceView carts={emptyCarts()} />);
    for (const label of [
      "Crear mi cuenta · Próximamente",
      "Entrar con correo · Próximamente",
      "Mis puntos · Próximamente",
    ])
      expect(out).toMatch(
        new RegExp(`<button[^>]*disabled[^>]*>${label}</button>`),
      );
    expect(out).not.toContain("account-panel");
  });
  it("encendido: ofrece entrar y crear cuenta en lugar de «Próximamente»", () => {
    const out = html(<MySpaceView carts={emptyCarts()} accounts />);
    expect(out).toContain("account-panel");
    expect(out).toContain("Crear mi cuenta");
    expect(out).toContain("Entrar");
    expect(out).not.toContain("Próximamente");
    // Se puede comprar sin cuenta.
    expect(out).toContain("sin cuenta");
  });
  it("la API de cuentas sale de VITE_ACCOUNTS_API_URL o de la del catálogo", () => {
    expect(
      accountsApiUrl(undefined, "https://api.example.test/api/public/catalog"),
    ).toBe("https://api.example.test/api/public/accounts");
    expect(
      accountsApiUrl(
        "https://otra.example.test/x/",
        "https://api.example.test/api/public/catalog",
      ),
    ).toBe("https://otra.example.test/x");
    expect(accountsApiUrl(undefined, "")).toBe("");
    expect(
      accountsApiUrl(undefined, "https://api.example.test/otra-cosa"),
    ).toBe("");
  });
});

describe("avance de compras", () => {
  it("permite usar la cuenta sin anunciar descuentos", () => {
    const out = html(<AccountPanel initial={{ me: { ...me(0), loyalty:null } }} />);
    expect(out).toContain("Mi cuenta");
    expect(out).toContain("Salir");
    expect(out).not.toMatch(/10 %|de 5 compras|RD\$ 5,000/);
  });
  it("muestra «3 de 5 compras» con la nota de excepciones", () => {
    expect(loyaltyHeadline(me(3).loyalty)).toBe("3 de 5 compras");
    const out = html(<AccountPanel initial={{ me: me(3) }} />);
    expect(out).toContain("3 de 5 compras");
    expect(out).toContain(LOYALTY_EXCEPTIONS_NOTE);
    expect(out).toContain("proteínas de 5 libras");
    expect(out).toContain("más de RD$ 5,000");
    expect(out).not.toContain("Tienes 10 %");
  });
  it("al lograrlo dice «Tienes 10 % en tus compras» con la nota de excepciones", () => {
    const out = html(<AccountPanel initial={{ me: me(5, true) }} />);
    expect(out).toContain("Tienes 10 % en tus compras");
    expect(out).toContain("proteínas de 5 libras");
    expect(loyaltyHeadline({ ...me(7, true).loyalty })).toBe(
      "Tienes 10 % en tus compras",
    );
  });
  it("nunca muestra más de 5 de 5 sin beneficio ni habla de comprar en línea", () => {
    expect(
      loyaltyHeadline({
        counted: 9,
        required: 5,
        remaining: 0,
        eligible: false,
        percent: 10,
      }),
    ).toBe("5 de 5 compras");
    const out = html(<AccountPanel initial={{ me: me(2) }} />);
    expect(out).toContain("Las compras se hacen en la caja");
  });
});

describe("cliente de la API", () => {
  const reply = (status: number, body: unknown) => async () =>
    new Response(JSON.stringify(body), { status });
  it("envía JSON y el token Bearer solo donde corresponde", async () => {
    const seen: { url: string; init?: RequestInit }[] = [];
    const client = accountsClient({
      base: "https://api.example.test/api/public/accounts",
      fetcher: async (url, init) => {
        seen.push({ url, init });
        return new Response(
          JSON.stringify({ token: "t".repeat(30), expiresAt: "x" }),
          { status: 200 },
        );
      },
    });
    await client.login("a@example.test", "clave-larga-123");
    await client.me("t".repeat(30));
    expect(seen[0]!.url).toBe(
      "https://api.example.test/api/public/accounts/login",
    );
    expect(
      (seen[0]!.init!.headers as Record<string, string>).Authorization,
    ).toBeUndefined();
    expect(JSON.parse(String(seen[0]!.init!.body))).toEqual({
      email: "a@example.test",
      password: "clave-larga-123",
    });
    expect(
      (seen[1]!.init!.headers as Record<string, string>).Authorization,
    ).toBe(`Bearer ${"t".repeat(30)}`);
    expect(seen[1]!.init!.method).toBe("GET");
  });
  it("traduce los errores del servidor sin inventar detalle", async () => {
    const client = accountsClient({
      base: "https://x.test/a",
      fetcher: reply(401, { message: "Correo o contraseña incorrectos." }),
    });
    await expect(client.login("a@example.test", "x")).rejects.toMatchObject({
      message: "Correo o contraseña incorrectos.",
      status: 401,
    });
    const caido = accountsClient({
      base: "https://x.test/a",
      fetcher: async () => {
        throw new Error("red");
      },
    });
    await expect(caido.me("t".repeat(30))).rejects.toBeInstanceOf(AccountError);
    const sinApi = accountsClient({ base: "" });
    await expect(sinApi.me("t".repeat(30))).rejects.toMatchObject({
      message: "Las cuentas no están disponibles por ahora.",
    });
  });
  it("lee los enlaces del correo del ancla y rechaza lo demás", () => {
    const t = "A".repeat(43);
    expect(tokenFromHash(`#verificar=${t}`)).toEqual({
      kind: "verificar",
      token: t,
    });
    expect(tokenFromHash(`#recuperar=${t}`)).toEqual({
      kind: "recuperar",
      token: t,
    });
    for (const bad of [
      "",
      "#h-maquillaje",
      "#verificar=corto",
      `#verificar=${t}&x=1`,
      `#otro=${t}`,
    ])
      expect(tokenFromHash(bad)).toBeNull();
  });
});

describe("cuentas por teléfono (VITE_ACCOUNTS_LOGIN_MODE=phone)", () => {
  it("por defecto sigue por correo", () => {
    expect(FEATURES.accountsPhone).toBe(false);
    const out = html(<AccountPanel client={accountsClient({ base: "x" })} />);
    expect(out).toContain('name="email"');
    expect(out).toContain("Olvidé mi contraseña");
  });
  it("modo teléfono: campo tel, sin correo ni «olvidé mi contraseña»", () => {
    const client = accountsClient({ base: "x" });
    const login = html(<AccountPanel client={client} phone />);
    expect(login).toMatch(/<input[^>]*name="phone"[^>]*type="tel"|<input[^>]*type="tel"[^>]*name="phone"/);
    expect(login).not.toContain('name="email"');
    expect(login).not.toContain("Olvidé mi contraseña");
    const crear = html(<AccountPanel client={client} phone initial={{ mode: "crear" }} />);
    expect(crear).toContain('name="phone"');
    expect(crear).not.toContain('name="email"');
  });
  it("login por teléfono envía {phone, password}", async () => {
    let sent = "";
    const c = accountsClient({
      base: "http://x",
      fetcher: async (_u, init) => {
        sent = String(init?.body);
        return new Response(JSON.stringify({ token: "t", expiresAt: "e" }), { status: 200 });
      },
    });
    await c.login("8095550101", "Clave-Segura-2026", true);
    expect(JSON.parse(sent)).toEqual({ phone: "8095550101", password: "Clave-Segura-2026" });
  });
});
