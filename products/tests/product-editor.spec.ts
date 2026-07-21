/** @vitest-environment jsdom */
import { mount } from "@vue/test-utils";
import { describe, expect, it } from "vitest";
import type { ProductTypeDocument } from "../app/types/schema";
import ProductEditor from "../app/components/editor/ProductEditor.vue";

const productType = (
  commerceMode: "simple" | "variant",
): ProductTypeDocument => ({
  _id: "product_type:standard",
  type: "product_type",
  id: "standard",
  name: "Standard",
  slug: "standard",
  commerceMode,
  fragmentIds: [],
  localLayout: { categories: [] },
  resolvedLayout: {
    categories: [{
      id: "details",
      title: "Details",
      description: "",
      sections: [{
        id: "sellable",
        title: "Sellable",
        description: "",
        placements: [{
          id: "placement-size",
          fieldId: "size",
          scope: "sku",
          width: "half",
          visible: true,
        }],
      }],
    }],
  },
  definitions: {
    size: {
      type: "product_field_definition",
      id: "size",
      key: "size",
      label: "Size",
      description: "",
      helpText: "Sellable size",
      rendererId: "core:text",
      valueType: "string",
      cardinality: "one",
      scope: "sku",
      options: [],
      required: false,
      public: true,
      status: "active",
      createdAt: "2026-07-19T18:00:00.000Z",
      updatedAt: "2026-07-19T18:00:00.000Z",
    },
  },
  createdAt: "2026-07-19T18:00:00.000Z",
  updatedAt: "2026-07-19T18:00:00.000Z",
});

const value = (commerceMode: "simple" | "variant") => ({
  id: "bracelet",
  productTypeId: "standard",
  commerceMode,
  name: "Bracelet",
  slug: "bracelet",
  status: "draft" as const,
  categoryIds: [],
  values: {},
  simpleSku:
    commerceMode === "simple"
      ? {
          code: "BRACELET",
          name: "Bracelet",
          status: "active" as const,
          price: 129,
          currency: "RON",
          values: {},
        }
      : undefined,
  skus:
    commerceMode === "variant"
      ? [
          {
            id: "silver",
            code: "BRACELET-SILVER",
            name: "Silver",
            status: "active" as const,
            price: 129,
            currency: "RON",
            isDefault: true,
            values: {},
          },
        ]
      : [],
});

describe("ProductEditor", () => {
  it("renders the managed SKU inline for simple products", () => {
    const wrapper = mount(ProductEditor, {
      props: {
        modelValue: value("simple"),
        productType: productType("simple"),
      },
    });

    expect(wrapper.find('[data-testid="simple-sku-fields"]').exists()).toBe(
      true,
    );
    expect(wrapper.find('[data-testid="variant-sku-editor"]').exists()).toBe(
      false,
    );
    expect(wrapper.find('[data-testid="simple-sku-fields"]').text()).toContain("Size");
  });

  it("renders explicit SKU management for variant products", () => {
    const wrapper = mount(ProductEditor, {
      props: {
        modelValue: value("variant"),
        productType: productType("variant"),
      },
    });

    expect(wrapper.find('[data-testid="variant-sku-editor"]').exists()).toBe(
      true,
    );
    expect(wrapper.text()).toContain("BRACELET-SILVER");
    expect(wrapper.find('[data-testid="variant-sku-editor"]').text()).toContain("Size");
  });

  it("exposes sellable status controls for simple and variant SKUs", () => {
    const simple = mount(ProductEditor, { props: { modelValue: value("simple"), productType: productType("simple") } });
    expect(simple.find('[data-testid="simple-sku-name"]').exists()).toBe(true);
    expect(simple.find('[data-testid="simple-sku-status"]').exists()).toBe(true);

    const variant = mount(ProductEditor, { props: { modelValue: value("variant"), productType: productType("variant") } });
    expect(variant.find('[data-testid="variant-sku-status"]').exists()).toBe(true);
  });
});
