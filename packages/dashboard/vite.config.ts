import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

/**
 * devperch dashboard (ARCHITECTURE.md §10).
 *
 * The app talks to the devperch CLI's tiny JSON API — `GET /api/state` and
 * `POST /api/replay` — which wraps the inspect-proxy ring buffer (§5, §10).
 *
 * In production the built app is served by the CLI's dashboard server on
 * :4040, so `/api/*` is same-origin and no proxy is needed. During local UI
 * development (`vite` on :4040) we proxy `/api` to a running `devperch dev`
 * dashboard server; override its origin with DEVPERCH_API_ORIGIN when the CLI
 * dashboard is bound to a non-default port.
 */
const apiOrigin = process.env.DEVPERCH_API_ORIGIN ?? "http://127.0.0.1:4040";

export default defineConfig({
  plugins: [react()],
  server: {
    port: 4040,
    strictPort: true,
    proxy: {
      "/api": { target: apiOrigin, changeOrigin: true },
    },
  },
  build: {
    outDir: "dist",
    emptyOutDir: true,
  },
});
