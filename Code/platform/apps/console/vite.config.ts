import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// The browser only ever talks to the BFF. The platform API key lives in the BFF
// process, never in this bundle.
export default defineConfig({
  plugins: [react()],
  server: {
    port: 5273,
    strictPort: true,
    proxy: { "/api": { target: "http://localhost:8787", changeOrigin: false } },
  },
  build: { outDir: "dist", sourcemap: false },
});
