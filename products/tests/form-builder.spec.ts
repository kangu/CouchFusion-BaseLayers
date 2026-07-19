/** @vitest-environment jsdom */
import { mount } from "@vue/test-utils";
import { describe, expect, it } from "vitest";
import type {
  ProductFieldDefinitionDocument,
  ProductFormFragmentDocument,
  ProductFormLayout,
} from "../app/types/schema";
import ProductFormBuilder from "../app/components/builder/ProductFormBuilder.vue";
import { moveProductFieldPlacement } from "../app/utils/form-builder";

const now = "2026-07-19T19:00:00.000Z";
const field: ProductFieldDefinitionDocument = {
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
  required: true,
  public: true,
  status: "active",
  createdAt: now,
  updatedAt: now,
};

const layout = (): ProductFormLayout => ({
  categories: [
    {
      id: "category-1",
      title: "Core",
      description: "",
      sections: [
        { id: "section-1", title: "Identity", description: "", placements: [] },
        { id: "section-2", title: "Details", description: "", placements: [] },
      ],
    },
  ],
});

describe("ProductFormBuilder", () => {
  it("adds category and section structure through explicit draft mutations", async () => {
    const empty = mount(ProductFormBuilder, {
      props: { modelValue: { categories: [] }, definitions: [field] },
    });
    await empty.get('[data-testid="add-category"]').trigger("click");
    expect(empty.emitted("update:modelValue")?.at(-1)?.[0]).toMatchObject({
      categories: [{ id: "category-1", sections: [] }],
    });

    const wrapper = mount(ProductFormBuilder, {
      props: { modelValue: layout(), definitions: [field] },
    });
    await wrapper.get('[data-testid="add-section-category-1"]').trigger("click");
    const updated = wrapper.emitted("update:modelValue")?.at(-1)?.[0] as ProductFormLayout;
    expect(updated.categories[0]?.sections).toHaveLength(3);
  });

  it("moves placements across sections without duplication", () => {
    const source = layout();
    source.categories[0]!.sections[0]!.placements.push({
      id: "placement-name",
      fieldId: "field-name",
      scope: "product",
      width: "full",
      visible: true,
    });

    const moved = moveProductFieldPlacement(source, "placement-name", "section-2");
    expect(moved.categories[0]?.sections[0]?.placements).toHaveLength(0);
    expect(moved.categories[0]?.sections[1]?.placements).toEqual([
      expect.objectContaining({ fieldId: "field-name" }),
    ]);
  });

  it("prevents duplicate fields and inserts reusable fragments", async () => {
    const placed = layout();
    placed.categories[0]!.sections[0]!.placements.push({
      id: "placement-name",
      fieldId: "field-name",
      scope: "product",
      width: "full",
      visible: true,
    });
    const fragment: ProductFormFragmentDocument = {
      _id: "product_form_fragment:shipping",
      type: "product_form_fragment",
      id: "shipping",
      name: "Shipping",
      slug: "shipping",
      status: "active",
      layout: {
        categories: [
          {
            id: "shipping",
            title: "Shipping",
            description: "",
            sections: [],
          },
        ],
      },
      createdAt: now,
      updatedAt: now,
    };
    const wrapper = mount(ProductFormBuilder, {
      props: {
        modelValue: placed,
        definitions: [field],
        fragments: [fragment],
      },
    });

    expect(wrapper.get('[data-testid="add-field-field-name-section-2"]').attributes("disabled")).toBeDefined();
    await wrapper.get('[data-testid="insert-fragment-shipping"]').trigger("click");
    const updated = wrapper.emitted("update:modelValue")?.at(-1)?.[0] as ProductFormLayout;
    expect(updated.categories.at(-1)?.id).toBe("shipping");
  });

  it("disables all draft mutation after publication", () => {
    const wrapper = mount(ProductFormBuilder, {
      props: { modelValue: layout(), definitions: [field], readonly: true },
    });
    expect(wrapper.get('[data-testid="add-category"]').attributes("disabled")).toBeDefined();
  });

  it("edits visual category labels and placement behavior", async () => {
    const source = layout();
    source.categories[0]!.sections[0]!.placements.push({
      id: "placement-name",
      fieldId: "field-name",
      scope: "product",
      width: "full",
      visible: true,
    });
    const wrapper = mount(ProductFormBuilder, {
      props: { modelValue: source, definitions: [field] },
    });

    await wrapper.get('[data-testid="category-title-category-1"]').setValue("Commerce");
    expect(wrapper.emitted("update:modelValue")?.at(-1)?.[0]).toMatchObject({
      categories: [{ title: "Commerce" }],
    });
    await wrapper.setProps({
      modelValue: wrapper.emitted("update:modelValue")?.at(-1)?.[0] as ProductFormLayout,
    });
    await wrapper.get('[data-testid="placement-required-placement-name"]').setValue(false);
    const updated = wrapper.emitted("update:modelValue")?.at(-1)?.[0] as ProductFormLayout;
    expect(updated.categories[0]?.sections[0]?.placements[0]?.required).toBe(false);
  });
});
