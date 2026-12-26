import { defineConfig } from "vitest/config";

import { fileURLToPath } from "node:url";

export default defineConfig({
  resolve: {
    alias: {
      "#database": fileURLToPath(new URL("../database", import.meta.url)),
      "#imports": fileURLToPath(new URL("../_tests/stubs/imports.ts", import.meta.url)),
    },
  },
  test: {
    environment: "node",
    include: ["email/server/**/*.spec.ts"],
    globals: true,
  },
});
