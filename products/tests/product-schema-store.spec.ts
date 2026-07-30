import { afterEach, describe, expect, it, vi } from "vitest";
import { useProductSchemaStore } from "../app/stores/product-schema";
import { createProductTypeDraft } from "../app/utils/product-type-editor";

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

describe("Product Type workspace", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("loads only embedded Product Types", async () => {
    const type = {
      ...createProductTypeDraft("product-type-1", 1),
      _rev: "1-type",
    };
    const fetch = vi.fn().mockResolvedValue({ data: [type], issues: [] });
    vi.stubGlobal("$fetch", fetch);
    const store = useProductSchemaStore();

    await store.loadWorkspace();

    expect(fetch).toHaveBeenCalledTimes(1);
    expect(fetch).toHaveBeenCalledWith("/api/admin/products/types");
    expect(store.productTypes).toEqual([type]);
    expect(store).not.toHaveProperty("fields");
    expect(store).not.toHaveProperty("fragments");
    expect(store).not.toHaveProperty("rendererIds");
    expect(store.loading).toBe(false);
  });

  it("creates and updates complete Product Types", async () => {
    const store = useProductSchemaStore();
    const draft = createProductTypeDraft("product-type-1", 1);
    const created = { ...draft, _rev: "1-created" };
    const fetch = vi.fn()
      .mockResolvedValueOnce({ data: created, issues: [] })
      .mockResolvedValueOnce({
        data: { ...created, name: "Updated", _rev: "2-updated" },
        issues: [],
      });
    vi.stubGlobal("$fetch", fetch);

    await expect(store.saveType(draft)).resolves.toEqual(created);
    expect(fetch).toHaveBeenNthCalledWith(
      1,
      "/api/admin/products/types",
      expect.objectContaining({ method: "POST", body: draft }),
    );

    const edited = { ...created, name: "Updated" };
    await expect(store.saveType(edited)).resolves.toMatchObject({
      name: "Updated",
      _rev: "2-updated",
    });
    expect(fetch).toHaveBeenNthCalledWith(
      2,
      "/api/admin/products/types/product-type-1",
      expect.objectContaining({ method: "PUT", body: edited }),
    );
    expect(store.productTypes).toEqual([
      expect.objectContaining({ name: "Updated", _rev: "2-updated" }),
    ]);
  });

  it("deletes a saved Product Type and resets flags after failures", async () => {
    const type = {
      ...createProductTypeDraft("product-type-1", 1),
      _rev: "1-type",
    };
    const store = useProductSchemaStore();
    store.productTypes = [type];
    const fetch = vi.fn().mockResolvedValueOnce({
      data: { id: type.id },
      issues: [],
    });
    vi.stubGlobal("$fetch", fetch);

    await store.deleteType(type);
    expect(fetch).toHaveBeenCalledWith(
      "/api/admin/products/types/product-type-1",
      { method: "DELETE", body: { revision: "1-type" } },
    );
    expect(store.productTypes).toEqual([]);

    vi.stubGlobal("$fetch", vi.fn().mockRejectedValue(new Error("conflict")));
    await expect(store.saveType(type)).rejects.toThrow("conflict");
    expect(store.saving).toBe(false);
    await expect(store.deleteType(type)).rejects.toThrow("conflict");
    expect(store.deleting).toBe(false);
  });
});
