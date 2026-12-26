import { fileURLToPath } from "node:url";

// Products layer: a WooCommerce-style product catalog and orders in the admin (no storefront yet).
// The consuming app also extends `database`, `auth` and `admin_workspace`.
export default defineNuxtConfig({
  modules: [fileURLToPath(new URL("../database/register-http.ts", import.meta.url))],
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
        orderInvoicePath: "",
        orderInvoiceApi: "",
      },
    },
  },

  appConfig: {
    adminWorkspace: {
      // Sidebar group "Shop": Products and Orders, each one link with its pages as tabs; the
      // "Add …" pages show as a coloured button at the end of the tab bar (tab: "action").
      sections: [
        {
          id: "products",
          title: "Products",
          group: "Shop",
          fold: true,
          requiresRoles: ["admin"],
          items: [
            { label: "All products", route: "/admin/products", icon: "mdi:package-variant-closed", requiresRoles: ["admin"] },
            { label: "Add new product", route: "/admin/products/new", icon: "mdi:plus", tab: "action", requiresRoles: ["admin"] },
            { label: "Categories", route: "/admin/products/categories", icon: "mdi:file-tree-outline", requiresRoles: ["admin"] },
          ],
        },
        {
          id: "products-orders",
          title: "Orders",
          group: "Shop",
          fold: true,
          requiresRoles: ["admin"],
          items: [
            { label: "All orders", route: "/admin/products/orders", icon: "mdi:receipt-text-outline", requiresRoles: ["admin"] },
            { label: "Add order", route: "/admin/products/orders/new", icon: "mdi:plus", tab: "action", requiresRoles: ["admin"] },
          ],
        },
      ],
    },
  },
});
