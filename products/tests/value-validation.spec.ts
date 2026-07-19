import { describe, expect, it } from "vitest";
import type { ProductFieldDefinitionDocument } from "../app/types/schema";
import { validateDynamicValues } from "../app/utils/value-validation";

const definition = (
  overrides: Partial<ProductFieldDefinitionDocument> = {},
): ProductFieldDefinitionDocument => ({
  _id: "product_field_definition:field-name",
  type: "product_field_definition",
  id: "field-name",
  key: "name",
  label: "Name",
  description: "",
  helpText: "",
  rendererId: "core:text",
  valueType: "string",
  cardinality: "one",
  scope: "product",
  options: [],
  required: false,
  public: true,
  status: "active",
  createdAt: "2026-07-19T00:00:00.000Z",
  updatedAt: "2026-07-19T00:00:00.000Z",
  ...overrides,
});

describe("validateDynamicValues", () => {
  it("returns field-addressable issues and preserves unknown values", () => {
    const numericField = definition({
      _id: "product_field_definition:field-weight",
      id: "field-weight",
      key: "weight",
      label: "Weight",
      rendererId: "core:number",
      valueType: "number",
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

  it("applies defaults without overwriting explicit values", () => {
    const color = definition({
      id: "field-color",
      key: "color",
      options: [{ label: "Red", value: "red" }],
      defaultValue: "red",
    });

    expect(validateDynamicValues([color], {}, "product").normalizedValues).toEqual({
      "field-color": "red",
    });
    expect(
      validateDynamicValues([color], { "field-color": "blue" }, "product")
        .normalizedValues,
    ).toEqual({});
  });

  it("validates cardinality, options, and placement scope", () => {
    const tags = definition({
      id: "field-tags",
      key: "tags",
      cardinality: "many",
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

  it("validates money and image value shapes", () => {
    const money = definition({
      id: "field-budget",
      key: "budget",
      valueType: "money",
      rendererId: "core:money",
    });
    const image = definition({
      id: "field-image",
      key: "image",
      valueType: "image",
      rendererId: "core:image",
    });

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
});
