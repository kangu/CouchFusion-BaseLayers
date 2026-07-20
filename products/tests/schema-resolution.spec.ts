import { describe, expect, it } from "vitest";
import type {
  ProductFieldDefinitionDocument,
  ProductFormFragmentDocument,
  ProductFormLayout,
  ProductTypeDocument,
} from "../app/types/schema";
import { resolveProductSchema } from "../app/utils/schema-resolution";

const now = "2026-07-19T00:00:00.000Z";

const field = (
  id: string,
  scope: "product" | "sku" | "both" = "both",
): ProductFieldDefinitionDocument => ({
  _id: `product_field_definition:${id}`,
  type: "product_field_definition",
  id,
  key: id,
  label: id,
  description: "",
  helpText: "",
  rendererId: "core:text",
  valueType: "string",
  cardinality: "one",
  scope,
  options: [],
  required: false,
  public: true,
  status: "active",
  createdAt: now,
  updatedAt: now,
});

const layout = (
  categoryId: string,
  sectionId: string,
  fieldId: string,
  scope: "product" | "sku" = "product",
): ProductFormLayout => ({
  categories: [
    {
      id: categoryId,
      title: categoryId,
      description: "",
      sections: [
        {
          id: sectionId,
          title: sectionId,
          description: "",
          placements: [
            {
              id: `placement-${fieldId}`,
              fieldId,
              scope,
              width: "full",
              visible: true,
            },
          ],
        },
      ],
    },
  ],
});

const fragment: ProductFormFragmentDocument = {
  _id: "product_form_fragment:core",
  type: "product_form_fragment",
  id: "core",
  name: "Core",
  slug: "core",
  status: "active",
  layout: layout("core", "identity", "field-name"),
  createdAt: now,
  updatedAt: now,
};

const type: ProductTypeDocument = {
  _id: "product_type:door",
  type: "product_type",
  id: "door",
  name: "Door",
  slug: "door",
  commerceMode: "variant",
  fragmentIds: [fragment.id],
  localLayout: layout("details", "dimensions", "field-width", "sku"),
  resolvedLayout: { categories: [] },
  definitions: {},
  createdAt: now,
  updatedAt: now,
};

describe("resolveProductSchema", () => {
  it("materializes fragments before local layout into the current contract", () => {
    const result = resolveProductSchema({
      type,
      fragments: [fragment],
      definitions: [field("field-name", "product"), field("field-width", "sku")],
      availableRendererIds: ["core:text"],
    });

    expect(result.resolvedLayout.categories.map((category) => category.id)).toEqual([
      "core",
      "details",
    ]);
    expect(result).toMatchObject({
      resolvedLayout: { categories: expect.any(Array) },
      definitions: {
        "field-name": { id: "field-name" },
        "field-width": { id: "field-width" },
      },
    });
    expect(result.definitions["field-name"]).not.toHaveProperty("_id");
  });

  it("rejects duplicate placements and missing references", () => {
    const duplicateType: ProductTypeDocument = {
      ...type,
      localLayout: layout("details", "identity-local", "field-name"),
    };

    expect(() =>
      resolveProductSchema({
        type: duplicateType,
        fragments: [fragment],
        definitions: [field("field-name")],
        availableRendererIds: ["core:text"],
      }),
    ).toThrow("Field field-name is placed more than once");

    expect(() =>
      resolveProductSchema({
        type: { ...type, fragmentIds: ["missing"] },
        fragments: [fragment],
        definitions: [field("field-name"), field("field-width")],
        availableRendererIds: ["core:text"],
      }),
    ).toThrow("Fragment missing was not found");
  });

  it("rejects invalid placement scope and unavailable renderers", () => {
    expect(() =>
      resolveProductSchema({
        type,
        fragments: [fragment],
        definitions: [field("field-name", "sku"), field("field-width", "sku")],
        availableRendererIds: ["core:text"],
      }),
    ).toThrow("Field field-name cannot be placed on product");

    expect(() =>
      resolveProductSchema({
        type,
        fragments: [fragment],
        definitions: [
          { ...field("field-name", "product"), rendererId: "app:missing" },
          field("field-width", "sku"),
        ],
        availableRendererIds: ["core:text"],
      }),
    ).toThrow("Renderer app:missing is not registered");
  });
});
