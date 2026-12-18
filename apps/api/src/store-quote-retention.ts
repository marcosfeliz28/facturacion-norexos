import { Inject, Injectable } from "@nestjs/common";
import { Database } from "./common";
import {
  loyaltyBranchId,
  loyaltyTenantId,
  storeAccountsEnabled,
  storeQuotesEnabled,
} from "./loyalty";
import { PROPOSED_QUOTE_RETENTION_MONTHS } from "./store-account-core";

// Plazo propuesto y sujeto a revisión legal. Una configuración inválida
// deshabilita el borrado en vez de abreviar el plazo por accidente.
function configuredMonths() {
  const raw = process.env.STORE_QUOTES_RETENTION_MONTHS?.trim();
  if (!raw) return PROPOSED_QUOTE_RETENTION_MONTHS;
  return /^[1-9]\d{0,3}$/.test(raw) ? Number(raw) : null;
}
export const quoteRetentionMonths = () =>
  configuredMonths() ?? PROPOSED_QUOTE_RETENTION_MONTHS;
export const quoteRetentionEnabled = () =>
  ["true", "1", "on"].includes(
    (process.env.STORE_QUOTES_RETENTION_ENABLED ?? "").trim().toLowerCase(),
  ) && configuredMonths() !== null;

function cutoffAt(now: Date, months: number) {
  const cutoff = new Date(now);
  cutoff.setUTCMonth(cutoff.getUTCMonth() - months, 1);
  const last = new Date(cutoff);
  last.setUTCMonth(last.getUTCMonth() + 1, 0);
  cutoff.setUTCDate(Math.min(now.getUTCDate(), last.getUTCDate()));
  return cutoff;
}

export async function runQuoteRetention(db: Database, now = new Date()) {
  if (!quoteRetentionEnabled()) return 0;
  const branchId = loyaltyBranchId(),
    tenantId = loyaltyTenantId();
  const cutoff = cutoffAt(now, quoteRetentionMonths());
  const batch = 100;
  let total = 0;
  for (let n = 0; n < 200 && quoteRetentionEnabled(); n++) {
    const deleted = await db.$transaction(async (tx) => {
      // Bloquear solo el lote elegido. Dos instancias no pueden contar el
      // mismo borrado. Las líneas dependen de su cotización por CASCADE.
      const count = await tx.$executeRaw`
        DELETE FROM "StoreQuote" WHERE id IN (
          SELECT id FROM "StoreQuote"
          WHERE "tenantId"=${tenantId} AND "branchId"=${branchId}
          AND "createdAt"<${cutoff}
          ORDER BY "createdAt",id LIMIT ${batch} FOR UPDATE SKIP LOCKED
        )`;
      if (count)
        await tx.auditLog.create({
          data: {
            userId: "system",
            branchId,
            action: "store_quote_retention",
            entity: "store_quote",
            entityId: "retention",
            after: { deleted: count },
          },
        });
      return count;
    });
    total += deleted;
    if (deleted < batch) break;
  }
  return total;
}

@Injectable()
export class StoreQuoteRetentionWorker {
  private timer?: ReturnType<typeof setInterval>;
  private first?: ReturnType<typeof setTimeout>;
  constructor(@Inject(Database) private db: Database) {}
  onModuleInit() {
    if (
      storeAccountsEnabled() ||
      storeQuotesEnabled() ||
      quoteRetentionEnabled()
    )
      loyaltyBranchId();
    if (!quoteRetentionEnabled()) return;
    const run = () =>
      void runQuoteRetention(this.db).catch(() => {
        console.warn("[cotizaciones] No se pudo completar la retención.");
      });
    this.timer = setInterval(run, 24 * 60 * 60 * 1000);
    this.timer.unref();
    this.first = setTimeout(run, 30_000);
    this.first.unref();
  }
  onModuleDestroy() {
    if (this.timer) clearInterval(this.timer);
    if (this.first) clearTimeout(this.first);
  }
}
