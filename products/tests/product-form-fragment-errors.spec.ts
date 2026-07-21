import { describe, expect, it } from "vitest";
import {
  normalizeProductFormFragmentDeleteError,
  normalizeProductFormFragmentSaveError,
} from "../server/utils/product-form-fragment-errors";

describe("product form fragment deletion errors", () => {
  it("maps reference conflicts to an actionable HTTP conflict", () => {
    expect(
      normalizeProductFormFragmentDeleteError(
        new Error("PRODUCT_FORM_FRAGMENT_IN_USE: core"),
      ),
    ).toMatchObject({
      statusCode: 409,
      statusMessage: "Remove this fragment from its product types before deleting it",
    });
  });

  it("maps stale revisions and missing fragments", () => {
    expect(
      normalizeProductFormFragmentDeleteError(
        new Error("PRODUCT_FORM_FRAGMENT_CONFLICT: core"),
      ),
    ).toMatchObject({
      statusCode: 409,
      statusMessage: "This fragment changed; reload it before deleting",
    });
    expect(
      normalizeProductFormFragmentDeleteError(
        new Error("PRODUCT_FORM_FRAGMENT_NOT_FOUND: core"),
      ),
    ).toMatchObject({
      statusCode: 404,
      statusMessage: "Form fragment not found",
    });
  });

  it("preserves unexpected errors", () => {
    const cause = new Error("database unavailable");
    expect(normalizeProductFormFragmentDeleteError(cause)).toBe(cause);
  });

  it("maps stale saves to an actionable HTTP conflict", () => {
    expect(
      normalizeProductFormFragmentSaveError(
        new Error("PRODUCT_FORM_FRAGMENT_CONFLICT: core"),
      ),
    ).toMatchObject({
      statusCode: 409,
      statusMessage: "This fragment changed; reload it before saving",
    });
  });
});
