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

  it("keeps form-manager roles canonical while allowing other role overrides", () => {
    const resolved = resolveProductsRoleMap({
      "products:forms:manage": ["custom-forms"],
      "products:catalog:edit": ["catalog-editor"],
    } as any);
    expect(resolved["products:forms:manage"]).toEqual(["admin", "product-forms-manager"]);
    expect(resolved["products:catalog:edit"]).toEqual(["catalog-editor"]);
  });

  it("exposes form and type management without schema lifecycle permissions", () => {
    expect(defaultProductsRoleMap).toMatchObject({
      "products:forms:manage": ["admin", "product-forms-manager"],
      "products:types:manage": ["admin"],
    });
    expect(defaultProductsRoleMap).not.toHaveProperty("products:schema:edit");
    expect(defaultProductsRoleMap).not.toHaveProperty("products:schema:publish");
  });

  it("grants the canonical forms-only role only form authoring access", () => {
    expect(() => assertProductsCapabilityForRoles(["product-forms-manager"], "products:forms:manage")).not.toThrow();
    expect(() => assertProductsCapabilityForRoles(["product-forms-manager"], "products:catalog:edit")).toThrow("Not found");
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
