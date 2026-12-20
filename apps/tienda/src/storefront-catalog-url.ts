/** Opt-in para la única ruta aprobada, sin activar avisos ni cuentas. */
export function storefrontCatalogUrl(raw: string | undefined, dev: boolean): string {
  if (!raw) return "";
  const origin = "https://nexora-pos-web.onrender.com";
  const endpoint = "/api/public/catalog/storefront";
  const url = raw.trim();
  if (url === origin + endpoint) return url;
  // Solo Vite dev local: mocks/QA no habilitan otros orígenes de producción.
  if (dev && url.endsWith(endpoint) && /^http:\/\/(localhost|127\.0\.0\.1):[0-9]+$/.test(url.slice(0, -endpoint.length))) return url;
  return "";
}
