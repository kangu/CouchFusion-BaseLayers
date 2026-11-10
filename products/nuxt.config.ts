import { fileURLToPath } from "node:url";

// Products layer: a WooCommerce-style product catalog in the admin (no storefront yet).
// The consuming app also extends `database`, `auth` and `admin_workspace`.
export default defineNuxtConfig({
  alias: {
    "#products": fileURLToPath(new URL(".", import.meta.url)),
  },

  runtimeConfig: {
    public: {
      products: {
        // Store-wide settings, as in WooCommerce → Settings → General / Products.
        // Flat keys in cf_env_<app>: NUXT_PUBLIC_PRODUCTS_CURRENCY, …
        currency: "EUR",
        // Number and price format, e.g. "ro-RO" → 119,00 RON.
        locale: "en-GB",
        weightUnit: "kg",
        dimensionUnit: "cm",
        // ImageKit folder for product images (needs the imagekit layer; otherwise paste URLs).
        imageFolder: "products",
      },
    },
  },

  appConfig: {
    adminWorkspace: {
      sections: [
        {
          id: "products",
          title: "Products",
          requiresRoles: ["admin"],
          items: [
            { label: "All products", route: "/admin/products", icon: "mdi:package-variant-closed", requiresRoles: ["admin"] },
            { label: "Add new product", route: "/admin/products/new", icon: "mdi:plus-box-outline", requiresRoles: ["admin"] },
            { label: "Categories", route: "/admin/products/categories", icon: "mdi:file-tree-outline", requiresRoles: ["admin"] },
          ],
        },
      ],
    },
  },
});
