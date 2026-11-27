import react from "@vitejs/plugin-react";
import { defineConfig, loadEnv, type Plugin } from "vite";
import { isIndexable, robotsMeta } from "./scripts/seo-lib.mjs";

// Cerrada a buscadores hasta el lanzamiento: VITE_INDEXABLE=1 + VITE_SITE_URL abren <meta robots>.
// robots.txt y sitemap.xml los escribe scripts/generate-seo.mjs al final del build.
function robots(mode: string): Plugin {
  const env = { ...loadEnv(mode, process.cwd(), "VITE_"), ...process.env };
  const indexable = isIndexable(env.VITE_INDEXABLE, env.VITE_SITE_URL);
  return {
    name: "tienda-robots",
    transformIndexHtml: (html) => html.replace("<!--ROBOTS-->", robotsMeta(indexable)),
  };
}

// Vitest propio de la app (el vitest raíz del repo no la incluye).
export default defineConfig(({ mode }) => ({
  plugins: [react(), robots(mode)],
  server: { proxy: { "/api": { target: "http://localhost:3000", changeOrigin: true } } },
  test: { environment: "node", include: ["src/**/*.test.{ts,tsx}", "scripts/**/*.test.mjs"] },
}));
