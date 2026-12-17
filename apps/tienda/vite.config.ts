import react from "@vitejs/plugin-react";
import { defineConfig, loadEnv, type Plugin } from "vite";
import { isIndexable, robotsMeta, robotsTxt, sitemapXml } from "./scripts/robots";

// Cerrada a buscadores hasta el lanzamiento: VITE_INDEXABLE=1 invierte robots.txt y <meta robots>.
function robots(mode: string): Plugin {
  const env = { ...loadEnv(mode, process.cwd(), "VITE_"), ...process.env };
  const indexable = isIndexable(env.VITE_INDEXABLE);
  return {
    name: "tienda-robots",
    transformIndexHtml: (html) => html.replace("<!--ROBOTS-->", robotsMeta(indexable)),
    generateBundle() {
      this.emitFile({ type: "asset", fileName: "robots.txt", source: robotsTxt(indexable, env.VITE_SITE_URL) });
      this.emitFile({ type: "asset", fileName: "sitemap.xml", source: sitemapXml(env.VITE_SITE_URL) });
    },
  };
}

// Vitest propio de la app (el vitest raíz del repo no la incluye).
export default defineConfig(({ mode }) => ({
  plugins: [react(), robots(mode)],
  server: { proxy: { "/api": { target: "http://localhost:3000", changeOrigin: true } } },
  test: { environment: "node", include: ["src/**/*.test.{ts,tsx}", "scripts/**/*.test.mjs"] },
}));
