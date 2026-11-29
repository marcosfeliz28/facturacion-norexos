import { generateKeyPairSync, sign } from "node:crypto";
import { HttpException } from "@nestjs/common";

/**
 * Firma de licencias (paso 2 de DISENO_SERVIDOR_LICENCIAS.md; decisión 4 de DECISIONES_LICENCIAS_28NOV.md:
 * la clave privada vive en un SERVICIO APARTE que solo firma). Este archivo solo define la interfaz.
 *
 * - La API de la plataforma nunca tiene la privada y nunca la lee del entorno.
 * - El servicio de firma de producción NO está construido aquí: mientras no exista, el proveedor
 *   por defecto (`UnconfiguredLicenseSigner`) falla cerrado con 503 y no emite nada.
 * - `EphemeralTestLicenseSigner` es solo para pruebas: genera un par efímero en memoria, no se
 *   puede construir en producción ni se elige por variable de entorno.
 */
export type LicenseSignature = {
  /** Identificador de la clave que firmó; debe existir como clave de confianza activa. */
  kid: string;
  /** Firma Ed25519 en base64url (86 caracteres) sobre los bytes UTF-8 del payload. */
  signature: string;
};
export interface LicenseSigner {
  sign(payload: string): Promise<LicenseSignature>;
}
export const LICENSE_SIGNER = Symbol("LICENSE_SIGNER");

/** Proveedor por defecto: sin servicio de firma configurado no se emite nada. */
export class UnconfiguredLicenseSigner implements LicenseSigner {
  async sign(): Promise<LicenseSignature> {
    throw new HttpException("El servicio de firma de licencias no está disponible.", 503);
  }
}

/** Solo pruebas. El par vive en memoria; la privada nunca se exporta, se escribe ni se registra. */
export class EphemeralTestLicenseSigner implements LicenseSigner {
  readonly kid: string;
  readonly publicKeyPem: string;
  readonly calls: string[] = [];
  private readonly privateKey;
  constructor(kid = "k-prueba-efimera") {
    if (process.env.NODE_ENV === "production")
      throw new Error("El firmante efímero de pruebas no puede usarse en producción.");
    const pair = generateKeyPairSync("ed25519");
    this.kid = kid;
    this.publicKeyPem = pair.publicKey.export({ type: "spki", format: "pem" }).toString().trim();
    this.privateKey = pair.privateKey;
  }
  async sign(payload: string): Promise<LicenseSignature> {
    this.calls.push(payload);
    return {
      kid: this.kid,
      signature: sign(null, Buffer.from(payload), this.privateKey).toString("base64url"),
    };
  }
  /** Para simular un servicio de firma caído en las pruebas. */
  static failing(message = "servicio de firma caído"): LicenseSigner {
    return {
      async sign() {
        throw new Error(message);
      },
    };
  }
}

/**
 * Cliente del servicio firmador de producción (apps/license-signer). Solo envía el payload y
 * recibe `{kid, signature}`; la verificación contra LICENSE_TRUSTED_PUBLIC_KEYS la sigue haciendo
 * `LicenseIssuer.signChecked` antes de guardar nada. Cualquier fallo lanza un Error simple
 * (nunca HttpException, que `signChecked` reenviaría tal cual): el emisor responde 503 y no emite.
 *
 * Sin reintentos: un reintento tras un tiempo agotado podría firmar dos veces la misma emisión.
 * La firma Ed25519 es determinista, así que repetir la operación desde el panel (misma
 * operationId) es seguro. Mensajes fijos: nunca incluyen el cuerpo de la respuesta ni el token.
 */
export class HttpLicenseSigner implements LicenseSigner {
  private readonly endpoint: string;
  constructor(
    baseUrl: string,
    private readonly token: string,
    private readonly timeoutMs = 10000,
    private readonly fetchImpl: typeof fetch = fetch,
  ) {
    let url: URL;
    try {
      // Render entrega `host:puerto` (fromService hostport) sin esquema: se asume http en la red privada.
      url = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(baseUrl) ? baseUrl : `http://${baseUrl}`);
    } catch {
      throw new Error("LICENSE_SIGNER_URL no es una URL válida.");
    }
    if (!/^https?:$/.test(url.protocol) || url.username || url.password || url.search || url.hash)
      throw new Error("LICENSE_SIGNER_URL debe ser http(s) sin credenciales ni parámetros.");
    this.endpoint = new URL("sign", url.href.endsWith("/") ? url.href : url.href + "/").href;
  }
  async sign(payload: string): Promise<LicenseSignature> {
    let response: Response;
    try {
      response = await this.fetchImpl(this.endpoint, {
        method: "POST",
        redirect: "error",
        headers: { "content-type": "application/json", authorization: `Bearer ${this.token}` },
        body: JSON.stringify({ payload }),
        signal: AbortSignal.timeout(this.timeoutMs),
      });
    } catch {
      throw new Error("El servicio de firma no respondió.");
    }
    if (!response.ok) throw new Error("El servicio de firma rechazó la solicitud.");
    let body: unknown;
    try {
      const text = await response.text();
      if (text.length > 2048) throw new Error("grande");
      body = JSON.parse(text);
    } catch {
      throw new Error("Respuesta ilegible del servicio de firma.");
    }
    const { kid, signature } = (body ?? {}) as Record<string, unknown>;
    if (
      typeof kid !== "string" ||
      !/^[A-Za-z0-9][A-Za-z0-9_.-]{0,63}$/.test(kid) ||
      typeof signature !== "string" ||
      !/^[A-Za-z0-9_-]{86}$/.test(signature)
    )
      throw new Error("Respuesta del servicio de firma con forma inválida.");
    return { kid, signature };
  }
}

/**
 * Elige el firmante por entorno: con LICENSE_SIGNER_URL y LICENSE_SIGNER_TOKEN los dos, el HTTP;
 * con cualquier otra combinación, undefined (la API sigue respondiendo 503 y no emite).
 */
export function licenseSignerFromEnv(env: Record<string, string | undefined> = process.env): LicenseSigner | undefined {
  const url = env.LICENSE_SIGNER_URL?.trim();
  const token = env.LICENSE_SIGNER_TOKEN?.trim();
  if (!url || !token) return undefined;
  try {
    return new HttpLicenseSigner(url, token);
  } catch {
    // Configuración inválida: no tumba la API; la emisión sigue cerrada (503). Sin eco de valores.
    console.error("[licencias] LICENSE_SIGNER_URL inválida: la firma de licencias queda desactivada.");
    return undefined;
  }
}
