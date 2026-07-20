/** @vitest-environment jsdom */
import { mount, type VueWrapper } from "@vue/test-utils";
import { describe, expect, it } from "vitest";
import ProductTypeEditor from "../app/components/builder/ProductTypeEditor.vue";
import type { ProductTypeDocument } from "../app/types/schema";
import { createProductTypeDraft } from "../app/utils/product-type-editor";

const now = "2026-07-20T20:00:00.000Z";

const lastModel = (wrapper: VueWrapper): ProductTypeDocument => {
  const events = wrapper.emitted("update:modelValue") ?? [];
  return events.at(-1)?.[0] as ProductTypeDocument;
};

const mountEditor = (modelValue: ProductTypeDocument | null) =>
  mount(ProductTypeEditor, {
    props: {
      modelValue,
      savedTypes: modelValue?._rev ? [modelValue] : [],
      fields: [],
      fragments: [],
      saving: false,
      deleting: false,
      error: "",
    },
    global: {
      stubs: {
        ProductFormBuilder: true,
      },
    },
  });

describe("ProductTypeEditor", () => {
  it("shows an explicit empty saved-type state", () => {
    const wrapper = mountEditor(null);
    const selector = wrapper.get('[data-testid="saved-types"]');

    expect(selector.attributes("disabled")).toBeDefined();
    expect(selector.text()).toContain("No saved types yet");
  });

  it("keeps a new type local and updates its slug until customized", async () => {
    const wrapper = mountEditor(createProductTypeDraft(1));

    expect(wrapper.text()).toContain("New unsaved type");
    expect(wrapper.get('[data-testid="save-type"]').text()).toBe("Add type");

    await wrapper
      .get('[data-testid="type-name"]')
      .setValue("Dining Table Large");
    expect(lastModel(wrapper).slug).toBe("dining-table-large");

    await wrapper.setProps({ modelValue: lastModel(wrapper) });
    await wrapper.get('[data-testid="type-slug"]').setValue("custom-table");
    await wrapper.setProps({ modelValue: lastModel(wrapper) });
    await wrapper.get('[data-testid="type-name"]').setValue("Renamed Table");

    expect(lastModel(wrapper).slug).toBe("custom-table");
    expect(wrapper.props("savedTypes")).toHaveLength(0);
  });

  it("shows save and delete controls for a persisted type", () => {
    const persisted: ProductTypeDocument = {
      ...createProductTypeDraft(1),
      _rev: "1-type",
      createdAt: now,
      updatedAt: now,
    };
    const wrapper = mountEditor(persisted);

    expect(wrapper.text()).toContain("Editing saved type");
    expect(wrapper.get('[data-testid="save-type"]').text()).toBe("Save type");
    expect(wrapper.get('[data-testid="delete-type"]').exists()).toBe(true);
    expect(wrapper.text()).not.toContain("Publish");
  });
});
