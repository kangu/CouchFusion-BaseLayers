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
      documents.set(document._id, structuredClone(document));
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

  it("blocks deletion with children or assigned products", async () => {
    const { documents, persistence } = createPersistence();
    const service = createCategoryService(persistence, () => now);
    await service.saveCategory(input("root"));
    await service.saveCategory(input("child", "root"));

    await expect(service.deleteCategory("root", undefined)).rejects.toThrow(
      "CATEGORY_HAS_CHILDREN",
    );

    documents.delete("product_category:child");
    persistence.hasAssignedProducts = async () => true;
    await expect(service.deleteCategory("root", undefined)).rejects.toThrow(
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
