export const productsAppConfig = {
  adminWorkspace: {
    layout: "admin-workspace",
    sections: [
      {
        id: "products",
        title: "Products",
        requiresRoles: ["admin"],
        items: [
          {
            label: "Catalog",
            route: "/admin/products",
            icon: "mdi:package-variant-closed",
            requiresRoles: ["admin"],
          },
          {
            label: "Product types",
            route: "/admin/products/types",
            icon: "mdi:form-select",
            requiresRoles: ["admin"],
          },
          {
            label: "Categories",
            route: "/admin/products/categories",
            icon: "mdi:file-tree-outline",
            requiresRoles: ["admin"],
          },
          {
            label: "Migrations",
            route: "/admin/products/migrations",
            icon: "mdi:database-sync-outline",
            requiresRoles: ["admin"],
          },
        ],
      },
    ],
  },
};
