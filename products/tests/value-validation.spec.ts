import { describe, expect, it } from "vitest";
import { validateDynamicValues } from "../app/utils/value-validation";
import { embeddedField } from "./fixtures/product-type";

describe("validateDynamicValues", () => {
  it("returns field-addressable issues and preserves unknown values", () => {
    const numericField = embeddedField("field-weight", "number", {
      key: "weight",
      label: "Weight",
      required: true,
    });

    const result = validateDynamicValues(
      [numericField],
      {
        [numericField.id]: "abc",
        retiredField: "keep me",
      },
      "product",
    );

    expect(result.valid).toBe(false);
    expect(result.issues).toEqual([
      expect.objectContaining({
        fieldId: numericField.id,
        code: "INVALID_FIELD_VALUE",
      }),
    ]);
    expect(result.unknownValues).toEqual({ retiredField: "keep me" });
  });

  it("validates derived cardinality, options, and embedded scope", () => {
    const tags = embeddedField("field-tags", "multiselect", {
      key: "tags",
      scope: "sku",
      options: [
        { label: "Indoor", value: "indoor" },
        { label: "Outdoor", value: "outdoor" },
      ],
    });

    const wrongScope = validateDynamicValues(
      [tags],
      { "field-tags": ["indoor"] },
      "product",
    );
    expect(wrongScope.issues[0]?.code).toBe("INVALID_SCOPE");

    const invalidOption = validateDynamicValues(
      [tags],
      { "field-tags": ["unknown"] },
      "sku",
    );
    expect(invalidOption.issues[0]?.code).toBe("INVALID_OPTION");

    const valid = validateDynamicValues(
      [tags],
      { "field-tags": ["indoor", "outdoor"] },
      "sku",
    );
    expect(valid).toMatchObject({
      valid: true,
      normalizedValues: { "field-tags": ["indoor", "outdoor"] },
    });
  });

  it("validates money and image value shapes from core field types", () => {
    const money = embeddedField("field-budget", "money");
    const image = embeddedField("field-image", "image");

    const result = validateDynamicValues(
      [money, image],
      {
        "field-budget": { amount: 45, currency: "RON" },
        "field-image": { url: "/products/image.jpg", transforms: ["w-800"] },
      },
      "product",
    );

    expect(result.valid).toBe(true);
    expect(result.normalizedValues).toEqual({
      "field-budget": { amount: 45, currency: "RON" },
      "field-image": { url: "/products/image.jpg", transforms: ["w-800"] },
    });
  });

  it("preserves valid unknown values alongside normalized embedded fields", () => {
    const result = validateDynamicValues(
      [embeddedField("name", "text", { required: true })],
      { name: "Chair", legacy: "keep" },
      "product",
    );

    expect(result).toMatchObject({
      valid: true,
      normalizedValues: { name: "Chair" },
      unknownValues: { legacy: "keep" },
    });
  });
});
