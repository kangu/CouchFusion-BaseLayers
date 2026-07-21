import { afterEach, describe, expect, it, vi } from "vitest";
import { useProductSchemaStore } from "../app/stores/product-schema";
import { createProductFieldDraft } from "../app/utils/product-field-editor";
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

describe("product schema workspace", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("loads renderer IDs with the form-authoring workspace", async () => {
    const store = useProductSchemaStore();
    const field = { ...createProductFieldDraft(1), _rev: "1-field" };
    const fragment = {
      ...createProductFormFragmentDraft(1),
      _rev: "1-fragment",
    };
    const rendererIds = ["core:text", "shop:dimension-grid"];
    const fetch = vi.fn().mockImplementation((url: string) => {
      if (url === "/api/admin/products/fields") {
        return Promise.resolve({ data: [field], issues: [] });
      }
      if (url === "/api/admin/products/fragments") {
        return Promise.resolve({ data: [fragment], issues: [] });
      }
      if (url === "/api/admin/products/renderers") {
        return Promise.resolve({ data: rendererIds, issues: [] });
      }
      if (url === "/api/admin/products/types") {
        return Promise.resolve({ data: [], issues: [] });
      }
      return Promise.reject(new Error(`Unexpected request: ${url}`));
    });
    vi.stubGlobal("$fetch", fetch);

    await store.loadWorkspace();

    expect(fetch).toHaveBeenCalledWith("/api/admin/products/renderers");
    expect(store.rendererIds).toEqual(rendererIds);
    expect(store.fields).toEqual([field]);
    expect(store.fragments).toEqual([fragment]);
    expect(store.loading).toBe(false);
  });
});

describe("product schema field mutations", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("creates a field through the canonical POST route", async () => {
    const store = useProductSchemaStore();
    const field = createProductFieldDraft(1);
    const saved = { ...field, _rev: "1-created" };
    const fetch = vi.fn().mockResolvedValue({ data: saved, issues: [] });
    vi.stubGlobal("$fetch", fetch);

    expect(await store.saveField(field)).toEqual(saved);
    expect(fetch).toHaveBeenCalledWith(
      "/api/admin/products/fields",
      expect.objectContaining({ method: "POST", body: field }),
    );
    expect(store.fields).toEqual([saved]);
  });

  it("updates a saved field through its canonical PUT route", async () => {
    const store = useProductSchemaStore();
    const field = { ...createProductFieldDraft(1), _rev: "1-old" };
    const edited = { ...field, label: "Edited field" };
    const saved = { ...edited, _rev: "2-new" };
    const fields = [field];
    store.fields = fields;
    const fetch = vi.fn().mockResolvedValue({ data: saved, issues: [] });
    vi.stubGlobal("$fetch", fetch);

    expect(await store.saveField(edited)).toEqual(saved);
    expect(fetch).toHaveBeenCalledWith(
      "/api/admin/products/fields/field-1",
      expect.objectContaining({ method: "PUT", body: edited }),
    );
    expect(store.fields).toEqual([saved]);
    expect(store.fields).not.toBe(fields);
  });

  it("retains fields and clears the saving flag after a failed save", async () => {
    const store = useProductSchemaStore();
    const savedField = { ...createProductFieldDraft(1), _rev: "1-old" };
    const fields = [savedField];
    store.fields = fields;
    vi.stubGlobal("$fetch", vi.fn().mockRejectedValue(new Error("conflict")));

    await expect(store.saveField({ ...savedField, label: "Rejected edit" }))
      .rejects.toThrow("conflict");

    expect(store.saving).toBe(false);
    expect(store.fields).toBe(fields);
    expect(store.fields).toEqual([savedField]);
  });
});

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
