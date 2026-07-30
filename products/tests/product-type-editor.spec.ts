import { describe, expect, it } from "vitest";
import {
  createProductTypeDraft,
  slugifyProductTypeName,
} from "../app/utils/product-type-editor";

describe("product type editor utilities", () => {
  it("generates a stable URL slug from a product type name", () => {
    expect(slugifyProductTypeName("  Café Table / Large  ")).toBe(
      "cafe-table-large",
    );
  });

  it("creates a local embedded-form type with no CouchDB revision", () => {
    const draft = createProductTypeDraft("opaque-type-id", 2);

    expect(draft).toMatchObject({
      _id: "product_type:opaque-type-id",
      id: "opaque-type-id",
      name: "Product type 2",
      slug: "product-type-2",
      commerceMode: "simple",
      form: { sections: [] },
    });
    expect(draft._rev).toBeUndefined();
    expect(draft).not.toHaveProperty("fragmentIds");
    expect(draft).not.toHaveProperty("resolvedLayout");
    expect(draft).not.toHaveProperty("definitions");
  });
});
