import { describe, expect, it } from "vitest";
import { productsAppConfig } from "../app/utils/admin-config";
import { applyProductsAdminLayout } from "../utils/register-admin-layout";

describe("products admin workspace integration", () => {
  it("registers a role-aware Products navigation section", () => {
    const section = productsAppConfig.adminWorkspace.sections[0];

    expect(section).toMatchObject({
      id: "products",
      title: "Products",
      requiresRoles: ["admin", "product-forms-manager"],
    });
    expect(section.items.map((item) => item.route)).toEqual([
      "/admin/products",
      "/admin/products/types",
      "/admin/products/fragments",
      "/admin/products/fields",
      "/admin/products/categories",
      "/admin/products/migrations",
    ]);
    expect(section.items.every((item) => item.requiresRoles?.includes("admin"))).toBe(true);
    expect(section.items.find((item) => item.route === "/admin/products/fields")?.requiresRoles)
      .toContain("product-forms-manager");
    expect(section.items.find((item) => item.route === "/admin/products/fragments")?.requiresRoles)
      .toContain("product-forms-manager");
  });

  it("applies the configured workspace layout only to products admin pages", () => {
    const pages = [
      { path: "/admin/products", file: "/layer/app/pages/admin/products/index.vue" },
      { path: "/admin/orders", file: "/layer/app/pages/admin/orders/index.vue" },
    ];

    applyProductsAdminLayout(pages, "catalog-studio");

    expect(pages[0]).toMatchObject({ meta: { layout: "catalog-studio" } });
    expect(pages[1]).not.toHaveProperty("meta.layout");
  });
});
