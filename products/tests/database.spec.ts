import { describe, expect, it } from "vitest";
import { resolveProductsDatabaseName } from "../server/utils/database";
import { productsDesignDocument } from "../utils/design-documents";

describe("products database foundation", () => {
  it("resolves the per-app database name", () => {
    expect(resolveProductsDatabaseName("ks-")).toBe("ks--products");
  });

  it("rejects a missing prefix", () => {
    expect(() => resolveProductsDatabaseName("")).toThrow(
      "dbLoginPrefix missing",
    );
  });

  it("defines every foundation query view", () => {
    expect(Object.keys(productsDesignDocument.views)).toEqual(
      expect.arrayContaining([
        "products_by_status",
        "products_by_status_and_type",
        "products_by_type",
        "products_by_slug",
        "products_by_legacy_alias",
        "products_by_category",
        "products_by_updated_at",
        "skus_by_product",
        "skus_by_code",
        "skus_by_status",
        "categories_by_parent",
        "product_types_by_updated_at",
        "product_types_by_slug",
        "migrations_by_state",
        "reservations_by_state_and_expiry",
      ]),
    );
    expect(productsDesignDocument.views).not.toHaveProperty(
      "schema_versions_by_product_type",
    );
    expect(
      productsDesignDocument.views.product_types_by_updated_at?.map,
    ).toContain("doc.form.sections");
    expect(
      productsDesignDocument.views.product_types_by_updated_at?.map,
    ).not.toContain("doc.form.categories");
  });
});
