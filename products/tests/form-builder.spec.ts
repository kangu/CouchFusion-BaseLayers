/** @vitest-environment jsdom */
import { mount } from "@vue/test-utils";
import { describe, expect, it } from "vitest";
import type { ProductTypeField, ProductTypeForm } from "../app/types/schema";
import ProductFieldOptionsEditor from "../app/components/builder/ProductFieldOptionsEditor.vue";
import ProductFormBuilder from "../app/components/builder/ProductFormBuilder.vue";
import ProductTypeFieldEditor from "../app/components/builder/ProductTypeFieldEditor.vue";
import {
  moveProductTypeField,
  moveProductTypeFieldToSection,
} from "../app/utils/form-builder";
import { embeddedField } from "./fixtures/product-type";

const form = (): ProductTypeForm => ({
  categories: [{
    id: "category-1",
    title: "Core",
    description: "",
    sections: [
      { id: "section-1", title: "Identity", description: "", fields: [] },
      { id: "section-2", title: "Details", description: "", fields: [] },
    ],
  }],
});

describe("ProductFormBuilder", () => {
  it("adds category and section structure through immutable draft mutations", async () => {
    const empty = mount(ProductFormBuilder, {
      props: { modelValue: { categories: [] } },
    });
    await empty.get('[data-testid="add-category"]').trigger("click");
    expect(empty.emitted("update:modelValue")?.at(-1)?.[0]).toMatchObject({
      categories: [{ id: "category-1", sections: [] }],
    });

    const wrapper = mount(ProductFormBuilder, {
      props: { modelValue: form() },
    });
    await wrapper.get('[data-testid="add-section-category-1"]').trigger("click");
    const updated = wrapper.emitted("update:modelValue")?.at(-1)?.[0] as ProductTypeForm;
    expect(updated.categories[0]?.sections).toHaveLength(3);
  });

  it("adds the selected core field directly to a section", async () => {
    const wrapper = mount(ProductFormBuilder, {
      props: { modelValue: form() },
    });
    await wrapper.get('[data-testid="field-type-section-1"]').setValue("number");
    await wrapper.get('[data-testid="add-field-section-1"]').trigger("click");
    const update = wrapper.emitted("update:modelValue")?.at(-1)?.[0] as ProductTypeForm;
    expect(update.categories[0]!.sections[0]!.fields[0]).toMatchObject({
      id: "field-1",
      fieldType: "number",
      scope: "product",
    });
  });

  it("moves embedded fields within and across sections without duplication", () => {
    const source = form();
    source.categories[0]!.sections[0]!.fields.push(
      embeddedField("field-1"),
      embeddedField("field-2"),
    );

    const reordered = moveProductTypeField(source, "field-2", -1);
    expect(reordered.categories[0]!.sections[0]!.fields.map((field) => field.id))
      .toEqual(["field-2", "field-1"]);

    const moved = moveProductTypeFieldToSection(reordered, "field-1", "section-2");
    expect(moved.categories[0]!.sections[0]!.fields.map((field) => field.id))
      .toEqual(["field-2"]);
    expect(moved.categories[0]!.sections[1]!.fields.map((field) => field.id))
      .toEqual(["field-1"]);
  });

  it("edits visual category labels and disables mutations while readonly", async () => {
    const wrapper = mount(ProductFormBuilder, {
      props: { modelValue: form() },
    });
    await wrapper.get('[data-testid="category-title-category-1"]').setValue("Commerce");
    expect(wrapper.emitted("update:modelValue")?.at(-1)?.[0]).toMatchObject({
      categories: [{ title: "Commerce" }],
    });

    const readonly = mount(ProductFormBuilder, {
      props: { modelValue: form(), readonly: true },
    });
    expect(readonly.get('[data-testid="add-category"]').attributes("disabled"))
      .toBeDefined();
    expect(readonly.get('[data-testid="add-field-section-1"]').attributes("disabled"))
      .toBeDefined();
  });

  it("propagates inline field edits through the complete builder hierarchy", async () => {
    const source = form();
    source.categories[0]!.sections[0]!.fields.push(
      embeddedField("field-1", "text", {
        label: "Text 1",
        key: "text_1",
      }),
    );
    const wrapper = mount(ProductFormBuilder, {
      props: { modelValue: source },
    });

    await wrapper.get('[data-testid="field-label-field-1"]')
      .setValue("Display name");

    const update = wrapper.emitted("update:modelValue")?.at(-1)?.[0] as
      ProductTypeForm | undefined;
    expect(update?.categories[0]!.sections[0]!.fields[0]).toMatchObject({
      label: "Display name",
      key: "display_name",
    });
  });
});

describe("ProductTypeFieldEditor", () => {
  it("keeps a field key synced until it is manually changed", async () => {
    const original = embeddedField("field-1", "text", {
      label: "Text 1",
      key: "text_1",
    });
    const wrapper = mount(ProductTypeFieldEditor, {
      props: {
        field: original,
        sectionId: "section-1",
        sectionOptions: [],
      },
    });

    await wrapper.get('[data-testid="field-label-field-1"]').setValue("Display name");
    const synced = wrapper.emitted("update")?.at(-1)?.[0] as ProductTypeField;
    expect(synced).toMatchObject({
      label: "Display name",
      key: "display_name",
    });

    await wrapper.setProps({ field: { ...synced, key: "custom" } });
    await wrapper.get('[data-testid="field-label-field-1"]').setValue("Changed");
    expect(wrapper.emitted("update")?.at(-1)?.[0]).toMatchObject({
      label: "Changed",
      key: "custom",
    });
  });

  it("forces SKU scope and shows options only for select field types", async () => {
    const original = embeddedField("field-1", "text");
    const wrapper = mount(ProductTypeFieldEditor, {
      props: {
        field: original,
        sectionId: "section-1",
        sectionOptions: [],
      },
    });

    await wrapper.get('[data-testid="field-type-field-1"]').setValue("sku");
    expect(wrapper.emitted("update")?.at(-1)?.[0]).toMatchObject({
      fieldType: "sku",
      scope: "sku",
    });

    await wrapper.setProps({
      field: { ...original, fieldType: "select", options: [] },
    });
    expect(wrapper.findComponent(ProductFieldOptionsEditor).exists()).toBe(true);

    await wrapper.setProps({
      field: {
        ...original,
        fieldType: "select",
        options: [{ label: "Red", value: "red" }],
      },
    });
    await wrapper.get('[data-testid="field-type-field-1"]').setValue("text");
    expect(wrapper.emitted("update")?.at(-1)?.[0]).toMatchObject({
      fieldType: "text",
      options: [],
    });
  });
});
