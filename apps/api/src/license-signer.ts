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
