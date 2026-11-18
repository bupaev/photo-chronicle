import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    environment: "node",
    include: ["**/*.test.ts"],
    exclude: ["node_modules", "dist", "dist-full", ".dist-e2e", ".dist-e2e-full", ".dist-e2e-shares", "dist-shares", ".chronicle-private", ".gate-dev", ".astro", ".chronicle", ".chronicle-e2e", ".claude"],
  },
  resolve: {
    alias: {
      "@": fileURLToPath(new URL("./src", import.meta.url)),
    },
  },
});
