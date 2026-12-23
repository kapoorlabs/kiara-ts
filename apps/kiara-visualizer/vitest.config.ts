import { defineConfig } from "vitest/config";

export default defineConfig({
  root: new URL(".", import.meta.url).pathname,
  resolve: {
    alias: {
      "@kapoorlabs/kiara-ts": new URL("../../src/index.ts", import.meta.url).pathname,
      "@kiara": new URL("../../src", import.meta.url).pathname,
    },
  },
  test: {
    environment: "node",
    include: ["src/**/*.test.ts"],
  },
});