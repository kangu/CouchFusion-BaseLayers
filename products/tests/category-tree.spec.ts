import { describe, expect, it } from "vitest";
import type { ProductCategoryDocument } from "../app/types/products";
import {
  assertValidCategoryParent,
  buildProductCategoryTree,
} from "../app/utils/category-tree";

const now = "2026-07-19T17:00:00.000Z";
const category = (
  id: string,
  parentId: string | null,
  sortOrder: number,
): ProductCategoryDocument => ({
  _id: `product_category:${id}`,
  type: "product_category",
  id,
  parentId,
  name: id[0]!.toUpperCase() + id.slice(1),
  slug: id,
  description: "",
  image: "",
  visible: true,
  sortOrder,
  createdAt: now,
  updatedAt: now,
});

describe("product category tree", () => {
  it("builds and recursively orders a hierarchy", () => {
    const roots = buildProductCategoryTree([
      category("child-b", "root", 2),
      category("root-b", null, 2),
      category("child-a", "root", 1),
      category("root", null, 1),
    ]);

    expect(roots.map((node) => node.id)).toEqual(["root", "root-b"]);
    expect(roots[0]?.children.map((node) => node.id)).toEqual([
      "child-a",
      "child-b",
    ]);
  });

  it("rejects self-parenting, missing parents, and descendant cycles", () => {
    const documents = [
      category("root", null, 1),
      category("child", "root", 1),
      category("grandchild", "child", 1),
    ];

    expect(() => assertValidCategoryParent("root", "root", documents)).toThrow(
      "Category hierarchy cannot contain a cycle",
    );
    expect(() =>
      assertValidCategoryParent("root", "grandchild", documents),
    ).toThrow("Category hierarchy cannot contain a cycle");
    expect(() =>
      assertValidCategoryParent("child", "missing", documents),
    ).toThrow("Category parent not found");
  });
});
