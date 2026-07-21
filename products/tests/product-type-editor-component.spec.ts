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

const persistedType = (
  sequence: number,
  name: string,
  commerceMode: "simple" | "variant",
): ProductTypeDocument => ({
  ...createProductTypeDraft(sequence),
  name,
  slug: name.toLowerCase().replaceAll(" ", "-"),
  commerceMode,
  _rev: `${sequence}-type`,
  createdAt: now,
  updatedAt: now,
});

const summaryType = (): ProductTypeDocument => ({
  ...persistedType(1, "Subscription", "simple"),
  fragmentIds: ["pricing", "content"],
  resolvedLayout: {
    categories: [
      {
        id: "details",
        title: "Details",
        description: "",
        sections: [
          {
            id: "identity",
            title: "Identity",
            description: "",
            placements: [],
          },
          {
            id: "billing",
            title: "Billing",
            description: "",
            placements: [],
          },
        ],
      },
    ],
  },
  definitions: Object.fromEntries(
    ["name", "description", "price"].map((id) => [id, { id }]),
  ) as ProductTypeDocument["definitions"],
});

const mountEditor = ({
  modelValue = null,
  selectedType = null,
  savedTypes = selectedType ? [selectedType] : [],
}: {
  modelValue?: ProductTypeDocument | null;
  selectedType?: ProductTypeDocument | null;
  savedTypes?: ProductTypeDocument[];
} = {}) =>
  mount(ProductTypeEditor, {
    props: {
      modelValue,
      selectedType,
      savedTypes,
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
  it.each([{ saving: true, deleting: false }, { saving: false, deleting: true }])(
    "locks every editor mutation while persistence is pending: %o",
    ({ saving, deleting }) => {
      const wrapper = mount(ProductTypeEditor, {
        props: { modelValue: createProductTypeDraft(1), selectedType: null, savedTypes: [], fields: [], fragments: [], saving, deleting },
        global: { stubs: { ProductFormBuilder: true } },
      });
      expect(wrapper.get('[data-testid="type-name"]').attributes("disabled")).toBeDefined();
      expect(wrapper.get('select').attributes("disabled")).toBeDefined();
      expect(wrapper.get('product-form-builder-stub').attributes("readonly")).toBeDefined();
    },
  );
  it("shows an explicit empty saved-type state", () => {
    const wrapper = mountEditor();

    expect(wrapper.get('[data-testid="saved-type-list"]').text())
      .toContain("No saved types yet");
    expect(wrapper.text()).toContain("No type selected");
  });

  it("renders saved types as selectable list items", async () => {
    const first = persistedType(1, "Subscription", "simple");
    const second = persistedType(2, "Bundle", "variant");
    const wrapper = mountEditor({
      selectedType: first,
      savedTypes: [first, second],
    });

    expect(wrapper.find('select[data-testid="saved-types"]').exists()).toBe(false);
    const items = wrapper.findAll('[data-testid="saved-type-item"]');
    expect(items).toHaveLength(2);
    expect(items[0]!.attributes("aria-current")).toBe("true");
    await items[1]!.trigger("click");
    expect(wrapper.emitted("select")?.at(-1)).toEqual([second.id]);
  });

  it("shows summary metrics without an editable form", () => {
    const selected = summaryType();
    const wrapper = mountEditor({ selectedType: selected });

    expect(wrapper.get('[data-testid="type-summary"]').text())
      .toContain("Subscription");
    expect(wrapper.get('[data-testid="summary-fragments"]').text())
      .toContain("2");
    expect(wrapper.get('[data-testid="summary-categories"]').text())
      .toContain("1");
    expect(wrapper.get('[data-testid="summary-sections"]').text())
      .toContain("2");
    expect(wrapper.get('[data-testid="summary-fields"]').text())
      .toContain("3");
    expect(wrapper.find("product-form-builder-stub").exists()).toBe(false);
  });

  it("requires an explicit edit action", async () => {
    const selected = persistedType(1, "Subscription", "simple");
    const wrapper = mountEditor({ selectedType: selected });

    await wrapper.get('[data-testid="edit-type"]').trigger("click");

    expect(wrapper.emitted("edit")).toHaveLength(1);
    expect(wrapper.emitted("update:modelValue")).toBeUndefined();
  });

  it("keeps a new type local and updates its slug until customized", async () => {
    const wrapper = mountEditor({ modelValue: createProductTypeDraft(1) });

    expect(wrapper.text()).toContain("New unsaved type");
    expect(wrapper.get('[data-testid="save-type"]').text()).toBe("Add type");

    await wrapper.get('[data-testid="type-name"]').setValue("Dining Table Large");
    expect(lastModel(wrapper).slug).toBe("dining-table-large");

    await wrapper.setProps({ modelValue: lastModel(wrapper) });
    await wrapper.get('[data-testid="type-slug"]').setValue("custom-table");
    await wrapper.setProps({ modelValue: lastModel(wrapper) });
    await wrapper.get('[data-testid="type-name"]').setValue("Renamed Table");

    expect(lastModel(wrapper).slug).toBe("custom-table");
    expect(wrapper.props("savedTypes")).toHaveLength(0);
  });

  it("locks navigation and exposes explicit draft actions while editing", async () => {
    const selected = persistedType(1, "Subscription", "simple");
    const wrapper = mountEditor({
      selectedType: selected,
      modelValue: structuredClone(selected),
      savedTypes: [selected],
    });

    expect(wrapper.get('[data-testid="saved-type-item"]').attributes("disabled"))
      .toBeDefined();
    expect(wrapper.text()).toContain("Editing saved type");
    expect(wrapper.get('[data-testid="save-type"]').text()).toBe("Save type");
    expect(wrapper.get('[data-testid="delete-type"]').exists()).toBe(true);
    await wrapper.get('[data-testid="cancel-editing"]').trigger("click");
    expect(wrapper.emitted("cancel")).toHaveLength(1);
    expect(wrapper.text()).not.toContain("Publish");
  });
});
