import { describe, expect, it } from "vitest";
import { reactive } from "vue";
import {
  createProductFieldDraft,
  productRendererOptions,
} from "../app/utils/product-field-editor";
import {
  canStartNewProductField,
  chooseProductFieldId,
  cloneProductFieldForEditing,
} from "../app/utils/product-field-workbench";

const saved = (sequence: number) => ({
  ...createProductFieldDraft(sequence),
  _rev: `${sequence}-field`,
});

describe("product field workbench", () => {
  it("creates deterministic new field definitions", () => {
    expect(createProductFieldDraft(3)).toMatchObject({
      _id: "product_field_definition:field-3",
      id: "field-3",
      key: "field_3",
      label: "Field 3",
      rendererId: "core:text",
      valueType: "string",
      cardinality: "one",
      scope: "product",
      required: false,
      public: true,
      status: "active",
    });
  });

  it("chooses the preferred field or first saved field", () => {
    expect(chooseProductFieldId([saved(1), saved(2)])).toBe("field-1");
    expect(chooseProductFieldId([saved(1), saved(2)], "field-2"))
      .toBe("field-2");
    expect(chooseProductFieldId([saved(1)], "missing")).toBe("field-1");
    expect(chooseProductFieldId([])).toBeNull();
  });

  it("clones a reactive saved field without sharing mutations", () => {
    const source = reactive(saved(1));
    const draft = cloneProductFieldForEditing(source);
    draft.label = "Edited";
    expect(draft).not.toBe(source);
    expect(source.label).toBe("Field 1");
  });

  it("blocks New while a working copy exists", () => {
    expect(canStartNewProductField(null, false)).toBe(true);
    expect(canStartNewProductField(saved(1), false)).toBe(false);
  });

  it("blocks New throughout saving with or without a working copy", () => {
    expect(canStartNewProductField(null, true)).toBe(false);
    expect(canStartNewProductField(saved(1), true)).toBe(false);
  });

  it("blocks New while saved fields are loading with or without a working copy", () => {
    expect(canStartNewProductField(null, false, true)).toBe(false);
    expect(canStartNewProductField(saved(1), false, true)).toBe(false);
  });

  it("formats bundled, custom, and obsolete renderer options", () => {
    expect(productRendererOptions(
      ["core:text", "shop:dimension-grid"],
      "legacy:missing-renderer",
    )).toEqual([
      { id: "core:text", label: "Text", available: true },
      { id: "shop:dimension-grid", label: "Dimension grid", available: true },
      { id: "legacy:missing-renderer", label: "Missing renderer", available: false },
    ]);
  });
});
