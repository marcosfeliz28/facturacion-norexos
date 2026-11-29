import { createServerFromEnv } from "./server";

// Solo mensajes fijos: nunca se imprime la semilla, el token ni el payload.
let server;
try {
  server = createServerFromEnv(process.env);
} catch (error) {
  console.error(`[firmador] no arranca: ${error instanceof Error && error.name === "SignerConfigError" ? error.message : "configuración inválida."}`);
  process.exit(1);
}
const port = Number(process.env.PORT ?? 10000);
server.listen(port, "0.0.0.0", () => {
  console.log(`[firmador] escuchando en el puerto ${port}`);
});
const stop = () => server.close(() => process.exit(0));
process.on("SIGTERM", stop);
process.on("SIGINT", stop);
