/**
 * VITE CONFIG
 *
 * Vite = the dev server + build tool. In development it serves our source files
 * almost instantly and updates the page as you save ("hot module replacement").
 * `vite build` bundles everything into small static files in dist/ that any
 * static host (Vercel, Netlify) can serve.
 *
 * DEV PROXY: the browser calls /api/... on the SAME origin as the page
 * (localhost:5173), and Vite forwards it to the gateway on :4000. Same origin =
 * no CORS involved in development. In production the app calls the deployed
 * gateway URL from VITE_API_URL instead (see src/api/client.ts).
 */

import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    port: 5173,
    strictPort: true, // the gateway's CORS_ORIGIN expects exactly this port
    proxy: {
      // API_PROXY_TARGET lets you point the dev server at another gateway port.
      "/api": {
        target: process.env.API_PROXY_TARGET ?? "http://localhost:4000",
        changeOrigin: true,
      },
    },
  },
});
