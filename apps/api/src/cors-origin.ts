import { storefrontOn } from "./public-catalog-config";
import { parseOrigins } from "./public-catalog-core";
// Origen permitido por CORS. Sin WEB_ORIGIN, el valor por defecto (localhost de
// desarrollo) solo existe en desarrollo: en producción o en pruebas no hay origen
// por defecto y el navegador no recibe permiso cruzado.
export function corsOrigin(
  webOrigin: string | undefined,
  nodeEnv: string | undefined,
): string | false {
  const configured = webOrigin?.trim();
  if (configured) return configured;
  return nodeEnv === undefined || nodeEnv === "development"
    ? "http://localhost:5173"
    : false;
}

// Las rutas públicas de cuentas de la tienda (POST con JSON y Authorization)
// necesitan una respuesta de «preflight» (OPTIONS) para el origen de la tienda,
// no para WEB_ORIGIN. Solo ellas: el resto de la API conserva su CORS de
// siempre. Sin PUBLIC_CATALOG_ORIGINS no hay permiso cruzado, y nunca con
// credenciales (la sesión de la tienda es un Bearer, no una cookie).
// Vitrina (tomado de bf876a9e): política propia, sin el CORS con credenciales
// del POS. Cubre los alias Express (mayúsculas y slash final).
export const PUBLIC_STOREFRONT_PATH =
  /^\/api\/public\/catalog\/storefront\/?(?:\?|$)/i;
export const PUBLIC_ACCOUNTS_PATH = /^\/api\/public\/accounts(?:[/?#]|$)/;
export function corsOptionsFor(
  url: string | undefined,
  webOrigin: string | undefined,
  nodeEnv: string | undefined,
  publicOrigins: string | undefined = process.env.PUBLIC_CATALOG_ORIGINS,
  // Apagadas las cuentas (LOYALTY_ENABLED), sus rutas no existen y el CORS es
  // exactamente el de siempre.
  accountsEnabled = true,
) {
  if (storefrontOn() && PUBLIC_STOREFRONT_PATH.test(url ?? ""))
    return { origin: false };
  if (accountsEnabled && PUBLIC_ACCOUNTS_PATH.test(url ?? ""))
    return {
      origin: parseOrigins(publicOrigins),
      credentials: false,
      methods: ["GET", "POST", "DELETE", "OPTIONS"],
      allowedHeaders: ["Content-Type", "Authorization"],
      maxAge: 600,
    };
  return {
    origin: corsOrigin(webOrigin, nodeEnv),
    credentials: true,
    // Paginación de GET /alerts y /credit-notes (cursor de la página siguiente).
    exposedHeaders: ["X-Next-Cursor"],
  };
}
