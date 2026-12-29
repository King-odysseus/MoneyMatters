import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

// The dev server proxies everything Django owns to :8000 so session
// cookies and CSRF behave exactly as they will in production, where the
// built SPA is served by Django itself.
export default defineConfig({
  plugins: [react(), tailwindcss()],
  // Screen tests run in a pretend browser; see src/screens.test.jsx.
  test: { environment: "jsdom", testTimeout: 15000 },
  server: {
    proxy: {
      "/api": "http://localhost:8000",
      "/static": "http://localhost:8000",
      "/admin": "http://localhost:8000",
      "/assets": "http://localhost:8000",
    },
  },
  build: {
    outDir: "dist",
  },
});