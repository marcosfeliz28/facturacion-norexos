// Tiempos de espera de las pruebas. En el runner propio (la PC de Marcos, compartida
// con otros jobs de CI) las pruebas con PostgreSQL embebido y migraciones pasan de 30 s
// sin que sea un fallo de código (28 y 29-nov: api.test.ts, calidad-dinero-api,
// mcp-readonly). GitHub pone RUNNER_ENVIRONMENT=self-hosted solo allí; en los runners
// alojados y en local los tiempos no cambian. No se quita ninguna comprobación.
export function tiempos(env: Record<string, string | undefined> = process.env) {
  const propio = env.RUNNER_ENVIRONMENT === "self-hosted";
  return {
    testTimeout: propio ? 120_000 : 30_000,
    hookTimeout: propio ? 180_000 : 60_000,
  };
}
