import { defineConfig } from "vite";

export default defineConfig({
  resolve: {
    alias: {
      "@kapoorlabs/kiara-ts": new URL("../../src/index.ts", import.meta.url).pathname,
      "@kiara": new URL("../../src", import.meta.url).pathname,
    },
  },
  build: {
    outDir: "dist",
    emptyOutDir: true,
    target: "es2022",
  },
});