import { createHash, timingSafeEqual } from "node:crypto";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { loadSigningKey, SignerConfigError, type SigningKey } from "./key";
import { assertLicensePayload, PayloadError } from "./payload";

export const MIN_TOKEN_LENGTH = 32;
const MAX_BODY_BYTES = 2048;

export type SignerConfig = {
  token: string;
  key: SigningKey;
  /** Firmas por minuto en total (todo llega desde la API). */
  ratePerMinute?: number;
  /** Intentos con token malo por minuto y por dirección antes de responder 429. */
  failedAuthPerMinute?: number;
  /** Para pruebas: reloj y registro. El registro solo recibe líneas ya sin datos sensibles. */
  now?: () => number;
  log?: (line: string) => void;
};

/** Ventana fija de un minuto; suficiente para limitar abuso sin dependencias. */
class Window {
  private start = 0;
  private counts = new Map<string, number>();
  constructor(
    private readonly limit: number,
    private readonly now: () => number,
  ) {}
  /** Cuenta un evento y dice si ya se pasó del límite. */
  hit(key: string): boolean {
    const t = this.now();
    if (t - this.start >= 60000) {
      this.start = t;
      this.counts.clear();
    }
    const next = (this.counts.get(key) ?? 0) + 1;
    this.counts.set(key, next);
    return next > this.limit;
  }
  exceeded(key: string): boolean {
    if (this.now() - this.start >= 60000) return false;
    return (this.counts.get(key) ?? 0) >= this.limit;
  }
}

const digest = (value: string) => createHash("sha256").update(value).digest();

/** Comparación en tiempo constante: se comparan los sha256 (misma longitud) de ambos lados. */
export function tokenMatches(expected: string, header: string | undefined): boolean {
  const match = /^Bearer (\S+)$/.exec(header ?? "");
  const given = digest(match ? match[1] : "");
  const ok = timingSafeEqual(digest(expected), given);
  return ok && match !== null;
}

function send(res: ServerResponse, status: number, body: unknown) {
  const text = JSON.stringify(body);
  res.writeHead(status, {
    "content-type": "application/json; charset=utf-8",
    "content-length": Buffer.byteLength(text),
    "cache-control": "no-store",
    "x-content-type-options": "nosniff",
    connection: "close",
  });
  res.end(text);
}

class BodyTooLarge extends Error {}
function readBody(req: IncomingMessage): Promise<string> {
  return new Promise((resolve, reject) => {
    const declared = Number(req.headers["content-length"] ?? 0);
    if (declared > MAX_BODY_BYTES) return reject(new BodyTooLarge());
    const chunks: Buffer[] = [];
    let size = 0;
    req.on("data", (chunk: Buffer) => {
      size += chunk.length;
      if (size > MAX_BODY_BYTES) {
        reject(new BodyTooLarge());
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
    req.on("error", reject);
  });
}

export function createLicenseSignerServer(config: SignerConfig): Server {
  if (config.token.length < MIN_TOKEN_LENGTH)
    throw new SignerConfigError(`LICENSE_SIGNER_TOKEN debe tener al menos ${MIN_TOKEN_LENGTH} caracteres.`);
  const now = config.now ?? Date.now;
  const log = config.log ?? ((line: string) => console.log(line));
  const signs = new Window(config.ratePerMinute ?? 120, now);
  const failures = new Window(config.failedAuthPerMinute ?? 10, now);
  const { key } = config;
  const publicInfo = { kid: key.kid, publicKeyPem: key.publicKeyPem, fingerprint: key.fingerprint };

  async function handle(req: IncomingMessage, res: ServerResponse): Promise<{ route: string; status: number }> {
    const path = (req.url ?? "").split("?")[0];
    const answer = (route: string, status: number, body: unknown) => {
      send(res, status, body);
      return { route, status };
    };
    if (path === "/health") {
      if (req.method !== "GET") return answer("/health", 405, { error: "Método no permitido." });
      return answer("/health", 200, { ok: true });
    }
    if (path === "/public-key") {
      if (req.method !== "GET") return answer("/public-key", 405, { error: "Método no permitido." });
      return answer("/public-key", 200, publicInfo);
    }
    if (path !== "/sign") return answer("otra", 404, { error: "No encontrado." });
    if (req.method !== "POST") return answer("/sign", 405, { error: "Método no permitido." });

    const address = req.socket.remoteAddress ?? "desconocida";
    if (failures.exceeded(address)) return answer("/sign", 429, { error: "Demasiados intentos." });
    if (!tokenMatches(config.token, req.headers.authorization)) {
      failures.hit(address);
      return answer("/sign", 401, { error: "No autorizado." });
    }
    if (signs.hit("global")) return answer("/sign", 429, { error: "Demasiadas firmas por minuto." });
    if (!/^application\/json(\s*;|$)/i.test(req.headers["content-type"] ?? ""))
      return answer("/sign", 415, { error: "Se esperaba application/json." });

    let body: unknown;
    try {
      body = JSON.parse(await readBody(req));
    } catch (error) {
      if (error instanceof BodyTooLarge) return answer("/sign", 413, { error: "Cuerpo demasiado grande." });
      return answer("/sign", 400, { error: "Cuerpo JSON inválido." });
    }
    if (
      !body ||
      typeof body !== "object" ||
      Array.isArray(body) ||
      Object.keys(body).length !== 1 ||
      !("payload" in body)
    )
      return answer("/sign", 400, { error: "Se esperaba exactamente {payload}." });
    const payload = (body as { payload: unknown }).payload;
    try {
      assertLicensePayload(payload, now());
    } catch (error) {
      if (error instanceof PayloadError) return answer("/sign", 422, { error: error.message });
      throw error;
    }
    return answer("/sign", 200, { kid: key.kid, signature: key.signBytes(payload) });
  }

  return createServer((req, res) => {
    const started = now();
    handle(req, res)
      .then(({ route, status }) => log(`${req.method} ${route} ${status} ${now() - started}ms`))
      .catch(() => {
        // Nunca se registra el detalle del error: podría arrastrar el payload.
        log(`${req.method} error 500 ${now() - started}ms`);
        if (!res.headersSent) send(res, 500, { error: "Error interno." });
      });
  });
}

/** Lee el entorno; sin semilla, kid o token válidos lanza SignerConfigError y no hay servidor. */
export function createServerFromEnv(env: Record<string, string | undefined>, log?: (line: string) => void): Server {
  const token = env.LICENSE_SIGNER_TOKEN ?? "";
  if (!token) throw new SignerConfigError("LICENSE_SIGNER_TOKEN falta.");
  const key = loadSigningKey(env);
  const rate = Number(env.LICENSE_SIGNER_RATE_PER_MINUTE ?? 120);
  if (!Number.isInteger(rate) || rate < 1 || rate > 10000)
    throw new SignerConfigError("LICENSE_SIGNER_RATE_PER_MINUTE debe ser un entero entre 1 y 10000.");
  return createLicenseSignerServer({ token, key, ratePerMinute: rate, log });
}
