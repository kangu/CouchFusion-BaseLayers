import { describe, expect, it } from "vitest";
import {
  assertProductsAnyCapabilityForRoles,
  assertProductsCapabilityForRoles,
  defaultProductsRoleMap,
  resolveProductsRoleMap,
  type ProductsCapability,
  type ProductsRoleMap,
} from "../server/utils/capabilities";

describe("products capabilities", () => {
  it("grants every capability to admin by default", () => {
    for (const capability of Object.keys(
      defaultProductsRoleMap,
    ) as ProductsCapability[]) {
      expect(() =>
        assertProductsCapabilityForRoles(["admin"], capability),
      ).not.toThrow();
    }
  });

  it("supports configurable role mappings and hides denied resources", () => {
    const roleMap: ProductsRoleMap = {
      ...defaultProductsRoleMap,
      "products:catalog:edit": ["catalog-editor"],
      "products:types:manage": ["type-manager"],
    };

    expect(() =>
      assertProductsCapabilityForRoles(
        ["catalog-editor"],
        "products:catalog:edit",
        roleMap,
      ),
    ).not.toThrow();
    expect(() =>
      assertProductsCapabilityForRoles(
        ["catalog-editor"],
        "products:types:manage",
        roleMap,
      ),
    ).toThrow("Not found");
  });

  it("allows Product Type and catalog role overrides", () => {
    const resolved = resolveProductsRoleMap({
      "products:catalog:edit": ["catalog-editor"],
      "products:types:manage": ["type-manager"],
    });
    expect(resolved["products:catalog:edit"]).toEqual(["catalog-editor"]);
    expect(resolved["products:types:manage"]).toEqual(["type-manager"]);
  });

  it("exposes Product Type management without form or schema lifecycle permissions", () => {
    expect(defaultProductsRoleMap).toMatchObject({
      "products:types:manage": ["admin"],
    });
    expect(defaultProductsRoleMap).not.toHaveProperty("products:forms:manage");
    expect(defaultProductsRoleMap).not.toHaveProperty("products:schema:edit");
    expect(defaultProductsRoleMap).not.toHaveProperty("products:schema:publish");
    expect(JSON.stringify(defaultProductsRoleMap)).not.toContain("product-forms-manager");
  });

  it("lets catalog editors read current type contracts without managing types", () => {
    const roleMap: ProductsRoleMap = {
      ...defaultProductsRoleMap,
      "products:catalog:edit": ["catalog-editor"],
      "products:types:manage": ["type-manager"],
    };

    expect(() =>
      assertProductsAnyCapabilityForRoles(
        ["catalog-editor"],
        ["products:types:manage", "products:catalog:edit"],
        roleMap,
      ),
    ).not.toThrow();
    expect(() =>
      assertProductsAnyCapabilityForRoles(
        ["viewer"],
        ["products:types:manage", "products:catalog:edit"],
        roleMap,
      ),
    ).toThrow("Not found");
  });
});
