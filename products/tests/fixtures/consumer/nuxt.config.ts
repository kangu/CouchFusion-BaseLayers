export default defineNuxtConfig({
  extends: [
    "../../../../admin_workspace/nuxt.config.ts",
    "../../../../auth/nuxt.config.ts",
    "../../../nuxt.config.ts",
  ],
  runtimeConfig: {
    dbLoginPrefix: "products-fixture-",
  },
  compatibilityDate: "2026-07-19",
});
