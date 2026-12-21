import "reflect-metadata";
import { config } from "dotenv";
import { resolve } from "node:path";
import { NestFactory } from "@nestjs/core";
import { DocumentBuilder, SwaggerModule } from "@nestjs/swagger";
import helmet from "helmet";
import cookieParser from "cookie-parser";
import { json as jsonBodyParser } from "express";
import { createAppModule } from "./app";
import { validateSecret } from "./security";
import { corsOrigin } from "./cors-origin";
import { trustedProxies } from "./rate-limit";
import { ApiExceptionFilter } from "./common";
import { captureApiException, initializeApiMonitoring } from "./monitoring";
import { PrismaClient } from "@prisma/client";
import { safelyForcePasswordChangeAtStartup } from "./require-password-change";
import { localLicense, localLicenseHttp, trialUrlFromRenew } from "./local-license";
import { prismaTrialDb } from "./local-trial-db";
import { licenseSignerFromEnv } from "./license-signer";

config({ path: resolve(process.cwd(), "../../.env") });
config();
async function bootstrap() {
  initializeApiMonitoring();
  const production = process.env.NODE_ENV === "production";
  const webOrigin = process.env.WEB_ORIGIN?.trim();
  if (production && !webOrigin)
    throw new Error("WEB_ORIGIN es obligatorio en producción.");
  const secret = validateSecret(process.env.JWT_SECRET, production);
  if (process.env.PRODUCT_TENANCY !== "required") {
    const startupDb = new PrismaClient();
    try {
      await safelyForcePasswordChangeAtStartup(startupDb);
    } finally {
      await startupDb.$disconnect();
    }
  }
  // Nest no registra su parser interno: instalamos exactamente uno. Los
  // limitadores públicos se aplican después de resolver una cuenta real.
  const app = await NestFactory.create(createAppModule(secret, { licenseSigner: licenseSignerFromEnv() }), {
    bodyParser: false,
  });
  // Sólo se cree la X-Forwarded-For que llega desde la red privada (Nginx);
  // ver trustedProxies y deploy/render/nginx.conf.template.
  app.getHttpAdapter().getInstance().set("trust proxy", trustedProxies());
  app.setGlobalPrefix("api");
  app.use(helmet());
  // Ninguna respuesta de la API se guarda en caché salvo que la ruta lo pida:
  // aquí sólo se pone el valor por defecto y la ruta que fija su propio
  // Cache-Control (catálogo público, eventos, descargas) lo reemplaza al
  // responder, porque se escribe después.
  app.use(
    (
      _req: unknown,
      res: { setHeader(n: string, v: string): void },
      next: () => void,
    ) => {
      res.setHeader("Cache-Control", "no-store");
      next();
    },
  );
  // La importación de GV (sólo «*») trae el Excel completo en JSON: su propio
  // límite, por debajo del de Nginx (5 MB). El resto sigue en 100 kb.
  app.use("/api/gv/import", jsonBodyParser({ limit: "4mb" }));
  // Pagos y cierre de caja de GV traen la foto del voucher (máx. 2 MB) en base64.
  app.use(
    [
      "/api/gv/payments",
      "/api/gv/cash/close",
      /^\/api\/gv\/appointments\/[^/]+\/payments$/,
    ],
    jsonBodyParser({ limit: "4mb" }),
  );
  app.use(jsonBodyParser({ limit: "100kb" }));
  app.use(cookieParser());
  const license = localLicense();
  // Prueba de 7 días: segunda copia en la base. Si la base no responde se sigue con el archivo.
  if (license) {
    const identity = license.identity();
    const trialClient = new PrismaClient();
    license.attachTrialDb(
      prismaTrialDb(trialClient, identity.tenantId, identity.installationId),
    );
    // Si la base no responde, el arranque sigue a los 5 s con el archivo (la sincronización horaria reconcilia).
    let timer: NodeJS.Timeout | undefined;
    const timedOut = await Promise.race([
      license.hydrateTrial().then(() => false, () => false),
      new Promise<boolean>((resolve) => {
        timer = setTimeout(() => resolve(true), 5000);
      }),
    ]);
    clearTimeout(timer);
    // Corta la consulta colgada; Prisma reconecta solo en la próxima vuelta.
    if (timedOut) void trialClient.$disconnect().catch(() => undefined);
    process.once("beforeExit", () => void trialClient.$disconnect().catch(() => undefined));
  }
  app.use((req: any, res: any, next: () => void) => {
    const decision = localLicenseHttp(req.method, req.path, license, req.body);
    if (decision.status) {
      res.setHeader("Cache-Control", "no-store");
      res.status(decision.status).json(decision.body);
    }
    else next();
  });
  const renewalUrl = process.env.PRODUCT_LOCAL_LICENSE_RENEW_URL;
  if (license && renewalUrl) {
    const renew = () =>
      // Sin internet o con la central caída NO cambia nada: se conserva la última licencia firmada
      // (una revocada solo existe si el operador la emitió; un fallo de red nunca revoca ni bloquea).
      void license.renew(renewalUrl).catch(() => undefined);
    renew();
    const timer = setInterval(renew, 60 * 60 * 1000);
    timer.unref();
  }
  if (license) {
    // La prueba de 7 días se sincroniza aparte: una instalación nueva aún no tiene URL de renovación.
    const trialUrl = trialUrlFromRenew(renewalUrl);
    const syncTrial = () =>
      void license
        .hydrateTrial()
        .then(() => (trialUrl ? license.registerTrial(trialUrl) : undefined))
        .catch(() => undefined);
    syncTrial();
    const trialTimer = setInterval(syncTrial, 60 * 60 * 1000);
    trialTimer.unref();
  }
  app.enableCors({
    origin: corsOrigin(webOrigin, process.env.NODE_ENV),
    credentials: true,
    // Paginación de GET /alerts y /credit-notes (cursor de la página siguiente).
    exposedHeaders: ["X-Next-Cursor"],
  });
  app.useGlobalFilters(new ApiExceptionFilter());
  if (!production || process.env.ENABLE_SWAGGER === "true") {
    const document = SwaggerModule.createDocument(
      app,
      new DocumentBuilder()
        .setTitle("Norexos")
        .setDescription(
          "API interna · comprobantes no fiscales · RBAC y transacciones",
        )
        .setVersion("0.1.0")
        .addBearerAuth()
        .build(),
    );
    SwaggerModule.setup("api/docs", app, document);
  }
  app.enableShutdownHooks();
  // Producción (Render) y el instalador de Windows necesitan "0.0.0.0" para
  // que el proxy/servicio del sistema alcance la API; no cambiar el default.
  // API_HOST es solo para copias de prueba locales (10-nov, aviso de Claude
  // PC): fijarla a "127.0.0.1" evita que otro equipo de la misma red LAN
  // alcance la copia mientras se hacen pruebas de seguridad.
  await app.listen(
    Number(process.env.PORT || 3001),
    process.env.API_HOST?.trim() || "0.0.0.0",
  );
}
bootstrap().catch((error) => {
  captureApiException(error, "startup");
  console.error(error);
  process.exit(1);
});
