import { describe, expect, it } from "vitest";
import { reactive } from "vue";
import { createProductFormFragmentDraft } from "../app/utils/product-form-fragment-editor";
import {
  canStartNewProductFormFragment,
  chooseProductFormFragmentId,
  cloneProductFormFragmentForEditing,
} from "../app/utils/product-form-fragment-workbench";

const saved = (sequence: number) => ({
  ...createProductFormFragmentDraft(sequence),
  _rev: `${sequence}-fragment`,
});

describe("product form fragment workbench", () => {
  it("chooses the preferred fragment or the first saved fragment", () => {
    expect(chooseProductFormFragmentId([saved(1), saved(2)]))
      .toBe("fragment-1");
    expect(
      chooseProductFormFragmentId([saved(1), saved(2)], "fragment-2"),
    ).toBe("fragment-2");
    expect(chooseProductFormFragmentId([saved(1)], "missing"))
      .toBe("fragment-1");
    expect(chooseProductFormFragmentId([])).toBeNull();
  });

  it("clones a reactive fragment into an isolated editing copy", () => {
    const source = reactive(saved(1));
    const draft = cloneProductFormFragmentForEditing(source);

    draft.name = "Edited";

    expect(draft).not.toBe(source);
    expect(source.name).toBe("Fragment 1");
  });

  it("blocks New while a draft or mutation is active", () => {
    expect(canStartNewProductFormFragment(null, false, false)).toBe(true);
    expect(canStartNewProductFormFragment(saved(1), false, false)).toBe(false);
    expect(canStartNewProductFormFragment(null, true, false)).toBe(false);
    expect(canStartNewProductFormFragment(null, false, true)).toBe(false);
    expect(canStartNewProductFormFragment(saved(1), true, false)).toBe(false);
    expect(canStartNewProductFormFragment(saved(1), false, true)).toBe(false);
  });

  it("creates deterministic new fragments with normalized slugs", () => {
    expect(createProductFormFragmentDraft(3)).toMatchObject({
      _id: "product_form_fragment:fragment-3",
      id: "fragment-3",
      name: "Fragment 3",
      slug: "fragment-3",
      status: "active",
      layout: { categories: [] },
    });
  });
});
