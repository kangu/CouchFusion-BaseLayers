// GET /api/admin/products/categories — every category in tree order, with its product count.
import { defineEventHandler } from "#database/http";
import { categoryTree } from "../../../../../utils/product";
import { listCategoryDocuments, listProductDocuments, requireProductsAdmin } from "../../../../utils/products-db";

export default defineEventHandler(async (event) => {
  await requireProductsAdmin(event);
  const [categories, products] = await Promise.all([listCategoryDocuments(), listProductDocuments()]);
  const counts = new Map<string, number>();
  for (const product of products) {
    if (product.status === "trash") continue;
    for (const id of product.categoryIds) counts.set(id, (counts.get(id) ?? 0) + 1);
  }
  return {
    categories: categoryTree(categories).map((category) => ({ ...category, count: counts.get(category.id) ?? 0 })),
  };
});
