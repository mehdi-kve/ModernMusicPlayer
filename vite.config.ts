import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import path from "node:path";

// The entry template is app.html (not index.html) so the production build
// can be copied over the root index.html that Cloudflare Pages serves
// (build command empty, output = repo root) without destroying the template.
export default defineConfig({
  base: "./",
  publicDir: false,
  plugins: [react(), tailwindcss()],
  resolve: { alias: { "@": path.resolve("src") } },
  build: {
    outDir: "dist",
    emptyOutDir: true,
    target: "es2018",
    cssCodeSplit: false,
    rollupOptions: {
      input: path.resolve("app.html"),
      output: { manualChunks: { vendor: ["react", "react-dom"] } },
    },
  },
});
