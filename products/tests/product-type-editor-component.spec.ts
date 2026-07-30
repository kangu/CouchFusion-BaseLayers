/** @vitest-environment jsdom */
import { mount, type VueWrapper } from "@vue/test-utils";
import { describe, expect, it } from "vitest";
import ProductTypeEditor from "../app/components/builder/ProductTypeEditor.vue";
import ProductTypeOverview from "../app/components/builder/ProductTypeOverview.vue";
import type { ProductTypeDocument } from "../app/types/schema";
import { createProductTypeDraft } from "../app/utils/product-type-editor";
import { embeddedField } from "./fixtures/product-type";

const now = "2026-07-24T20:00:00.000Z";

const lastModel = (wrapper: VueWrapper): ProductTypeDocument => {
  const events = wrapper.emitted("update:modelValue") ?? [];
  return events.at(-1)?.[0] as ProductTypeDocument;
};

const persistedType = (
  sequence: number,
  name: string,
  commerceMode: "simple" | "variant",
): ProductTypeDocument => ({
  ...createProductTypeDraft(`product-type-${sequence}`, sequence),
  name,
  slug: name.toLowerCase().replaceAll(" ", "-"),
  commerceMode,
  _rev: `${sequence}-type`,
  createdAt: now,
  updatedAt: now,
});

const summaryType = (): ProductTypeDocument => ({
  ...persistedType(1, "Subscription", "simple"),
  form: {
    sections: [
      {
        id: "identity",
        title: "Identity",
        fields: [
          embeddedField("name"),
          embeddedField("description", "textarea"),
        ],
      },
      {
        id: "billing",
        title: "Billing",
        fields: [embeddedField("price", "money")],
      },
    ],
  },
});

describe("ProductTypeOverview", () => {
  it("shows an explicit empty saved-type state", () => {
    const wrapper = mount(ProductTypeOverview, {
      props: { selectedType: null, savedTypes: [] },
    });

    expect(wrapper.get('[data-testid="saved-type-list"]').text())
      .toContain("No saved types yet");
    expect(wrapper.text()).toContain("No type selected");
  });

  it("renders saved types as selectable list items", async () => {
    const first = persistedType(1, "Subscription", "simple");
    const second = persistedType(2, "Bundle", "variant");
    const wrapper = mount(ProductTypeOverview, {
      props: { selectedType: first, savedTypes: [first, second] },
    });

    const items = wrapper.findAll('[data-testid="saved-type-item"]');
    expect(items).toHaveLength(2);
    expect(items[0]!.attributes("aria-current")).toBe("true");
    await items[1]!.trigger("click");
    expect(wrapper.emitted("select")?.at(-1)).toEqual([second.id]);
  });

  it("shows section and field metrics without an editable form", async () => {
    const selected = summaryType();
    const wrapper = mount(ProductTypeOverview, {
      props: { selectedType: selected, savedTypes: [selected] },
    });

    expect(wrapper.get('[data-testid="type-summary"]').text())
      .toContain("Subscription");
    expect(wrapper.find('[data-testid="summary-categories"]').exists())
      .toBe(false);
    expect(wrapper.get('[data-testid="summary-sections"]').text())
      .toContain("2");
    expect(wrapper.get('[data-testid="summary-fields"]').text())
      .toContain("3");
    expect(wrapper.find("product-form-builder-stub").exists()).toBe(false);

    await wrapper.get('[data-testid="edit-type"]').trigger("click");
    expect(wrapper.emitted("edit")?.at(-1)).toEqual([selected.id]);
  });
});

describe("ProductTypeEditor", () => {
  const mountEditor = (
    modelValue: ProductTypeDocument,
    patch: { saving?: boolean; deleting?: boolean; error?: string } = {},
  ) =>
    mount(ProductTypeEditor, {
      props: {
        modelValue,
        saving: patch.saving ?? false,
        deleting: patch.deleting ?? false,
        error: patch.error ?? "",
      },
      global: { stubs: { ProductFormBuilder: true } },
    });

  it.each([{ saving: true, deleting: false }, { saving: false, deleting: true }])(
    "locks every editor mutation while persistence is pending: %o",
    ({ saving, deleting }) => {
      const wrapper = mountEditor(createProductTypeDraft("product-type-1", 1), {
        saving,
        deleting,
      });
      expect(wrapper.get('[data-testid="type-name"]').attributes("disabled"))
        .toBeDefined();
      expect(wrapper.get('select').attributes("disabled")).toBeDefined();
      expect(wrapper.get('product-form-builder-stub').attributes("readonly"))
        .toBeDefined();
    },
  );

  it("keeps a new type local and updates its slug until customized", async () => {
    const wrapper = mountEditor(createProductTypeDraft("product-type-1", 1));

    expect(wrapper.text()).toContain("New unsaved type");
    expect(wrapper.find('[data-testid="saved-type-list"]').exists()).toBe(false);

    await wrapper.get('[data-testid="type-name"]')
      .setValue("Dining Table Large");
    expect(lastModel(wrapper).slug).toBe("dining-table-large");

    await wrapper.setProps({ modelValue: lastModel(wrapper) });
    await wrapper.get('[data-testid="type-slug"]').setValue("custom-table");
    await wrapper.setProps({ modelValue: lastModel(wrapper) });
    await wrapper.get('[data-testid="type-name"]').setValue("Renamed Table");

    expect(lastModel(wrapper).slug).toBe("custom-table");
  });

  it("renders a focused full-width editor without browse actions", () => {
    const wrapper = mountEditor(summaryType());

    expect(wrapper.get('[data-testid="type-editing"]').classes())
      .toContain("type-editor");
    expect(wrapper.find('[data-testid="edit-type"]').exists()).toBe(false);
    expect(wrapper.find('[data-testid="save-type"]').exists()).toBe(false);
    expect(wrapper.find('[data-testid="cancel-editing"]').exists()).toBe(false);
    expect(wrapper.find('[data-testid="delete-type"]').exists()).toBe(false);
    expect(wrapper.find("product-form-builder-stub").exists()).toBe(true);
  });
});
