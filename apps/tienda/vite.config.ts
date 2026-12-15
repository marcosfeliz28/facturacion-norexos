import react from "@vitejs/plugin-react";
import { defineConfig, loadEnv, type Plugin } from "vite";
import { isIndexable, robotsMeta, robotsTxt } from "./scripts/robots";

// Solo la tienda pública anuncia el sitemap canónico.
function robots(mode: string): Plugin {
  const env = { ...loadEnv(mode, process.cwd(), "VITE_"), ...process.env };
  const indexable = isIndexable(env.VITE_INDEXABLE, env.RENDER_SERVICE_NAME, env.IS_PULL_REQUEST);
  return {
    name: "tienda-robots",
    transformIndexHtml: (html) => html.replace("<!--ROBOTS-->", robotsMeta(indexable)),
    generateBundle() {
      this.emitFile({ type: "asset", fileName: "robots.txt", source: robotsTxt(indexable, "https://macgen.store") });
    },
  };
}

// Vitest propio de la app (el vitest raíz del repo no la incluye).
export default defineConfig(({ mode }) => ({
  plugins: [react(), robots(mode)],
  server: { proxy: { "/api": { target: "http://localhost:3000", changeOrigin: true } } },
  test: { environment: "node", include: ["src/**/*.test.{ts,tsx}", "scripts/**/*.test.mjs"] },
}));
