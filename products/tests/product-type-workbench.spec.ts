import { describe, expect, it } from "vitest";
import { reactive } from "vue";
import { createProductTypeDraft } from "../app/utils/product-type-editor";
import {
  chooseProductTypeId,
  cloneProductTypeForEditing,
} from "../app/utils/product-type-workbench";

const saved = (sequence: number) => ({
  ...createProductTypeDraft(`product-type-${sequence}`, sequence),
  _rev: `${sequence}-type`,
});

describe("product type workbench selection", () => {
  it("selects the first saved type without a preferred type", () => {
    expect(chooseProductTypeId([saved(2), saved(3)])).toBe("product-type-2");
  });

  it("retains a valid preferred type", () => {
    expect(chooseProductTypeId([saved(1), saved(2)], "product-type-2"))
      .toBe("product-type-2");
  });

  it("falls back after deletion and returns null for an empty list", () => {
    expect(chooseProductTypeId([saved(1)], "deleted")).toBe("product-type-1");
    expect(chooseProductTypeId([], "deleted")).toBeNull();
  });

  it("selects a newly saved preferred type", () => {
    expect(chooseProductTypeId([saved(1), saved(4)], "product-type-4"))
      .toBe("product-type-4");
  });

  it("creates an isolated draft from a reactive saved type", () => {
    const source = reactive(saved(1));
    const draft = cloneProductTypeForEditing(source);

    expect(draft).toEqual(source);
    expect(draft).not.toBe(source);
    draft.name = "Edited";
    expect(source.name).toBe("Product type 1");
  });
});
