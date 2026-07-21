import { afterEach, describe, expect, it, vi } from "vitest";
import { useProductSchemaStore } from "../app/stores/product-schema";
import { createProductFormFragmentDraft } from "../app/utils/product-form-fragment-editor";

vi.mock("pinia", () => ({
  defineStore: (
    _id: string,
    options: {
      state: () => Record<string, unknown>;
      actions: Record<string, (...args: unknown[]) => unknown>;
    },
  ) => () => {
    const store = options.state();
    for (const [name, action] of Object.entries(options.actions)) {
      Object.assign(store, { [name]: action.bind(store) });
    }
    return store;
  },
}));

describe("product schema fragment mutations", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("creates a fragment through the canonical POST route", async () => {
    const store = useProductSchemaStore();
    const fragment = createProductFormFragmentDraft(1);
    const saved = { ...fragment, _rev: "1-created" };
    const fetch = vi.fn().mockResolvedValue({ data: saved, issues: [] });
    vi.stubGlobal("$fetch", fetch);

    expect(await store.saveFragment(fragment)).toEqual(saved);
    expect(fetch).toHaveBeenCalledWith(
      "/api/admin/products/fragments",
      expect.objectContaining({ method: "POST" }),
    );
    expect(store.fragments).toEqual([saved]);
  });

  it("updates a saved fragment through its canonical PUT route", async () => {
    const store = useProductSchemaStore();
    const fragment = { ...createProductFormFragmentDraft(1), _rev: "1-old" };
    const saved = { ...fragment, name: "Saved", _rev: "2-new" };
    store.fragments = [fragment];
    const fetch = vi.fn().mockResolvedValue({ data: saved, issues: [] });
    vi.stubGlobal("$fetch", fetch);

    expect(await store.saveFragment({ ...fragment, name: "Saved" }))
      .toEqual(saved);
    expect(fetch).toHaveBeenCalledWith(
      "/api/admin/products/fragments/fragment-1",
      expect.objectContaining({ method: "PUT" }),
    );
    expect(store.fragments).toEqual([saved]);
  });

  it("deletes a saved fragment and removes it from the collection", async () => {
    const store = useProductSchemaStore();
    const fragment = { ...createProductFormFragmentDraft(1), _rev: "1-old" };
    store.fragments = [fragment];
    const fetch = vi.fn().mockResolvedValue({
      data: { id: fragment.id },
      issues: [],
    });
    vi.stubGlobal("$fetch", fetch);

    await store.deleteFragment(fragment);

    expect(fetch).toHaveBeenCalledWith(
      "/api/admin/products/fragments/fragment-1",
      { method: "DELETE", body: { revision: "1-old" } },
    );
    expect(store.fragments).toEqual([]);
  });

  it("resets mutation flags after a failed request", async () => {
    const store = useProductSchemaStore();
    const fragment = { ...createProductFormFragmentDraft(1), _rev: "1-old" };
    vi.stubGlobal("$fetch", vi.fn().mockRejectedValue(new Error("conflict")));

    await expect(store.saveFragment(fragment)).rejects.toThrow("conflict");
    expect(store.saving).toBe(false);
    await expect(store.deleteFragment(fragment)).rejects.toThrow("conflict");
    expect(store.deleting).toBe(false);
  });
});
