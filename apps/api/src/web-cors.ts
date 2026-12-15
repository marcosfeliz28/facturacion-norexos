import { corsOptionsFor } from "./cors-origin";
import { storeAccountsEnabled } from "./loyalty";
import { stockAlertsPreflight } from "./stock-alerts";
import { stockAlertConfig } from "./stock-alerts-core";

// CORS de la API (lo instala main.ts). Une las dos funciones públicas de la
// tienda sin tocar el CORS del POS: con las cuentas y STOCK_ALERTS_ENABLED
// apagadas, el comportamiento es idéntico al de antes de existir ambas.
export function installCors(
  app: {
    use: (fn: any) => unknown;
    enableCors: (opts: any) => unknown;
  },
  webOrigin: string | undefined,
  nodeEnv: string | undefined,
) {
  // Preflight del formulario «Avísame cuando llegue» (POST con JSON desde la
  // tienda): lo atiende la lista PUBLIC_CATALOG_ORIGINS, antes del CORS global.
  // Con los avisos apagados no interviene.
  app.use((req: any, res: any, next: any) =>
    stockAlertConfig().enabled ? stockAlertsPreflight(req, res, next) : next(),
  );
  // Cuentas de la tienda: CORS propio solo en /api/public/accounts.
  app.enableCors((req: { originalUrl?: string; url?: string }, done: any) =>
    done(
      null,
      corsOptionsFor(
        req.originalUrl ?? req.url,
        webOrigin,
        nodeEnv,
        process.env.PUBLIC_CATALOG_ORIGINS,
        storeAccountsEnabled(),
      ),
    ),
  );
}
