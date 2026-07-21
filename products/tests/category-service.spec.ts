import { describe, expect, it } from "vitest";
import type { ProductCategoryDocument } from "../app/types/products";
import {
  createCategoryService,
  type CategoryPersistence,
} from "../server/services/category-service";

const now = "2026-07-19T17:00:00.000Z";

const createPersistence = () => {
  const documents = new Map<string, ProductCategoryDocument>();
  const persistence: CategoryPersistence = {
    list: async () => Array.from(documents.values()),
    get: async (id) => documents.get(id) ?? null,
    hasAssignedProducts: async () => false,
    put: async (document) => {
      const revision = `${(Number(document._rev?.split("-")[0]) || 0) + 1}-saved`;
      documents.set(document._id, structuredClone({ ...document, _rev: revision }));
      return { id: document._id, ok: true, rev: revision };
    },
    remove: async (document) => {
      documents.delete(document._id);
    },
  };
  return { documents, persistence };
};

const input = (id: string, parentId: string | null = null) => ({
  id,
  parentId,
  name: id,
  slug: id,
  description: "",
  image: "",
  visible: true,
  sortOrder: 0,
});

describe("category service", () => {
  it("saves deterministic documents and rejects duplicate sibling slugs", async () => {
    const { persistence } = createPersistence();
    const service = createCategoryService(persistence, () => now);
    const saved = await service.saveCategory(input("jewellery"));

    expect(saved).toMatchObject({
      _id: "product_category:jewellery",
      createdAt: now,
      updatedAt: now,
    });
    await expect(
      service.saveCategory({ ...input("other"), slug: "jewellery" }),
    ).rejects.toThrow("CATEGORY_SLUG_CONFLICT");
  });

  it("returns fresh revisions so consecutive saves remain revision-safe", async () => {
    const { persistence } = createPersistence();
    const service = createCategoryService(persistence, () => now);
    const first = await service.saveCategory(input("jewellery"));
    const second = await service.saveCategory({ ...first, name: "Jewellery" }, first._rev);
    expect(first._rev).toBe("1-saved");
    expect(second._rev).toBe("2-saved");
  });

  it("enforces globally unique public slugs", async () => {
    const { persistence } = createPersistence();
    const service = createCategoryService(persistence, () => now);
    await service.saveCategory(input("root"));
    await service.saveCategory({ ...input("child", "root"), slug: "shared" });
    await expect(service.saveCategory({ ...input("other"), slug: "shared" }))
      .rejects.toThrow("CATEGORY_SLUG_CONFLICT");
  });

  it("blocks deletion with children or assigned products", async () => {
    const { documents, persistence } = createPersistence();
    const service = createCategoryService(persistence, () => now);
    const root = await service.saveCategory(input("root"));
    await service.saveCategory(input("child", "root"));

    await expect(service.deleteCategory("root", root._rev)).rejects.toThrow(
      "CATEGORY_HAS_CHILDREN",
    );

    documents.delete("product_category:child");
    persistence.hasAssignedProducts = async () => true;
    await expect(service.deleteCategory("root", root._rev)).rejects.toThrow(
      "CATEGORY_HAS_PRODUCTS",
    );
  });

  it("returns only visible categories in the public tree", async () => {
    const { persistence } = createPersistence();
    const service = createCategoryService(persistence, () => now);
    await service.saveCategory(input("visible"));
    await service.saveCategory({ ...input("hidden", "visible"), visible: false });

    const tree = await service.getPublicTree();
    expect(tree).toHaveLength(1);
    expect(tree[0]).toMatchObject({ id: "visible", children: [] });
  });
});
