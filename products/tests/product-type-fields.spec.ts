import { describe, expect, it } from "vitest";
import type {
  ProductTypeField,
  ProductTypeForm,
} from "../app/types/schema";
import {
  assertValidProductTypeForm,
  createProductTypeField,
  fieldsForProductScope,
  flattenProductTypeFields,
  productCoreFieldMetadata,
  resolveProductTypeField,
  slugifyProductFieldLabel,
} from "../app/utils/product-type-fields";

const form = (fields: ProductTypeField[]): ProductTypeForm => ({
  sections: [
    {
      id: "identity",
      title: "Identity",
      description: "",
      fields,
    },
  ],
});

describe("embedded Product Type fields", () => {
  it("derives runtime metadata from every bundled core type", () => {
    expect(productCoreFieldMetadata).toEqual({
      text: {
        label: "Text",
        rendererId: "core:text",
        valueType: "string",
        cardinality: "one",
      },
      textarea: {
        label: "Textarea",
        rendererId: "core:textarea",
        valueType: "string",
        cardinality: "one",
      },
      number: {
        label: "Number",
        rendererId: "core:number",
        valueType: "number",
        cardinality: "one",
      },
      boolean: {
        label: "Boolean",
        rendererId: "core:boolean",
        valueType: "boolean",
        cardinality: "one",
      },
      select: {
        label: "Select",
        rendererId: "core:select",
        valueType: "string",
        cardinality: "one",
      },
      multiselect: {
        label: "Multi-select",
        rendererId: "core:multiselect",
        valueType: "string",
        cardinality: "many",
      },
      money: {
        label: "Money",
        rendererId: "core:money",
        valueType: "money",
        cardinality: "one",
      },
      image: {
        label: "Image",
        rendererId: "core:image",
        valueType: "image",
        cardinality: "one",
      },
      sku: {
        label: "SKU",
        rendererId: "core:sku",
        valueType: "string",
        cardinality: "one",
      },
    });
  });

  it("creates deterministic fields and forces SKU scope", () => {
    expect(createProductTypeField("text", 2)).toMatchObject({
      id: "field-2",
      key: "text_2",
      label: "Text 2",
      fieldType: "text",
      scope: "product",
      width: "full",
      visible: true,
      options: [],
    });
    expect(createProductTypeField("sku", 3).scope).toBe("sku");
    expect(slugifyProductFieldLabel("  Product Size  ")).toBe("product_size");
  });

  it("flattens, scopes, and resolves embedded fields", () => {
    const product = {
      ...createProductTypeField("text", 1),
      id: "name",
      key: "name",
    };
    const sku = {
      ...createProductTypeField("sku", 2),
      id: "code",
      key: "code",
    };
    const hidden = {
      ...createProductTypeField("boolean", 3),
      id: "hidden",
      visible: false,
    };

    expect(
      flattenProductTypeFields(form([product, sku, hidden])).map(
        (field) => field.id,
      ),
    ).toEqual(["name", "code", "hidden"]);
    expect(
      fieldsForProductScope(form([product, sku, hidden]), "product").map(
        (field) => field.id,
      ),
    ).toEqual(["name"]);
    expect(resolveProductTypeField(sku)).toMatchObject({
      label: "SKU 2",
      rendererId: "core:sku",
      valueType: "string",
      cardinality: "one",
    });
  });

  it("rejects duplicate field IDs and keys", () => {
    const first = {
      ...createProductTypeField("text", 1),
      id: "same",
      key: "same",
    };
    const duplicate = {
      ...createProductTypeField("text", 2),
      id: "same",
      key: "same",
    };

    expect(() => assertValidProductTypeForm(form([first, duplicate]))).toThrow(
      "INVALID_PRODUCT_TYPE_FORM: duplicate field id same",
    );
  });

  it("requires unique direct section IDs", () => {
    expect(() =>
      assertValidProductTypeForm({
        sections: [
          { id: "details", title: "Details", description: "", fields: [] },
          { id: "details", title: "More", description: "", fields: [] },
        ],
      }),
    ).toThrow("INVALID_PRODUCT_TYPE_FORM: duplicate section id details");
  });

  it("rejects invalid SKU scope and field options", () => {
    expect(() =>
      assertValidProductTypeForm(
        form([{ ...createProductTypeField("sku", 1), scope: "product" }]),
      ),
    ).toThrow("INVALID_PRODUCT_TYPE_FORM: SKU fields must use sku scope");

    expect(() =>
      assertValidProductTypeForm(
        form([
          {
            ...createProductTypeField("text", 1),
            options: [{ label: "Wrong", value: "wrong" }],
          },
        ]),
      ),
    ).toThrow("INVALID_PRODUCT_TYPE_FORM: text fields cannot define options");
  });
});
