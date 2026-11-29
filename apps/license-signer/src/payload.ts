/**
 * Validación estricta del payload de licencia v3. El firmador NO firma texto arbitrario: el
 * payload debe ser exactamente lo que produce `licensePayload` del cliente
 * (apps/api/src/local-license.ts) para una licencia de pago único:
 *
 *   ["nexora-local-license", 3, tenantId, deviceHash, installationId, issuedAt, supportUntil,
 *    branches, boxes, users, status]
 *
 * y debe coincidir byte a byte con la serialización canónica (JSON.stringify del arreglo
 * parseado), lo que descarta espacios, escapes alternativos y números como 1.0.
 */
export const MAX_PAYLOAD_BYTES = 1024;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DEVICE_HASH = /^[0-9a-f]{64}$/;
const INSTALLATION_ID = /^[A-Za-z0-9._:-]{1,200}$/;
const ISO_DATE = /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/;
const FUTURE_TOLERANCE_MS = 5 * 60000;
const MAX_SUPPORT_MS = 10 * 365 * 86400000;

export class PayloadError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "PayloadError";
  }
}

const isDate = (value: unknown): value is string =>
  typeof value === "string" &&
  ISO_DATE.test(value) &&
  !Number.isNaN(Date.parse(value)) &&
  new Date(value).toISOString() === value;
const isLimit = (value: unknown): value is number =>
  Number.isInteger(value) && (value as number) >= 1 && (value as number) <= 1000;

/** Lanza PayloadError (mensaje fijo, sin eco del contenido) si el texto no es una licencia v3 canónica. */
export function assertLicensePayload(payload: unknown, now = Date.now()): asserts payload is string {
  if (typeof payload !== "string" || Buffer.byteLength(payload, "utf8") > MAX_PAYLOAD_BYTES)
    throw new PayloadError("Payload ausente o demasiado grande.");
  let parsed: unknown;
  try {
    parsed = JSON.parse(payload);
  } catch {
    throw new PayloadError("El payload no es JSON.");
  }
  if (!Array.isArray(parsed) || parsed.length !== 11)
    throw new PayloadError("El payload no tiene la forma de una licencia v3.");
  const [tag, version, tenantId, deviceHash, installationId, issuedAt, supportUntil, branches, boxes, users, status] = parsed;
  if (
    tag !== "nexora-local-license" ||
    version !== 3 ||
    typeof tenantId !== "string" ||
    !UUID.test(tenantId) ||
    typeof deviceHash !== "string" ||
    !DEVICE_HASH.test(deviceHash) ||
    typeof installationId !== "string" ||
    !INSTALLATION_ID.test(installationId) ||
    !isDate(issuedAt) ||
    !isDate(supportUntil) ||
    !isLimit(branches) ||
    !isLimit(boxes) ||
    !isLimit(users) ||
    (status !== "active" && status !== "revoked")
  )
    throw new PayloadError("Los campos de la licencia no son válidos.");
  const issued = Date.parse(issuedAt);
  const support = Date.parse(supportUntil);
  if (support <= issued || support - issued > MAX_SUPPORT_MS || issued > now + FUTURE_TOLERANCE_MS)
    throw new PayloadError("Las fechas de la licencia no son válidas.");
  if (JSON.stringify(parsed) !== payload) throw new PayloadError("El payload no está en forma canónica.");
}
