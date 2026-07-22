import { fileURLToPath } from "node:url";
import { productsAppConfig } from "./app/utils/admin-config";
import {
  applyProductsAdminLayout,
  type ProductsNuxtPage,
} from "./utils/register-admin-layout";

export default defineNuxtConfig({
  extends: ["../database"],

  alias: {
    "#products": fileURLToPath(new URL(".", import.meta.url)),
  },

  css: [
    fileURLToPath(
      new URL("./app/assets/css/products-admin.css", import.meta.url),
    ),
  ],

  imports: {
    dirs: [
      fileURLToPath(new URL("./app/composables", import.meta.url)),
      fileURLToPath(new URL("./app/stores", import.meta.url)),
    ],
  },

  appConfig: productsAppConfig,

  hooks: {
    "pages:extend": (pages) => {
      applyProductsAdminLayout(
        pages as ProductsNuxtPage[],
        productsAppConfig.adminWorkspace.layout,
      );
    },
  },

  runtimeConfig: {
    products: {
      roleMap: {},
      rendererIds: [],
    },
  },

  typescript: {
    strict: true,
  },
});
