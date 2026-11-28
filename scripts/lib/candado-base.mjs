// Candado de la carga de QA (Q7): solo se corre contra una base LOCAL y de PRUEBA.
// Función pura: no conecta, no lee el entorno, no imprime. Devuelve { ok, motivo }.
export const HOSTS_LOCALES = ["localhost", "127.0.0.1", "::1"];
export const BASE_PRUEBA = "fitstore";

/** Oculta la contraseña de una URL para poder mostrarla en un mensaje. */
export function enmascararUrl(url) {
  return String(url ?? "").replace(/:\/\/([^:/@]*):[^@]*@/, "://$1:***@");
}

/** Exige host en {localhost,127.0.0.1,::1} Y nombre de base exactamente «fitstore». */
export function validarUrlBase(url) {
  const texto = String(url ?? "");
  if (!texto) return { ok: false, motivo: "DATABASE_URL vacía" };
  let u;
  try {
    u = new URL(texto);
  } catch {
    return { ok: false, motivo: "DATABASE_URL no es una URL válida" };
  }
  const host = u.hostname.replace(/^\[|\]$/g, "").toLowerCase();
  if (!HOSTS_LOCALES.includes(host))
    return { ok: false, motivo: `host «${host}» no es local (solo ${HOSTS_LOCALES.join(", ")})` };
  const base = decodeURIComponent(u.pathname.replace(/^\//, ""));
  if (base !== BASE_PRUEBA)
    return { ok: false, motivo: `la base debe llamarse «${BASE_PRUEBA}», no «${base}»` };
  return { ok: true, motivo: "" };
}
