import type { QueryClient } from "@tanstack/react-query";

/**
 * Las tarjetas del Inicio usan claves propias: ["dashboard", …] no es prefijo
 * de ["dashboard-day", …], ["dashboard-year", …] ni ["dashboard-breakdown", …]
 * (react-query compara por elemento del arreglo, no por texto).
 */
export const DASHBOARD_QUERY_KEYS = [
  "dashboard",
  "dashboard-day",
  "dashboard-year",
  "dashboard-breakdown",
] as const;

/**
 * Junta las invalidaciones que llegan en ráfaga (varias ventas o ajustes de
 * stock seguidos) y las hace una sola vez por clave tras `waitMs`.
 */
export function coalescedInvalidator(
  client: Pick<QueryClient, "invalidateQueries">,
  waitMs = 400,
) {
  const queued = new Set<string>();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const flush = () => {
    timer = undefined;
    const keys = [...queued];
    queued.clear();
    for (const key of keys) void client.invalidateQueries({ queryKey: [key] });
  };
  return {
    invalidate(keys: readonly string[]) {
      for (const key of keys) queued.add(key);
      if (timer === undefined) timer = setTimeout(flush, waitMs);
    },
    cancel() {
      clearTimeout(timer);
      timer = undefined;
      queued.clear();
    },
  };
}
