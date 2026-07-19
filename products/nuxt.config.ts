import { fileURLToPath } from "node:url";

export default defineNuxtConfig({
  extends: ["../database"],

  alias: {
    "#products": fileURLToPath(new URL(".", import.meta.url)),
  },

  imports: {
    dirs: [
      fileURLToPath(new URL("./app/composables", import.meta.url)),
      fileURLToPath(new URL("./app/stores", import.meta.url)),
    ],
  },

  runtimeConfig: {
    products: {
      roleMap: {},
    },
  },

  typescript: {
    strict: true,
  },
});
