/** @vitest-environment jsdom */
import { mount } from "@vue/test-utils";
import { describe, expect, it } from "vitest";
import type { ProductTypeDocument } from "../app/types/schema";
import type { ProductInventoryDocument } from "../app/types/products";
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

  it.each(["simple", "variant"] as const)("exposes revision-aware stock editing for %s SKUs", async (mode) => {
    const model = value(mode);
    const skuId = mode === "simple" ? "product_sku:bracelet:default" : "product_sku:bracelet:silver";
    const inventory: ProductInventoryDocument[] = [{ _id: `product_inventory:${skuId}`, _rev: "2-stock", type: "product_inventory", skuId, available: 8, reserved: 2, updatedAt: "now" }];
    const wrapper = mount(ProductEditor, { props: { modelValue: model, productType: productType(mode), inventory } });
    const input = wrapper.get(`[data-testid="inventory-available-${skuId}"]`);
    expect((input.element as HTMLInputElement).value).toBe("8");
    await input.setValue("12");
    await wrapper.get(`[data-testid="save-inventory-${skuId}"]`).trigger("click");
    expect(wrapper.emitted("save-inventory")?.at(-1)).toEqual([{ skuId, available: 12, expectedRevision: "2-stock" }]);
    expect(wrapper.text()).toContain("2 reserved");
  });

  it("does not reuse a removed variant ID when another SKU is added", async () => {
    const wrapper = mount(ProductEditor, { props: { modelValue: value("variant"), productType: productType("variant") } });
    await wrapper.get('[data-testid="add-sku"]').trigger("click");
    const firstAdded = (wrapper.emitted("update:modelValue")!.at(-1)![0] as any).skus.at(-1).id;
    await wrapper.setProps({ modelValue: (wrapper.emitted("update:modelValue")!.at(-1)![0] as any) });
    await wrapper.findAll('.pe-remove').at(-1)!.trigger("click");
    await wrapper.setProps({ modelValue: (wrapper.emitted("update:modelValue")!.at(-1)![0] as any) });
    await wrapper.get('[data-testid="add-sku"]').trigger("click");
    const secondAdded = (wrapper.emitted("update:modelValue")!.at(-1)![0] as any).skus.at(-1).id;
    expect(secondAdded).not.toBe(firstAdded);
  });
});
