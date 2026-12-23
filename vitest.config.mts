import { defineConfig } from "vitest/config";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.dirname(fileURLToPath(import.meta.url));

export default defineConfig({
  resolve: {
    tsconfigPaths: true,
    alias: {
      // `server-only` throws outside React Server environments; it is a no-op in tests.
      "server-only": path.resolve(root, "tests/helpers/empty.ts"),
    },
  },
  test: {
    environment: "node",
    include: ["tests/unit/**/*.test.ts", "tests/integration/**/*.test.ts"],
    globalSetup: ["tests/helpers/global-setup.ts"],
    setupFiles: ["tests/helpers/setup.ts"],
    testTimeout: 30_000,
    hookTimeout: 600_000,
    fileParallelism: false,
    // The persistent transform cache (on by default in Vitest 5) breaks the second run
    // with "failed to find the runner" for this setup; transforms are cheap here.
    fsModuleCache: false,
  },
});
