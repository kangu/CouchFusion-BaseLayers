/** @vitest-environment jsdom */
import { mount } from "@vue/test-utils";
import { describe, expect, it } from "vitest";
import type { ProductSchemaVersionDocument } from "../app/types/schema";
import ProductEditor from "../app/components/editor/ProductEditor.vue";

const schema = (
  commerceMode: "simple" | "variant",
): ProductSchemaVersionDocument => ({
  _id: `product_schema_version:standard:1`,
  type: "product_schema_version",
  productTypeId: "standard",
  version: 1,
  commerceMode,
  layout: { categories: [] },
  definitions: {},
  publishedBy: "radu",
  publishedAt: "2026-07-19T18:00:00.000Z",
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
      props: { modelValue: value("simple"), schema: schema("simple") },
    });

    expect(wrapper.find('[data-testid="simple-sku-fields"]').exists()).toBe(
      true,
    );
    expect(wrapper.find('[data-testid="variant-sku-editor"]').exists()).toBe(
      false,
    );
  });

  it("renders explicit SKU management for variant products", () => {
    const wrapper = mount(ProductEditor, {
      props: { modelValue: value("variant"), schema: schema("variant") },
    });

    expect(wrapper.find('[data-testid="variant-sku-editor"]').exists()).toBe(
      true,
    );
    expect(wrapper.text()).toContain("BRACELET-SILVER");
  });
});
