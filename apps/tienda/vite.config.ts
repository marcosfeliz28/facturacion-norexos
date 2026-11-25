import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

// Vitest propio de la app (el vitest raíz del repo no la incluye).
export default defineConfig({
  plugins: [react()],
  server: { proxy: { "/api": { target: "http://localhost:3000", changeOrigin: true } } },
  test: { environment: "node", include: ["src/**/*.test.{ts,tsx}"] },
});
