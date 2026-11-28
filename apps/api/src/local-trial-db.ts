import type { PrismaClient } from "@prisma/client";
import type { TrialDb } from "./local-license";

/**
 * Copia en la base del inicio de la prueba de 7 días (tabla "LocalTrialStart"). La otra copia
 * es el archivo trial.json fuera de la base. Se usa el cliente de dueño: el rol de empresa
 * sólo puede leer esta tabla, así que ninguna usuaria puede reiniciar su propia prueba.
 * Guarda siempre la fecha MÁS ANTIGUA (el UPSERT sólo la adelanta, nunca la atrasa).
 */
export function prismaTrialDb(
  db: Pick<PrismaClient, "$queryRaw" | "$executeRaw">,
  tenantId: string,
  installationId: string,
): TrialDb {
  return {
    async read() {
      const rows = await db.$queryRaw<{ startedAt: Date }[]>`
        SELECT "startedAt" FROM "LocalTrialStart" WHERE "tenantId" = ${tenantId}::uuid`;
      return rows[0]?.startedAt?.getTime();
    },
    async write(startedAt: number) {
      await db.$executeRaw`
        INSERT INTO "LocalTrialStart" ("tenantId", "installationId", "startedAt")
        VALUES (${tenantId}::uuid, ${installationId}, ${new Date(startedAt)})
        ON CONFLICT ("tenantId") DO UPDATE
          SET "startedAt" = LEAST("LocalTrialStart"."startedAt", EXCLUDED."startedAt")`;
    },
  };
}
