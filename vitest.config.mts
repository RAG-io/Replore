import path from "node:path";
import { configDefaults, defineConfig } from "vitest/config";

export default defineConfig({
  resolve: { alias: { "@": path.resolve(import.meta.dirname, "src") } },
  test: {
    // Playwright specs use @playwright/test, which cannot run under Vitest.
    exclude: [...configDefaults.exclude, "e2e/**"],
  },
});
