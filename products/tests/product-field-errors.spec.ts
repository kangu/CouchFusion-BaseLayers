import { describe, expect, it } from "vitest";
import { normalizeProductFieldSaveError } from "../server/utils/product-field-errors";

describe("product field save errors", () => {
  it("maps stale saves to an actionable HTTP conflict", () => {
    expect(normalizeProductFieldSaveError(
      new Error("PRODUCT_FIELD_DEFINITION_CONFLICT: field-color"),
    )).toMatchObject({
      statusCode: 409,
      statusMessage: "This field changed; reload it before saving",
    });
  });
});
