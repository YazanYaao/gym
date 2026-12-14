import react from "@vitejs/plugin-react";
import { defineConfig } from "vitest/config";
import { fileURLToPath } from "node:url";

export default defineConfig({
  plugins: [react()],
  resolve: {
    tsconfigPaths: true,
    alias: {
      "server-only": fileURLToPath(new URL("./__tests__/support/server-only.ts", import.meta.url)),
    },
  },
  test: {
    environment: "jsdom",
    fileParallelism: false,
    setupFiles: ["./__tests__/support/setup.ts"],
    testTimeout: 15000,
    hookTimeout: 30000,
  },
});
