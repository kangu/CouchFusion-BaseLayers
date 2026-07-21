/** @vitest-environment jsdom */
import { mount, type VueWrapper } from "@vue/test-utils";
import { describe, expect, it } from "vitest";
import ProductFormFragmentEditor from "../app/components/builder/ProductFormFragmentEditor.vue";
import type {
  ProductFormFragmentDocument,
  ProductTypeDocument,
} from "../app/types/schema";
import { createProductFormFragmentDraft } from "../app/utils/product-form-fragment-editor";
import { createProductTypeDraft } from "../app/utils/product-type-editor";

const now = "2026-07-21T18:00:00.000Z";

const lastModel = (wrapper: VueWrapper): ProductFormFragmentDocument => {
  const events = wrapper.emitted("update:modelValue") ?? [];
  return events.at(-1)?.[0] as ProductFormFragmentDocument;
};

const persistedFragment = (
  sequence: number,
  name: string,
): ProductFormFragmentDocument => ({
  ...createProductFormFragmentDraft(sequence),
  name,
  slug: name.toLowerCase().replaceAll(" ", "-"),
  _rev: `${sequence}-fragment`,
  createdAt: now,
  updatedAt: now,
});

const summaryFragment = (): ProductFormFragmentDocument => ({
  ...persistedFragment(1, "Core details"),
  layout: {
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
            placements: [
              {
                id: "name",
                fieldId: "name",
                scope: "product",
                width: "full",
                visible: true,
              },
              {
                id: "description",
                fieldId: "description",
                scope: "product",
                width: "full",
                visible: true,
              },
            ],
          },
          {
            id: "pricing",
            title: "Pricing",
            description: "",
            placements: [
              {
                id: "price",
                fieldId: "price",
                scope: "sku",
                width: "half",
                visible: true,
              },
            ],
          },
        ],
      },
    ],
  },
});

const productType = (
  sequence: number,
  name: string,
  fragmentIds: string[],
): ProductTypeDocument => ({
  ...createProductTypeDraft(sequence),
  name,
  fragmentIds,
  _rev: `${sequence}-type`,
  createdAt: now,
  updatedAt: now,
});

const mountEditor = ({
  modelValue = null,
  selectedFragment = null,
  savedFragments = selectedFragment ? [selectedFragment] : [],
  productTypes = [],
  saving = false,
  deleting = false,
}: {
  modelValue?: ProductFormFragmentDocument | null;
  selectedFragment?: ProductFormFragmentDocument | null;
  savedFragments?: ProductFormFragmentDocument[];
  productTypes?: ProductTypeDocument[];
  saving?: boolean;
  deleting?: boolean;
} = {}) =>
  mount(ProductFormFragmentEditor, {
    props: {
      modelValue,
      selectedFragment,
      savedFragments,
      fields: [],
      productTypes,
      saving,
      deleting,
      error: "",
    },
    global: {
      stubs: {
        ProductFormBuilder: true,
      },
    },
  });

describe("ProductFormFragmentEditor", () => {
  it("shows explicit empty list and selection states", () => {
    const wrapper = mountEditor();

    expect(wrapper.get('[data-testid="saved-fragment-list"]').text())
      .toContain("No saved fragments yet");
    expect(wrapper.text()).toContain("No fragment selected");
  });

  it("renders saved fragments as selectable list items", async () => {
    const first = persistedFragment(1, "Core details");
    const second = persistedFragment(2, "Shipping");
    const wrapper = mountEditor({
      selectedFragment: first,
      savedFragments: [first, second],
    });

    expect(wrapper.find('select[data-testid="saved-fragments"]').exists())
      .toBe(false);
    const items = wrapper.findAll('[data-testid="saved-fragment-item"]');
    expect(items).toHaveLength(2);
    expect(items[0]!.attributes("aria-current")).toBe("true");

    await items[1]!.trigger("click");

    expect(wrapper.emitted("select")?.at(-1)).toEqual([second.id]);
  });

  it("shows fragment metrics and referencing product type names", () => {
    const selected = summaryFragment();
    const wrapper = mountEditor({
      selectedFragment: selected,
      productTypes: [
        productType(1, "Standard", [selected.id]),
        productType(2, "Bundle", []),
      ],
    });

    expect(wrapper.get('[data-testid="fragment-summary"]').text())
      .toContain("Core details");
    expect(wrapper.get('[data-testid="summary-categories"]').text())
      .toContain("1");
    expect(wrapper.get('[data-testid="summary-sections"]').text())
      .toContain("2");
    expect(wrapper.get('[data-testid="summary-fields"]').text())
      .toContain("3");
    expect(wrapper.get('[data-testid="summary-references"]').text())
      .toContain("Standard");
    expect(wrapper.get('[data-testid="summary-references"]').text())
      .not.toContain("Bundle");
    expect(wrapper.find("product-form-builder-stub").exists()).toBe(false);
  });

  it("requires an explicit edit action", async () => {
    const selected = persistedFragment(1, "Core details");
    const wrapper = mountEditor({ selectedFragment: selected });

    await wrapper.get('[data-testid="edit-fragment"]').trigger("click");

    expect(wrapper.emitted("edit")).toHaveLength(1);
    expect(wrapper.emitted("update:modelValue")).toBeUndefined();
  });

  it("updates a new fragment slug until the slug is customized", async () => {
    const wrapper = mountEditor({
      modelValue: createProductFormFragmentDraft(1),
    });

    expect(wrapper.text()).toContain("New unsaved fragment");
    expect(wrapper.get('[data-testid="save-fragment"]').text())
      .toBe("Add fragment");

    await wrapper.get('[data-testid="fragment-name"]')
      .setValue("Dining Details Large");
    expect(lastModel(wrapper).slug).toBe("dining-details-large");

    await wrapper.setProps({ modelValue: lastModel(wrapper) });
    await wrapper.get('[data-testid="fragment-slug"]')
      .setValue("custom-details");
    await wrapper.setProps({ modelValue: lastModel(wrapper) });
    await wrapper.get('[data-testid="fragment-name"]')
      .setValue("Renamed Details");

    expect(lastModel(wrapper).slug).toBe("custom-details");
  });

  it("locks navigation and exposes saved-fragment actions while editing", async () => {
    const selected = persistedFragment(1, "Core details");
    const wrapper = mountEditor({
      selectedFragment: selected,
      modelValue: structuredClone(selected),
      savedFragments: [selected],
    });

    expect(
      wrapper.get('[data-testid="saved-fragment-item"]').attributes("disabled"),
    ).toBeDefined();
    expect(wrapper.text()).toContain("Editing saved fragment");
    expect(wrapper.get('[data-testid="save-fragment"]').text())
      .toBe("Save fragment");
    expect(wrapper.get('[data-testid="delete-fragment"]').exists()).toBe(true);

    await wrapper.get('[data-testid="cancel-editing"]').trigger("click");

    expect(wrapper.emitted("cancel")).toHaveLength(1);
  });

  it("locks every editable control while a fragment mutation is active", () => {
    const selected = persistedFragment(1, "Core details");
    const wrapper = mountEditor({
      selectedFragment: selected,
      modelValue: structuredClone(selected),
      savedFragments: [selected],
      saving: true,
    });

    expect(wrapper.get('[data-testid="fragment-name"]').attributes("disabled"))
      .toBeDefined();
    expect(wrapper.get('[data-testid="fragment-slug"]').attributes("disabled"))
      .toBeDefined();
    expect(wrapper.get("select").attributes("disabled")).toBeDefined();
    expect(wrapper.get("product-form-builder-stub").attributes("readonly"))
      .toBeDefined();
  });
});
