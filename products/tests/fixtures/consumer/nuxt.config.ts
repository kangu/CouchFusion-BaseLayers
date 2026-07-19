import { fileURLToPath } from "node:url";

export default defineNuxtConfig({
  extends: [
    "../../../../admin_workspace/nuxt.config.ts",
    "../../../../auth/nuxt.config.ts",
    "../../../../orders/nuxt.config.ts",
  ],
  runtimeConfig: {
    dbLoginPrefix: "products-fixture-",
    orders: {
      productsTypeId: "legacy-products-fixture",
    },
  },
  alias: {
    pinia: fileURLToPath(new URL("./node_modules/pinia", import.meta.url)),
    "@iconify/vue": fileURLToPath(
      new URL("./node_modules/@iconify/vue", import.meta.url),
    ),
  },
  compatibilityDate: "2026-07-19",
});
