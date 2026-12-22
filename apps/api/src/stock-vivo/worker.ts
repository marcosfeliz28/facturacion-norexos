// N1-035: arranque del lector. Con la bandera apagada (por defecto) no se
// importa el lector, no se abre conexión ni se crea ningún temporizador. No
// registra rutas: el POS y la ruta pública no cambian.
import {
  Injectable,
  type OnApplicationBootstrap,
  type OnModuleDestroy,
} from "@nestjs/common";
import { databaseUrlWithPool } from "../database-pool";
import {
  configInvalida,
  configStockVivo,
  type ConfigStockVivo,
} from "./nucleo";

export type Parar = () => Promise<void>;
type Crear = (
  cfg: ConfigStockVivo,
  env: Record<string, string | undefined>,
) => Promise<Parar>;

/** URL de la conexión dedicada: la misma base, una sola conexión. */
export const urlDedicada = (url: string | undefined) =>
  databaseUrlWithPool(
    url
      ?.replace(/([?&])connection_limit=[^&#]*&?/, "$1")
      .replace(/[?&](#|$)/, "$1"),
    { NEXORA_DB_CONNECTION_LIMIT: "1" },
  );

const crearReal: Crear = async (cfg, env) => {
  const { PrismaClient } = await import("@prisma/client");
  const { LectorStockVivo } = await import("./lector");
  const db = new PrismaClient({
    datasources: { db: { url: urlDedicada(env.DATABASE_URL) } },
  });
  const lector = new LectorStockVivo(db, cfg);
  lector.iniciar();
  return async () => {
    await lector.detener();
    await db.$disconnect();
  };
};

export async function arrancarStockVivo(
  env: Record<string, string | undefined> = process.env,
  crear: Crear = crearReal,
): Promise<Parar | undefined> {
  const cfg = configStockVivo(env);
  if (!cfg.enabled) return undefined;
  const motivo = configInvalida(cfg);
  if (motivo) {
    console.warn(`[stock-vivo] no se inicia: ${motivo}`);
    return undefined;
  }
  try {
    return await crear(cfg, env);
  } catch (e) {
    const x = e as { name?: unknown; code?: unknown } | null;
    console.warn(
      `[stock-vivo] no se pudo iniciar: name=${String(x?.name ?? "?").slice(0, 60)} code=${String(x?.code ?? "-").slice(0, 30)}`,
    );
    return undefined;
  }
}

@Injectable()
export class StockVivoWorker
  implements OnApplicationBootstrap, OnModuleDestroy
{
  private parar?: Parar;
  async onApplicationBootstrap() {
    this.parar = await arrancarStockVivo();
  }
  async onModuleDestroy() {
    await this.parar?.();
  }
}
