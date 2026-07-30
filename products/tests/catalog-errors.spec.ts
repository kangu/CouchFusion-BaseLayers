import { describe, expect, it } from "vitest";
import { ProductValidationError } from "../server/services/catalog-service";
import { normalizeCatalogError } from "../server/utils/catalog-errors";

describe("catalog route errors", () => {
  it("preserves field issues as a stable validation response", () => {
    expect(normalizeCatalogError(new ProductValidationError([{ fieldId: "name", code: "required", message: "Required" } as any])))
      .toMatchObject({ statusCode: 422, data: { issues: [{ fieldId: "name" }] } });
  });
  it("returns actionable document issues when bounded write recovery is exhausted", () => {
    expect(normalizeCatalogError(new Error("CATALOG_WRITE_RECOVERY_REQUIRED: product:x,product_sku:x:a")))
      .toMatchObject({ statusCode: 409, data: { issues: [
        { fieldId: "product:x", message: expect.any(String) },
        { fieldId: "product_sku:x:a", message: expect.any(String) },
      ] } });
  });
  it.each([
    ["PRODUCT_CONFLICT: x", 409], ["SKU_CONFLICT: x", 409], ["PRODUCT_SLUG_CONFLICT: x", 409],
    ["PRODUCT_NOT_FOUND: x", 404], ["PRODUCT_TYPE_NOT_FOUND: x", 404],
    ["COMMERCE_MODE_MISMATCH: x", 409], ["PRODUCT_TYPE_IN_USE: x", 409],
    ["PRODUCT_TYPE_ID_CONFLICT: x", 409],
    ["PRODUCT_TYPE_CONFLICT: x", 409],
    ["PRODUCT_TYPE_SLUG_CONFLICT: x", 409],
    ["COMMERCE_MODE_MIGRATION_REQUIRED: x", 409],
    ["CATEGORY_CONFLICT: x", 409], ["CATEGORY_SLUG_CONFLICT: x", 409],
    ["CATEGORY_NOT_FOUND: x", 404], ["CATEGORY_HAS_PRODUCTS: x", 409],
    ["CATALOG_WRITE_CONFLICT: product:x", 409],
    ["CATALOG_WRITE_RECOVERY_REQUIRED: product:x,product_sku:x:a", 409],
  ])("maps %s to %i", (message, statusCode) => {
    expect(normalizeCatalogError(new Error(message))).toMatchObject({ statusCode });
  });
});
