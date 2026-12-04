import path from "node:path";
import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    environment: "node",
    include: ["lib/**/*.test.ts"],
    // PDF/PNG rendering is CPU-heavy; don't flake when the machine is busy
    testTimeout: 30_000,
  },
  resolve: {
    alias: {
      "@": path.resolve(__dirname),
      // "server-only" throws outside Next's server runtime; stub it for tests
      "server-only": path.resolve(__dirname, "lib/utils/server-only-stub.ts"),
    },
  },
});
