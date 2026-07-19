import { describe, expect, it } from "vitest";
import {
  assertProductsCapabilityForRoles,
  defaultProductsRoleMap,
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
      "products:schema:publish": ["schema-publisher"],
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
        "products:schema:publish",
        roleMap,
      ),
    ).toThrow("Not found");
  });
});
