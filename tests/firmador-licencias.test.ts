import { generateKeyPairSync, randomBytes, sign } from "node:crypto";
import { spawn, spawnSync } from "node:child_process";
import { createRequire } from "node:module";
import { mkdtempSync, rmSync } from "node:fs";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { LocalLicense, licensePayload, type PerpetualClaims } from "../apps/api/src/local-license";
import { HttpLicenseSigner, licenseSignerFromEnv } from "../apps/api/src/license-signer";
import { LicenseIssuerService } from "../apps/api/src/license-issuer";
import { loadSigningKey, SignerConfigError } from "../apps/license-signer/src/key";
import { assertLicensePayload, PayloadError } from "../apps/license-signer/src/payload";
import {
  createLicenseSignerServer,
  createServerFromEnv,
  tokenMatches,
} from "../apps/license-signer/src/server";

const TOKEN = "t".repeat(16) + randomBytes(24).toString("hex");
const SEED = randomBytes(32).toString("base64");
const KID = "prod-prueba-1";
const NOW = Date.parse("2026-11-29T12:00:00.000Z");
const TENANT = "11111111-2222-4333-8444-555555555555";
const DEVICE = "b".repeat(64);
const INSTALLATION = "inst-firmador-1";

function claims(over: Partial<PerpetualClaims> = {}): PerpetualClaims {
  return {
    version: 3,
    tenantId: TENANT,
    deviceHash: DEVICE,
    installationId: INSTALLATION,
    issuedAt: "2026-11-29T11:00:00.000Z",
    supportUntil: "2027-11-29T11:00:00.000Z",
    limits: { branches: 2, boxes: 3, users: 5 },
    status: "active",
    ...over,
  };
}
const PAYLOAD = licensePayload(claims());

let server: Server;
let base: string;
const lines: string[] = [];
function listen(srv: Server): Promise<string> {
  return new Promise((ok) => srv.listen(0, "127.0.0.1", () => ok(`http://127.0.0.1:${(srv.address() as AddressInfo).port}`)));
}
function post(path: string, init: { token?: string | null; body?: unknown; raw?: string; type?: string } = {}) {
  const headers: Record<string, string> = { "content-type": init.type ?? "application/json" };
  if (init.token !== null) headers.authorization = `Bearer ${init.token ?? TOKEN}`;
  return fetch(base + path, {
    method: "POST",
    headers,
    body: init.raw ?? JSON.stringify(init.body ?? { payload: PAYLOAD }),
  });
}

beforeAll(async () => {
  server = createLicenseSignerServer({
    token: TOKEN,
    key: loadSigningKey({ LICENSE_SIGNING_SEED: SEED, LICENSE_SIGNING_KID: KID }),
    now: () => NOW,
    log: (line) => lines.push(line),
  });
  base = await listen(server);
});
afterAll(() => {
  server.close();
});

describe("Firmador: firma y verificación con el verificador real del cliente", () => {
  it("la firma de /sign la acepta LocalLicense con la pública de /public-key", async () => {
    const info = (await (await fetch(base + "/public-key")).json()) as Record<string, string>;
    const res = await post("/sign");
    expect(res.status).toBe(200);
    const { kid, signature } = (await res.json()) as { kid: string; signature: string };
    expect(kid).toBe(KID);
    expect(signature).toMatch(/^[A-Za-z0-9_-]{86}$/);
    const dir = mkdtempSync(join(tmpdir(), "firmador-"));
    try {
      const license = new LocalLicense({
        directory: dir,
        publicKey: info.publicKeyPem,
        installationId: INSTALLATION,
        tenantId: TENANT,
        deviceHash: DEVICE,
        now: () => NOW,
      });
      expect(() => license.install({ claims: claims(), signature })).not.toThrow();
      // Cambiar un solo campo invalida la firma.
      const otra = mkdtempSync(join(tmpdir(), "firmador-"));
      try {
        const strict = new LocalLicense({
          directory: otra,
          publicKey: info.publicKeyPem,
          installationId: INSTALLATION,
          tenantId: TENANT,
          deviceHash: DEVICE,
          now: () => NOW,
        });
        expect(() =>
          strict.install({ claims: claims({ limits: { branches: 9, boxes: 3, users: 5 } }), signature }),
        ).toThrow();
      } finally {
        rmSync(otra, { recursive: true, force: true });
      }
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("la misma semilla produce la misma clave pública y firmas deterministas", () => {
    const a = loadSigningKey({ LICENSE_SIGNING_SEED: SEED, LICENSE_SIGNING_KID: KID });
    const b = loadSigningKey({ LICENSE_SIGNING_SEED: SEED, LICENSE_SIGNING_KID: KID });
    expect(a.fingerprint).toBe(b.fingerprint);
    expect(a.signBytes(PAYLOAD)).toBe(b.signBytes(PAYLOAD));
    const otra = loadSigningKey({ LICENSE_SIGNING_SEED: randomBytes(32).toString("base64"), LICENSE_SIGNING_KID: KID });
    expect(otra.fingerprint).not.toBe(a.fingerprint);
  });

  it("acepta una licencia revocada y rechaza versión 2", async () => {
    expect((await post("/sign", { body: { payload: licensePayload(claims({ status: "revoked" })) } })).status).toBe(200);
    const v2 = JSON.stringify(["nexora-local-license", 2, TENANT, DEVICE, INSTALLATION, "2026-11-29T11:00:00.000Z", "2026-12-01T00:00:00.000Z", "active"]);
    expect((await post("/sign", { body: { payload: v2 } })).status).toBe(422);
  });
});

describe("Firmador: autenticación y límite de tasa", () => {
  it("rechaza sin token, con token malo y con esquema distinto de Bearer", async () => {
    expect((await post("/sign", { token: null })).status).toBe(401);
    expect((await post("/sign", { token: "x".repeat(48) })).status).toBe(401);
    const res = await fetch(base + "/sign", {
      method: "POST",
      headers: { authorization: `Basic ${TOKEN}`, "content-type": "application/json" },
      body: JSON.stringify({ payload: PAYLOAD }),
    });
    expect(res.status).toBe(401);
  });

  it("compara el token sin depender de su longitud", () => {
    expect(tokenMatches(TOKEN, `Bearer ${TOKEN}`)).toBe(true);
    expect(tokenMatches(TOKEN, `Bearer ${TOKEN}x`)).toBe(false);
    expect(tokenMatches(TOKEN, "Bearer x")).toBe(false);
    expect(tokenMatches(TOKEN, undefined)).toBe(false);
    expect(tokenMatches(TOKEN, TOKEN)).toBe(false);
  });

  it("limita las firmas por minuto y los intentos con token malo", async () => {
    let t = NOW;
    const srv = createLicenseSignerServer({
      token: TOKEN,
      key: loadSigningKey({ LICENSE_SIGNING_SEED: SEED, LICENSE_SIGNING_KID: KID }),
      ratePerMinute: 2,
      failedAuthPerMinute: 3,
      now: () => t,
      log: () => {},
    });
    const url = await listen(srv);
    try {
      const ask = (token: string) =>
        fetch(url + "/sign", {
          method: "POST",
          headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
          body: JSON.stringify({ payload: PAYLOAD }),
        });
      expect((await ask(TOKEN)).status).toBe(200);
      expect((await ask(TOKEN)).status).toBe(200);
      expect((await ask(TOKEN)).status).toBe(429);
      t += 61000;
      expect((await ask(TOKEN)).status).toBe(200);
      for (let i = 0; i < 3; i++) expect((await ask("z".repeat(40))).status).toBe(401);
      // Tras 3 fallos, el token bueno sigue pasando (se comprueba primero) pero el malo recibe 429.
      expect((await ask(TOKEN)).status).toBe(200);
      expect((await ask("z".repeat(40))).status).toBe(429);
      t += 61000;
      expect((await ask("z".repeat(40))).status).toBe(401);
    } finally {
      srv.close();
    }
  });
});

describe("Firmador: orden del límite, tope por tenant y tiempos", () => {
  const mk = (extra: Record<string, unknown>, lg: string[] = []) =>
    createLicenseSignerServer({
      token: TOKEN,
      key: loadSigningKey({ LICENSE_SIGNING_SEED: SEED, LICENSE_SIGNING_KID: KID }),
      now: () => NOW,
      log: (l) => lg.push(l),
      ...extra,
    });
  const ask = (url: string, payload: string, token = TOKEN) =>
    fetch(url + "/sign", {
      method: "POST",
      headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
      body: JSON.stringify({ payload }),
    });

  it("10 tokens malos desde una IP y luego el token bueno da 200", async () => {
    const srv = mk({});
    const url = await listen(srv);
    try {
      for (let i = 0; i < 10; i++) expect((await ask(url, PAYLOAD, "z".repeat(40))).status).toBe(401);
      expect((await ask(url, PAYLOAD, "y".repeat(40))).status).toBe(429);
      expect((await ask(url, PAYLOAD)).status).toBe(200);
    } finally {
      srv.close();
    }
  });

  it("tope por tenant: licencias distintas se cuentan, repetir el mismo payload no, y solo se registra un contador", async () => {
    const lg: string[] = [];
    const srv = mk({ maxPerTenantPerDay: 2 }, lg);
    const url = await listen(srv);
    const other = (n: number) => licensePayload(claims({ limits: { branches: 1, boxes: 1, users: n } }));
    try {
      expect((await ask(url, other(1))).status).toBe(200);
      expect((await ask(url, other(1))).status).toBe(200);
      expect((await ask(url, other(2))).status).toBe(200);
      expect((await ask(url, other(3))).status).toBe(429);
      expect((await ask(url, other(1))).status).toBe(200);
      const otroTenant = licensePayload(claims({ tenantId: "99999999-2222-4333-8444-555555555555" }));
      expect((await ask(url, otroTenant)).status).toBe(200);
      const capLine = lg.find((l) => l.includes("tope-por-tenant"));
      expect(capLine).toMatch(/contador=2$/);
      expect(lg.join("\n")).not.toContain(TENANT);
      expect(lg.join("\n")).not.toContain("nexora-local-license");
    } finally {
      srv.close();
    }
  });

  it("el tope por tenant se reinicia pasado un día", async () => {
    let t = NOW;
    const srv = mk({ maxPerTenantPerDay: 1, now: () => t });
    const url = await listen(srv);
    try {
      expect((await ask(url, PAYLOAD)).status).toBe(200);
      expect((await ask(url, licensePayload(claims({ limits: { branches: 1, boxes: 1, users: 9 } })))).status).toBe(429);
      t += 86400000 + 1;
      expect((await ask(url, licensePayload(claims({ limits: { branches: 1, boxes: 1, users: 9 } })))).status).toBe(200);
    } finally {
      srv.close();
    }
  });

  it("fija tiempos HTTP explícitos y valida la variable del tope", () => {
    const srv = mk({});
    expect(srv.headersTimeout).toBe(10000);
    expect(srv.requestTimeout).toBe(15000);
    expect(srv.keepAliveTimeout).toBe(5000);
    expect(() =>
      createServerFromEnv({ LICENSE_SIGNER_TOKEN: TOKEN, LICENSE_SIGNING_SEED: SEED, LICENSE_SIGNING_KID: KID, LICENSE_SIGNER_MAX_PER_TENANT_PER_DAY: "0" }),
    ).toThrow(SignerConfigError);
  });
});

describe("Firmador: solo firma licencias v3 canónicas", () => {
  const bad = (mut: (a: unknown[]) => void) => {
    const a = JSON.parse(PAYLOAD) as unknown[];
    mut(a);
    return JSON.stringify(a);
  };
  const rechazados: Record<string, string> = {
    "texto arbitrario": "firma esto por favor",
    "JSON que no es arreglo": '{"a":1}',
    "arreglo corto": '["nexora-local-license",3]',
    "etiqueta distinta": bad((a) => (a[0] = "otra-cosa")),
    "tenant que no es uuid": bad((a) => (a[2] = "no-uuid")),
    "huella corta": bad((a) => (a[3] = "abc")),
    "installationId con espacios": bad((a) => (a[4] = "inst con espacio")),
    "fecha sin milisegundos": bad((a) => (a[5] = "2026-11-29T11:00:00Z")),
    "fecha imposible": bad((a) => (a[5] = "2026-02-31T11:00:00.000Z")),
    "soporte anterior a la emisión": bad((a) => (a[6] = "2026-11-28T11:00:00.000Z")),
    "emitida en el futuro": bad((a) => (a[5] = "2026-12-30T11:00:00.000Z")),
    "límite cero": bad((a) => (a[7] = 0)),
    "límite fraccionario": bad((a) => (a[8] = 1.5)),
    "límite enorme": bad((a) => (a[9] = 1001)),
    "estado inventado": bad((a) => (a[10] = "unpaid")),
    "con espacios (no canónico)": JSON.stringify(JSON.parse(PAYLOAD), null, 1),
    "con número 3.0 reescrito": PAYLOAD.replace(",3,", ",3.0,"),
  };
  for (const [nombre, payload] of Object.entries(rechazados)) {
    it(`rechaza: ${nombre}`, async () => {
      const res = await post("/sign", { body: { payload } });
      expect(res.status).toBe(422);
      expect(JSON.stringify(await res.json())).not.toContain("firma esto");
    });
  }
  it("rechaza cuerpos mal formados, con campos extra, sin content-type y enormes", async () => {
    expect((await post("/sign", { raw: "{no es json" })).status).toBe(400);
    expect((await post("/sign", { body: { payload: PAYLOAD, extra: 1 } })).status).toBe(400);
    expect((await post("/sign", { body: {} })).status).toBe(400);
    expect((await post("/sign", { body: { payload: 5 } })).status).toBe(422);
    expect((await post("/sign", { type: "text/plain" })).status).toBe(415);
    expect((await post("/sign", { raw: JSON.stringify({ payload: "x".repeat(100000) }) })).status).toBe(413);
    expect((await post("/sign", { body: { payload: "x".repeat(1500) } })).status).toBe(422);
  });
  it("el validador mide bytes y no eco del contenido", () => {
    expect(() => assertLicensePayload(PAYLOAD, NOW)).not.toThrow();
    try {
      assertLicensePayload("SECRETO-" + "x".repeat(2000), NOW);
    } catch (error) {
      expect(error).toBeInstanceOf(PayloadError);
      expect((error as Error).message).not.toContain("SECRETO");
    }
  });
  it("rutas y métodos desconocidos no firman", async () => {
    expect((await fetch(base + "/sign")).status).toBe(405);
    expect((await fetch(base + "/otra")).status).toBe(404);
    expect((await fetch(base + "/health", { method: "POST" })).status).toBe(405);
  });
});

describe("Firmador: /health y /public-key", () => {
  it("/health responde ok y /public-key solo trae material público", async () => {
    expect(await (await fetch(base + "/health")).json()).toEqual({ ok: true });
    const text = await (await fetch(base + "/public-key")).text();
    const info = JSON.parse(text);
    expect(Object.keys(info).sort()).toEqual(["fingerprint", "kid", "publicKeyPem"]);
    expect(info.kid).toBe(KID);
    expect(info.fingerprint).toMatch(/^[0-9a-f]{64}$/);
    expect(info.publicKeyPem).toMatch(/^-----BEGIN PUBLIC KEY-----/);
    expect(text).not.toMatch(/PRIVATE/i);
    expect(text).not.toContain(SEED);
    expect(text).not.toContain(Buffer.from(SEED, "base64").toString("hex"));
    expect(text).not.toContain(TOKEN);
  });
});

describe("Firmador: arranque", () => {
  const ok = { LICENSE_SIGNING_SEED: SEED, LICENSE_SIGNING_KID: KID, LICENSE_SIGNER_TOKEN: TOKEN };
  it("sin semilla, con semilla corta o mal codificada no arranca, y el error no trae la semilla", () => {
    const sinSemilla = { ...ok, LICENSE_SIGNING_SEED: undefined };
    expect(() => createServerFromEnv(sinSemilla)).toThrow(SignerConfigError);
    for (const seed of ["", "abc", randomBytes(16).toString("base64"), randomBytes(48).toString("base64"), "%%%" + SEED]) {
      try {
        createServerFromEnv({ ...ok, LICENSE_SIGNING_SEED: seed });
        throw new Error("debía fallar");
      } catch (error) {
        expect(error).toBeInstanceOf(SignerConfigError);
        if (seed.length > 3) expect((error as Error).message).not.toContain(seed);
      }
    }
  });
  it("sin token, con token corto o kid inválido no arranca", () => {
    expect(() => createServerFromEnv({ ...ok, LICENSE_SIGNER_TOKEN: undefined })).toThrow(SignerConfigError);
    expect(() => createServerFromEnv({ ...ok, LICENSE_SIGNER_TOKEN: "corto" })).toThrow(SignerConfigError);
    expect(() => createServerFromEnv({ ...ok, LICENSE_SIGNING_KID: "kid con espacios" })).toThrow(SignerConfigError);
    expect(() => createServerFromEnv({ ...ok, LICENSE_SIGNING_KID: undefined })).toThrow(SignerConfigError);
    const srv = createServerFromEnv(ok);
    expect(srv).toBeDefined();
  });
});

describe("Firmador: ningún registro contiene semilla, token ni payload (proceso real)", () => {
  const dist = mkdtempSync(join(tmpdir(), "firmador-dist-"));
  afterAll(() => rmSync(dist, { recursive: true, force: true }));
  const salida = (chunks: Buffer[]) => Buffer.concat(chunks).toString("utf8");
  const secretos = [SEED, Buffer.from(SEED, "base64").toString("hex"), Buffer.from(SEED, "base64").toString("base64url"), TOKEN];

  it("compila y arranca; peticiones buenas y malas no dejan secretos en stdout ni stderr", async () => {
    // Los atajos de .bin son guiones sh (ENOENT en Windows): se lanza el JS de tsc con node.
    const tsc = createRequire(resolve("package.json")).resolve("typescript/bin/tsc");
    const compilado = spawnSync(process.execPath, [tsc, "-p", "apps/license-signer/tsconfig.json", "--outDir", dist], { encoding: "utf8" });
    expect(compilado.status, compilado.stdout + compilado.stderr).toBe(0);
    const port = 20000 + Math.floor(Math.random() * 20000);
    const child = spawn(process.execPath, [join(dist, "main.js")], {
      env: { PATH: process.env.PATH, PORT: String(port), LICENSE_SIGNING_SEED: SEED, LICENSE_SIGNING_KID: KID, LICENSE_SIGNER_TOKEN: TOKEN },
    });
    const out: Buffer[] = [];
    const err: Buffer[] = [];
    child.stdout.on("data", (c) => out.push(c));
    child.stderr.on("data", (c) => err.push(c));
    try {
      const url = `http://127.0.0.1:${port}`;
      for (let i = 0; i < 50; i++) {
        try {
          if ((await fetch(url + "/health")).ok) break;
        } catch {
          await new Promise((r) => setTimeout(r, 100));
        }
      }
      const real = licensePayload(claims({ issuedAt: new Date(Date.now() - 60000).toISOString(), supportUntil: new Date(Date.now() + 86400000 * 300).toISOString() }));
      const hit = (token: string, payload: string) =>
        fetch(url + "/sign", { method: "POST", headers: { authorization: `Bearer ${token}`, "content-type": "application/json" }, body: JSON.stringify({ payload }) });
      expect((await hit(TOKEN, real)).status).toBe(200);
      expect((await hit("mal-" + TOKEN, real)).status).toBe(401);
      expect((await hit(TOKEN, "SECRETO-DE-PAYLOAD-" + DEVICE)).status).toBe(422);
      await fetch(url + "/public-key");
    } finally {
      child.kill();
      await new Promise((r) => child.on("close", r));
    }
    const todo = salida(out) + salida(err);
    expect(todo).toContain("escuchando");
    for (const secreto of secretos) expect(todo).not.toContain(secreto);
    expect(todo).not.toContain(DEVICE);
    expect(todo).not.toContain(INSTALLATION);
    expect(todo).not.toContain("SECRETO-DE-PAYLOAD");
    expect(todo).not.toMatch(/PRIVATE KEY/);
  }, 60000);

  it("con semilla mal formada el proceso real sale con error y sin imprimirla", () => {
    const mala = "semilla-mala-" + randomBytes(9).toString("hex");
    const r = spawnSync(process.execPath, [join(dist, "main.js")], {
      env: { PATH: process.env.PATH, LICENSE_SIGNING_SEED: mala, LICENSE_SIGNING_KID: KID, LICENSE_SIGNER_TOKEN: TOKEN },
      encoding: "utf8",
      timeout: 15000,
    });
    expect(r.status).toBe(1);
    expect(r.stdout + r.stderr).not.toContain(mala);
    expect(r.stdout + r.stderr).not.toContain(TOKEN);
    const sin = spawnSync(process.execPath, [join(dist, "main.js")], {
      env: { PATH: process.env.PATH, LICENSE_SIGNING_KID: KID, LICENSE_SIGNER_TOKEN: TOKEN },
      encoding: "utf8",
      timeout: 15000,
    });
    expect(sin.status).toBe(1);
    expect(sin.stderr).toContain("LICENSE_SIGNING_SEED");
  }, 30000);
});

describe("API: HttpLicenseSigner nunca entrega una licencia sin firma verificada", () => {
  const trusted = generateKeyPairSync("ed25519");
  const pem = trusted.publicKey.export({ type: "spki", format: "pem" }).toString().trim();
  const previous = process.env.LICENSE_TRUSTED_PUBLIC_KEYS;
  afterEach(() => {
    if (previous === undefined) delete process.env.LICENSE_TRUSTED_PUBLIC_KEYS;
    else process.env.LICENSE_TRUSTED_PUBLIC_KEYS = previous;
    vi.restoreAllMocks();
  });
  const issuer = (signer: { sign(p: string): Promise<{ kid: string; signature: string }> }) =>
    new LicenseIssuerService({} as never, signer);
  const signChecked = (svc: LicenseIssuerService) => (svc as unknown as { signChecked(c: PerpetualClaims): Promise<unknown> }).signChecked(claims());
  const response = (init: { status?: number; body?: unknown; text?: string }) =>
    (async () => new Response(init.text ?? JSON.stringify(init.body), { status: init.status ?? 200 })) as unknown as typeof fetch;

  it("flujo completo contra el firmador real: la API verifica con la pública registrada", async () => {
    const key = loadSigningKey({ LICENSE_SIGNING_SEED: SEED, LICENSE_SIGNING_KID: KID });
    process.env.LICENSE_TRUSTED_PUBLIC_KEYS = JSON.stringify({ [KID]: key.publicKeyPem });
    const signer = new HttpLicenseSigner(base, TOKEN);
    const result = (await signChecked(issuer(signer))) as { kid: string; signature: string };
    expect(result.kid).toBe(KID);
    expect(result.signature).toMatch(/^[A-Za-z0-9_-]{86}$/);
  });

  it("firmador caído, sin respuesta o con token malo: 503 y nada firmado", async () => {
    process.env.LICENSE_TRUSTED_PUBLIC_KEYS = JSON.stringify({ [KID]: pem });
    vi.spyOn(console, "error").mockImplementation(() => {});
    const caido = new HttpLicenseSigner("http://127.0.0.1:1", TOKEN, 2000);
    await expect(signChecked(issuer(caido))).rejects.toMatchObject({ status: 503 });
    const malToken = new HttpLicenseSigner(base, "m".repeat(48));
    await expect(signChecked(issuer(malToken))).rejects.toMatchObject({ status: 503 });
    for (const status of [429, 500, 503]) {
      const s = new HttpLicenseSigner("http://x.invalid", TOKEN, 2000, response({ status, body: { error: "no" } }));
      await expect(signChecked(issuer(s))).rejects.toMatchObject({ status: 503 });
    }
  });

  it("respuesta basura o con forma inválida: 503; firma bien formada pero falsa: 502", async () => {
    process.env.LICENSE_TRUSTED_PUBLIC_KEYS = JSON.stringify({ [KID]: pem });
    vi.spyOn(console, "error").mockImplementation(() => {});
    const forms: unknown[] = [{ text: "<html>" }, { body: {} }, { body: { kid: KID } }, { body: { kid: KID, signature: "corta" } }, { body: { kid: "kid malo!", signature: "A".repeat(86) } }, { text: "x".repeat(5000) }];
    for (const f of forms) {
      const s = new HttpLicenseSigner("http://x.invalid", TOKEN, 2000, response(f as never));
      await expect(signChecked(issuer(s))).rejects.toMatchObject({ status: 503 });
    }
    // Firma bien formada hecha con OTRA clave, con el kid de confianza.
    const otra = generateKeyPairSync("ed25519");
    const falsa = sign(null, Buffer.from(licensePayload(claims())), otra.privateKey).toString("base64url");
    const s = new HttpLicenseSigner("http://x.invalid", TOKEN, 2000, response({ body: { kid: KID, signature: falsa } }));
    await expect(signChecked(issuer(s))).rejects.toMatchObject({ status: 502 });
    // Firma válida pero de un kid que la API no conoce.
    const buena = sign(null, Buffer.from(licensePayload(claims())), trusted.privateKey).toString("base64url");
    const desconocido = new HttpLicenseSigner("http://x.invalid", TOKEN, 2000, response({ body: { kid: "otro-kid", signature: buena } }));
    await expect(signChecked(issuer(desconocido))).rejects.toMatchObject({ status: 503 });
    // Control: la firma verdadera sí pasa.
    const ok = new HttpLicenseSigner("http://x.invalid", TOKEN, 2000, response({ body: { kid: KID, signature: buena } }));
    await expect(signChecked(issuer(ok))).resolves.toMatchObject({ kid: KID });
  });

  it("tiempo agotado: error sin reintento; envía una sola petición con Bearer", async () => {
    let calls = 0;
    const colgado = (async (_url: string, init: RequestInit) => {
      calls++;
      return new Promise((_ok, fail) => init.signal!.addEventListener("abort", () => fail(new Error("abort"))));
    }) as unknown as typeof fetch;
    const s = new HttpLicenseSigner("http://x.invalid", TOKEN, 50, colgado);
    await expect(s.sign(PAYLOAD)).rejects.toThrow("no respondió");
    expect(calls).toBe(1);
    const seen: { url?: string; init?: RequestInit } = {};
    const eco = (async (url: string, init: RequestInit) => {
      Object.assign(seen, { url, init });
      return new Response(JSON.stringify({ kid: KID, signature: "A".repeat(86) }));
    }) as unknown as typeof fetch;
    await new HttpLicenseSigner("firmador:10000", TOKEN, 1000, eco).sign(PAYLOAD);
    expect(seen.url).toBe("http://firmador:10000/sign");
    expect((seen.init!.headers as Record<string, string>).authorization).toBe(`Bearer ${TOKEN}`);
    expect(seen.init!.redirect).toBe("error");
  });

  it("los errores no arrastran token, payload ni cuerpo de la respuesta", async () => {
    const s = new HttpLicenseSigner("http://x.invalid", TOKEN, 1000, response({ status: 500, text: `fallo ${TOKEN} ${DEVICE}` }));
    try {
      await s.sign(PAYLOAD);
      throw new Error("debía fallar");
    } catch (error) {
      expect((error as Error).message).not.toContain(TOKEN);
      expect((error as Error).message).not.toContain(DEVICE);
    }
  });

  it("sin las dos variables no hay firmante (sigue el 503); con URL inválida tampoco", () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    expect(licenseSignerFromEnv({})).toBeUndefined();
    expect(licenseSignerFromEnv({ LICENSE_SIGNER_URL: "http://x:1" })).toBeUndefined();
    expect(licenseSignerFromEnv({ LICENSE_SIGNER_TOKEN: TOKEN })).toBeUndefined();
    expect(licenseSignerFromEnv({ LICENSE_SIGNER_URL: "ftp://x", LICENSE_SIGNER_TOKEN: TOKEN })).toBeUndefined();
    expect(licenseSignerFromEnv({ LICENSE_SIGNER_URL: "http://u:p@x:1", LICENSE_SIGNER_TOKEN: TOKEN })).toBeUndefined();
    expect(licenseSignerFromEnv({ LICENSE_SIGNER_URL: "firmador:10000", LICENSE_SIGNER_TOKEN: TOKEN })).toBeInstanceOf(HttpLicenseSigner);
  });
});
