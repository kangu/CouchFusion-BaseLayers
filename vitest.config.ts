import { defineConfig } from "vitest/config";
import { fileURLToPath } from "node:url";
import { resolve } from "node:path";
import { loadEnv } from "vite";
import vue from "@vitejs/plugin-vue";

console.log("[vitest] loading config from layers/vitest.config.ts");

const dirname = fileURLToPath(new URL(".", import.meta.url));
const resolveLayerPath = (relativePath: string) =>
  resolve(dirname, relativePath);
const contentRoot = resolveLayerPath("content");
const databaseRoot = resolveLayerPath("database");
const productsRoot = resolveLayerPath("products");
const analyticsRoot = resolveLayerPath("analytics");
const authRoot = resolveLayerPath("auth");
const testStubsRoot = resolveLayerPath("_tests/stubs");

const loadedEnv = loadEnv(process.env.NODE_ENV ?? "test", dirname, "");
for (const [key, value] of Object.entries(loadedEnv)) {
  process.env[key] = value;
}

export default defineConfig({
  root: "./",
  plugins: [vue()],
  test: {
    environment: "node",
    setupFiles: ["./_tests/setup/content.ts"],
    include: ["**/*.spec.ts", "**/*.test.ts"],
    globals: true,
  },
  resolve: {
    alias: [
      { find: /^#imports$/, replacement: `${testStubsRoot}/imports.ts` },
      { find: /^#content\/?$/, replacement: contentRoot },
      { find: /^#content\/(.*)$/, replacement: `${contentRoot}/$1` },
      { find: /^#database\/?$/, replacement: databaseRoot },
      { find: /^#database\/(.*)$/, replacement: `${databaseRoot}/$1` },
      { find: /^#products\/?$/, replacement: productsRoot },
      { find: /^#products\/(.*)$/, replacement: `${productsRoot}/$1` },
      { find: /^#analytics\/?$/, replacement: analyticsRoot },
      { find: /^#analytics\/(.*)$/, replacement: `${analyticsRoot}/$1` },
      { find: /^#auth\/?$/, replacement: authRoot },
      { find: /^#auth\/(.*)$/, replacement: `${authRoot}/$1` },
      { find: /^#imagekit\/(.*)$/, replacement: `${resolveLayerPath("imagekit")}/$1` },
    ],
  },
});
