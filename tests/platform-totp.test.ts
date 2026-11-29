import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join, resolve } from "node:path";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import {
  authorizePlatform,
  openPlatformSession,
} from "../apps/api/src/platform";
import {
  base32Decode,
  base32Encode,
  consumeTotp,
  hotp,
  PLATFORM_SESSION_MINUTES,
  resetTotpReplayState,
  totp,
  totpConfig,
  verifyTotp,
} from "../apps/api/src/platform-totp";
import { RequestRateLimitService } from "../apps/api/src/rate-limit";

const { Logger } = createRequire(
  join(resolve(import.meta.dirname, ".."), "apps/api/package.json"),
)("@nestjs/common");

// Segundo factor (TOTP, RFC 6238) del operador de plataforma.
const keys = [
  "PRODUCT_TENANCY",
  "PLATFORM_ADMIN_TOKEN_SHA256",
  "PLATFORM_ADMIN_TOKEN_SHA256_NEXT",
  "PLATFORM_TOTP_SECRET",
  "PLATFORM_REQUIRE_TOTP",
] as const;
const previous = Object.fromEntries(keys.map((k) => [k, process.env[k]]));
beforeEach(() => resetTotpReplayState());
afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
  for (const [k, v] of Object.entries(previous))
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
});

// Vectores oficiales del RFC 6238 (Apéndice B), SHA-1, secreto ASCII de 20 bytes.
const rfcSecret = Buffer.from("12345678901234567890", "ascii");
const rfcVectors: [number, string][] = [
  [59, "94287082"],
  [1111111109, "07081804"],
  [1111111111, "14050471"],
  [1234567890, "89005924"],
  [2000000000, "69279037"],
  [20000000000, "65353130"],
];

it("coincide con los vectores del RFC 6238 en 8 dígitos y en 6 (sus últimos seis)", () => {
  for (const [seconds, eight] of rfcVectors) {
    expect(totp(rfcSecret, seconds * 1000, 8)).toBe(eight);
    expect(totp(rfcSecret, seconds * 1000)).toBe(eight.slice(-6));
  }
  // Con cero inicial: 07081804 -> 081804.
  expect(totp(rfcSecret, 1111111109 * 1000)).toBe("081804");
  expect(hotp(rfcSecret, 0)).toBe("755224"); // vector de RFC 4226
});

it("base32 va y vuelve, tolera minúsculas, espacios y relleno, y rechaza lo ajeno", () => {
  expect(base32Encode(rfcSecret)).toBe("GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ");
  expect(
    base32Decode("gezd gnbv gy3t qojq gezd gnbv gy3t qojq====")?.equals(
      rfcSecret,
    ),
  ).toBe(true);
  expect(base32Decode("GEZD1NBV")).toBeNull();
  expect(base32Decode("")).toBeNull();
});

it("acepta ±1 paso y rechaza ±2 y los códigos mal formados", () => {
  const now = 1111111109 * 1000;
  for (const delta of [-30000, 0, 30000])
    expect(
      verifyTotp(rfcSecret, totp(rfcSecret, now + delta), now),
    ).not.toBeNull();
  for (const delta of [-60000, 60000])
    expect(verifyTotp(rfcSecret, totp(rfcSecret, now + delta), now)).toBeNull();
  for (const bad of ["", "12345", "1234567", "12345a", " 081804", "08180４"])
    expect(verifyTotp(rfcSecret, bad, now)).toBeNull();
});

it("no reutiliza un código ya aceptado ni uno anterior al último", () => {
  const secret = Buffer.alloc(20, 7);
  const now = 1_700_000_000_000;
  expect(consumeTotp(secret, totp(secret, now), now)).toBe(true);
  expect(consumeTotp(secret, totp(secret, now), now)).toBe(false); // repetido
  expect(consumeTotp(secret, totp(secret, now - 30000), now)).toBe(false); // anterior
  expect(consumeTotp(secret, totp(secret, now + 30000), now)).toBe(true); // el siguiente sí
  expect(consumeTotp(secret, totp(secret, now), now)).toBe(false);
});

it("un secreto ausente deja todo como estaba; con REQUIRE o mal formado, apaga el panel", () => {
  const good = base32Encode(Buffer.alloc(20, 1));
  expect(totpConfig({} as any).mode).toBe("off");
  expect(totpConfig({ PLATFORM_REQUIRE_TOTP: "true" } as any).mode).toBe(
    "unavailable",
  );
  expect(totpConfig({ PLATFORM_REQUIRE_TOTP: "false" } as any).mode).toBe(
    "off",
  );
  expect(totpConfig({ PLATFORM_TOTP_SECRET: good } as any).mode).toBe("on");
  expect(
    totpConfig({
      PLATFORM_TOTP_SECRET: base32Encode(Buffer.alloc(19, 1)),
    } as any).mode,
  ).toBe("unavailable");
  expect(
    totpConfig({ PLATFORM_TOTP_SECRET: "NO-ES-BASE32!" } as any).mode,
  ).toBe("unavailable");
});

// --- Integración con la credencial de plataforma (sin base de datos) ---
const sha = (s: string) => createHash("sha256").update(s).digest("hex");
const token = "token-plataforma-".padEnd(64, "a");
const secret = Buffer.alloc(20, 9);
let ipCounter = 0;
const newIp = () => `203.0.113.${(ipCounter++ % 250) + 1}`;
const req = (headers: Record<string, string>, ip = newIp()) =>
  ({
    headers: { authorization: `Platform ${token}`, ...headers },
    ip,
    socket: { remoteAddress: ip },
  }) as any;
const status = (fn: () => unknown) => {
  try {
    fn();
    return 200;
  } catch (e: any) {
    return e.getStatus();
  }
};
const message = (fn: () => unknown) => {
  try {
    fn();
    return "";
  } catch (e: any) {
    return String(e.message);
  }
};
const arm = (extra: Record<string, string> = {}) => {
  process.env.PRODUCT_TENANCY = "required";
  process.env.PLATFORM_ADMIN_TOKEN_SHA256 = sha(token);
  delete process.env.PLATFORM_ADMIN_TOKEN_SHA256_NEXT;
  delete process.env.PLATFORM_REQUIRE_TOTP;
  process.env.PLATFORM_TOTP_SECRET = base32Encode(secret);
  Object.assign(process.env, extra);
};

it("sin PLATFORM_TOTP_SECRET el comportamiento actual no cambia", () => {
  arm();
  delete process.env.PLATFORM_TOTP_SECRET;
  const limits = new RequestRateLimitService();
  expect(status(() => authorizePlatform(req({}), limits))).toBe(200);
  expect(
    status(() =>
      authorizePlatform(
        {
          ...req({}),
          headers: { authorization: "Platform " + "x".repeat(64) },
        },
        limits,
      ),
    ),
  ).toBe(401);
});

it("PLATFORM_REQUIRE_TOTP sin secreto, o con secreto roto, responde 404 aunque la credencial sea correcta", () => {
  const limits = new RequestRateLimitService();
  arm({ PLATFORM_REQUIRE_TOTP: "true" });
  delete process.env.PLATFORM_TOTP_SECRET;
  expect(status(() => authorizePlatform(req({}), limits))).toBe(404);
  process.env.PLATFORM_TOTP_SECRET = "zzzz";
  expect(status(() => authorizePlatform(req({}), limits))).toBe(404);
  expect(status(() => openPlatformSession(req({}), limits))).toBe(404);
});

it("con secreto, exige código: sin código o con código malo da el mismo 401 y el mensaje no distingue", () => {
  arm();
  const limits = new RequestRateLimitService();
  const now = Date.now();
  const missing = req({});
  const wrong = req({ "x-platform-totp": "000000" });
  const badToken = {
    ...req({ "x-platform-totp": totp(secret, now) }),
    headers: {
      authorization: "Platform " + "y".repeat(64),
      "x-platform-totp": totp(secret, now),
    },
  };
  for (const r of [missing, wrong, badToken])
    expect(status(() => authorizePlatform(r, limits))).toBe(401);
  expect(
    new Set(
      [missing, wrong, badToken].map((r) =>
        message(() => authorizePlatform(r, limits)),
      ),
    ).size,
  ).toBe(1);
  expect(
    status(() =>
      authorizePlatform(req({ "x-platform-totp": totp(secret, now) }), limits),
    ),
  ).toBe(200);
});

it("un código solo sirve una vez, incluso desde otra IP; el mensaje es el de código inválido", () => {
  arm();
  const limits = new RequestRateLimitService();
  const code = totp(secret, Date.now());
  expect(
    status(() => authorizePlatform(req({ "x-platform-totp": code }), limits)),
  ).toBe(200);
  const reused = req({ "x-platform-totp": code });
  const invalid = req({ "x-platform-totp": "000000" });
  expect(status(() => authorizePlatform(reused, limits))).toBe(401);
  expect(message(() => authorizePlatform(reused, limits))).toBe(
    message(() => authorizePlatform(invalid, limits)),
  );
});

it("el mismo request puede pasar por authorizePlatform dos veces sin gastar otro código", () => {
  arm();
  const limits = new RequestRateLimitService();
  const r = req({ "x-platform-totp": totp(secret, Date.now()) });
  expect(status(() => authorizePlatform(r, limits))).toBe(200);
  expect(status(() => authorizePlatform(r, limits))).toBe(200);
});

it("los fallos de código y de credencial comparten el límite de 5 por minuto por IP", () => {
  arm();
  const limits = new RequestRateLimitService();
  const ip = "198.51.100.77";
  const code = totp(secret, Date.now());
  // 3 fallos de código + 2 de credencial = 5; el siguiente, aun correcto, queda bloqueado.
  for (let i = 0; i < 3; i++)
    expect(
      status(() =>
        authorizePlatform(req({ "x-platform-totp": "000000" }, ip), limits),
      ),
    ).toBe(401);
  for (let i = 0; i < 2; i++) {
    const r = {
      ...req({ "x-platform-totp": code }, ip),
      headers: { authorization: "Platform " + "z".repeat(64) },
    };
    expect(status(() => authorizePlatform(r, limits))).toBe(401);
  }
  expect(
    status(() =>
      authorizePlatform(req({ "x-platform-totp": code }, ip), limits),
    ),
  ).toBe(429);
  // Otra IP no se ve afectada.
  expect(
    status(() => authorizePlatform(req({ "x-platform-totp": code }), limits)),
  ).toBe(200);
});

it("la sesión canjeada sirve en varias peticiones, vence, y no sirve con otra credencial ni otro secreto", () => {
  arm();
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-11-29T12:00:00Z"));
  const limits = new RequestRateLimitService();
  const opened = openPlatformSession(
    req({ "x-platform-totp": totp(secret, Date.now()) }),
    limits,
  );
  expect(opened.session).toMatch(/^\d{13}\.[a-f0-9]{64}$/);
  for (let i = 0; i < 5; i++)
    expect(
      status(() =>
        authorizePlatform(
          req({ "x-platform-session": opened.session }),
          limits,
        ),
      ),
    ).toBe(200);
  // Un código repetido no abre otra sesión.
  expect(
    status(() =>
      openPlatformSession(
        req({ "x-platform-totp": totp(secret, Date.now()) }),
        limits,
      ),
    ),
  ).toBe(401);
  // Una sesión por sí sola no abre sesiones nuevas.
  expect(
    status(() =>
      openPlatformSession(
        req({ "x-platform-session": opened.session }),
        limits,
      ),
    ),
  ).toBe(401);
  // Falsificada.
  const forged = opened.session.replace(/\.[a-f0-9]/, ".0");
  expect(
    status(() =>
      authorizePlatform(req({ "x-platform-session": forged }), limits),
    ),
  ).toBe(401);
  // Rotar el secreto la invalida.
  const secretBefore = process.env.PLATFORM_TOTP_SECRET;
  process.env.PLATFORM_TOTP_SECRET = base32Encode(Buffer.alloc(20, 4));
  expect(
    status(() =>
      authorizePlatform(req({ "x-platform-session": opened.session }), limits),
    ),
  ).toBe(401);
  process.env.PLATFORM_TOTP_SECRET = secretBefore;
  // Vence.
  vi.setSystemTime(Date.now() + (PLATFORM_SESSION_MINUTES * 60 + 1) * 1000);
  expect(
    status(() =>
      authorizePlatform(req({ "x-platform-session": opened.session }), limits),
    ),
  ).toBe(401);
});

it("la auditoría registra éxito y fallo sin código, sesión, secreto ni credencial", () => {
  arm();
  const lines: string[] = [];
  const grab = (m: unknown, ...rest: unknown[]) =>
    void lines.push([m, ...rest].map(String).join(" "));
  vi.spyOn(Logger.prototype, "log").mockImplementation(grab);
  vi.spyOn(Logger.prototype, "warn").mockImplementation(grab);
  const limits = new RequestRateLimitService();
  const code = totp(secret, Date.now());
  const opened = openPlatformSession(req({ "x-platform-totp": code }), limits);
  status(() => authorizePlatform(req({ "x-platform-totp": "123456" }), limits));
  status(() => authorizePlatform(req({ "x-platform-totp": code }), limits)); // repetido
  const text = lines.join("\n");
  expect(text).toMatch(/platform\.2fa\.session_opened/);
  expect(text).toMatch(/platform\.2fa\.failed/);
  for (const secretValue of [
    code,
    "123456",
    opened.session,
    token,
    process.env.PLATFORM_TOTP_SECRET!,
    sha(token),
  ])
    expect(text).not.toContain(secretValue);
});

it("el panel web pide el código, guarda la sesión solo en memoria y no se indexa", () => {
  const panel = readFileSync("apps/web/src/PlatformPanel.tsx", "utf8");
  const main = readFileSync("apps/web/src/main.tsx", "utf8");
  expect(panel).toContain('Field label="Código del autenticador (6 dígitos)"');
  expect(panel).toContain('"x-platform-totp"');
  expect(panel).toContain('"x-platform-session"');
  expect(panel).toContain('let platformSession = "";');
  // Ni la sesión ni el código tocan el almacenamiento del navegador.
  expect(panel).not.toMatch(
    /(local|session)Storage\.setItem\([^)]*(platformSession|otp|code)/,
  );
  expect(main).toContain('robots.name = "robots"');
  expect(main).toContain("noindex");
});

it("el script del operador genera secretos distintos de 160 bits con su URI y reproduce el código", async () => {
  const { execFileSync } = await import("node:child_process");
  const run = (env: Record<string, string> = {}, ...args: string[]) =>
    execFileSync(process.execPath, ["scripts/plataforma-totp.mjs", ...args], {
      env: { ...process.env, ...env },
      encoding: "utf8",
    });
  const a = run();
  const b = run();
  const secretA = /PLATFORM_TOTP_SECRET=([A-Z2-7]+)/.exec(a)![1]!;
  expect(base32Decode(secretA)!.length).toBe(20);
  expect(secretA).not.toBe(/PLATFORM_TOTP_SECRET=([A-Z2-7]+)/.exec(b)![1]);
  expect(a).toContain(
    `otpauth://totp/Norexos%20plataforma%3Aoperador?secret=${secretA}&issuer=Norexos%20plataforma&algorithm=SHA1&digits=6&period=30`,
  );
  const printed = run(
    { NEXORA_PLATFORM_TOTP_SECRET: secretA },
    "--codigo",
  ).trim();
  expect(printed).toMatch(/^\d{6}$/);
  const raw = base32Decode(secretA)!;
  expect([totp(raw, Date.now()), totp(raw, Date.now() - 30000)]).toContain(
    printed,
  ); // tolera el cambio de paso
});
