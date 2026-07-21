/** @vitest-environment jsdom */
import { mount, type VueWrapper } from "@vue/test-utils";
import { describe, expect, it } from "vitest";
import ProductFieldEditor from "../app/components/builder/ProductFieldEditor.vue";
import type { ProductFieldDefinitionDocument } from "../app/types/schema";
import { createProductFieldDraft } from "../app/utils/product-field-editor";

const now = "2026-07-21T19:00:00.000Z";

const savedField = (
  sequence: number,
  overrides: Partial<ProductFieldDefinitionDocument> = {},
): ProductFieldDefinitionDocument => ({
  ...createProductFieldDraft(sequence),
  _rev: `${sequence}-field`,
  createdAt: now,
  updatedAt: now,
  ...overrides,
});

const colorField = (): ProductFieldDefinitionDocument =>
  savedField(1, {
    id: "color",
    _id: "product_field_definition:color",
    key: "color",
    label: "Color",
    description: "Customer-facing product color.",
    helpText: "Choose one swatch.",
    rendererId: "core:select",
    valueType: "string",
    cardinality: "one",
    scope: "both",
    required: true,
    public: true,
    status: "active",
  });

const lastModel = (wrapper: VueWrapper): ProductFieldDefinitionDocument => {
  const events = wrapper.emitted("update:modelValue") ?? [];
  return events.at(-1)?.[0] as ProductFieldDefinitionDocument;
};

const mountEditor = ({
  modelValue = null,
  selectedField = null,
  savedFields = selectedField ? [selectedField] : [],
  rendererIds = ["core:text", "core:select", "shop:dimension-grid"],
  saving = false,
  error = "",
}: {
  modelValue?: ProductFieldDefinitionDocument | null;
  selectedField?: ProductFieldDefinitionDocument | null;
  savedFields?: ProductFieldDefinitionDocument[];
  rendererIds?: string[];
  saving?: boolean;
  error?: string;
} = {}) =>
  mount(ProductFieldEditor, {
    props: {
      modelValue,
      selectedField,
      savedFields,
      rendererIds,
      saving,
      error,
    },
  });

describe("ProductFieldEditor", () => {
  it("shows explicit empty list and selection states", () => {
    const wrapper = mountEditor();

    expect(wrapper.get('[data-testid="saved-field-list"]').text())
      .toContain("No saved fields yet");
    expect(wrapper.text()).toContain("No field selected");
  });

  it("renders saved fields as a list with the selected field marked", async () => {
    const first = colorField();
    const second = savedField(2, {
      key: "internal_note",
      label: "Internal note",
      scope: "product",
      required: false,
      public: false,
    });
    const wrapper = mountEditor({
      selectedField: first,
      savedFields: [first, second],
    });

    expect(wrapper.find('select[data-testid="saved-fields"]').exists()).toBe(false);
    const items = wrapper.findAll('[data-testid="saved-field-item"]');
    expect(items).toHaveLength(2);
    expect(items[0]!.attributes("aria-current")).toBe("true");
    expect(items[0]!.text()).toContain("Color");
    expect(items[0]!.text()).toContain("string");
    expect(items[0]!.text()).toContain("both");
    expect(items[0]!.text()).toContain("color");

    await items[1]!.trigger("click");

    expect(wrapper.emitted("select")?.at(-1)).toEqual([second.id]);
  });

  it("shows a read-only overview with renderer and boolean facts", () => {
    const selected = colorField();
    const wrapper = mountEditor({ selectedField: selected });

    const summary = wrapper.get('[data-testid="field-summary"]');
    expect(summary.text()).toContain("Color");
    expect(wrapper.get('[data-testid="summary-renderer"]').text())
      .toContain("Select");
    expect(wrapper.get('[data-testid="summary-renderer"]').text())
      .toContain("core:select");
    expect(wrapper.get('[data-testid="summary-value-type"]').text())
      .toContain("string");
    expect(wrapper.get('[data-testid="summary-scope"]').text())
      .toContain("both");
    expect(wrapper.get('[data-testid="summary-cardinality"]').text())
      .toContain("one");
    expect(wrapper.get('[data-testid="summary-status"]').text())
      .toContain("active");
    expect(wrapper.get('[data-testid="summary-required"]').text())
      .toContain("Yes");
    expect(wrapper.get('[data-testid="summary-public"]').text())
      .toContain("Yes");
    expect(summary.text()).toContain("Customer-facing product color.");
    expect(summary.text()).toContain("Choose one swatch.");
    expect(wrapper.find("input").exists()).toBe(false);
  });

  it("requires an explicit edit action without cloning through v-model", async () => {
    const wrapper = mountEditor({ selectedField: colorField() });

    await wrapper.get('[data-testid="edit-field"]').trigger("click");

    expect(wrapper.emitted("edit")).toHaveLength(1);
    expect(wrapper.emitted("update:modelValue")).toBeUndefined();
  });

  it("shows form-local Add, Save, and Cancel actions for working copies", async () => {
    const draft = createProductFieldDraft(3);
    const newWrapper = mountEditor({ modelValue: draft });

    expect(newWrapper.text()).toContain("New unsaved field");
    expect(newWrapper.get('[data-testid="save-field"]').text()).toBe("Add field");

    const selected = colorField();
    const editWrapper = mountEditor({
      modelValue: structuredClone(selected),
      selectedField: selected,
      savedFields: [selected],
    });

    expect(editWrapper.text()).toContain("Editing saved field");
    expect(editWrapper.get('[data-testid="save-field"]').text()).toBe("Save field");
    expect(editWrapper.get('[data-testid="saved-field-item"]')
      .attributes("disabled")).toBeDefined();

    await editWrapper.get('[data-testid="cancel-editing"]').trigger("click");
    expect(editWrapper.emitted("cancel")).toHaveLength(1);
  });

  it("renders bundled and custom renderer IDs in a readable dropdown", async () => {
    const wrapper = mountEditor({ modelValue: createProductFieldDraft(1) });
    const renderer = wrapper.get('[data-testid="field-renderer"]');

    expect(renderer.element.tagName).toBe("SELECT");
    expect(renderer.text()).toContain("Text — core:text");
    expect(renderer.text()).toContain("Select — core:select");
    expect(renderer.text()).toContain("Dimension grid — shop:dimension-grid");

    await renderer.setValue("shop:dimension-grid");

    expect(lastModel(wrapper).rendererId).toBe("shop:dimension-grid");
    expect(lastModel(wrapper)).not.toBe(wrapper.props("modelValue"));
  });

  it("keeps an obsolete renderer visible and requires replacement before save", async () => {
    const obsolete = savedField(4, { rendererId: "legacy:missing-renderer" });
    const wrapper = mountEditor({
      modelValue: structuredClone(obsolete),
      selectedField: obsolete,
      savedFields: [obsolete],
      rendererIds: ["core:text"],
    });

    expect(wrapper.get('[data-testid="field-renderer"]').text())
      .toContain("Missing renderer — legacy:missing-renderer (Unavailable)");
    expect(wrapper.get('[data-testid="renderer-unavailable"]').text())
      .toContain("Choose an available renderer");
    expect(wrapper.get('[data-testid="save-field"]').attributes("disabled"))
      .toBeDefined();

    await wrapper.get('[data-testid="field-renderer"]').setValue("core:text");
    await wrapper.setProps({ modelValue: lastModel(wrapper) });

    expect(wrapper.get('[data-testid="save-field"]').attributes("disabled"))
      .toBeUndefined();
  });

  it("keeps Required and Public checkboxes inside compact clickable labels", async () => {
    const wrapper = mountEditor({ modelValue: createProductFieldDraft(1) });
    const required = wrapper.get('[data-testid="required-option"]');
    const publicOption = wrapper.get('[data-testid="public-option"]');

    expect(required.element.tagName).toBe("LABEL");
    expect(required.get('input[type="checkbox"]').exists()).toBe(true);
    expect(required.text()).toContain("Required");
    expect(required.text()).toContain("must provide");
    expect(publicOption.element.tagName).toBe("LABEL");
    expect(publicOption.get('input[type="checkbox"]').exists()).toBe(true);
    expect(publicOption.text()).toContain("Public");
    expect(publicOption.text()).toContain("storefront");

    await required.get('input[type="checkbox"]').setValue(true);
    expect(lastModel(wrapper).required).toBe(true);
    await wrapper.setProps({ modelValue: lastModel(wrapper) });
    await publicOption.get('input[type="checkbox"]').setValue(false);
    expect(lastModel(wrapper).public).toBe(false);
  });

  it("locks every field and action control throughout saving", () => {
    const selected = colorField();
    const wrapper = mountEditor({
      modelValue: structuredClone(selected),
      selectedField: selected,
      savedFields: [selected],
      saving: true,
    });

    const controls = wrapper.findAll("input, select, textarea, button");
    expect(controls.length).toBeGreaterThan(0);
    expect(controls.every((control) => control.attributes("disabled") !== undefined))
      .toBe(true);
    expect(wrapper.get('[data-testid="save-field"]').text()).toBe("Saving…");
  });

  it("shows save errors beside the form without hiding the working copy", () => {
    const wrapper = mountEditor({
      modelValue: createProductFieldDraft(1),
      error: "This field changed; reload it before saving",
    });

    expect(wrapper.get('[role="alert"]').text())
      .toContain("This field changed; reload it before saving");
    expect(wrapper.get('[data-testid="field-editing"]').exists()).toBe(true);
  });
});
